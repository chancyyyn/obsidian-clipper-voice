const NO_SUBTITLE_MESSAGE = '当前视频未检测到可用字幕轨';

export interface BilibiliPage {
	cid: string;
	page: number;
	part: string;
	duration: number;
}

export interface BilibiliVideoMeta {
	aid: string;
	bvid: string;
	title: string;
	author: string;
	description: string;
	uploadDate: string;
	defaultCid: string;
	pages: BilibiliPage[];
}

export interface BilibiliSubtitleTrack {
	id: string;
	lan: string;
	lanDoc: string;
	subtitleUrl: string;
	source: string;
}

export interface BilibiliSubtitleItem {
	from: number;
	to: number;
	content: string;
}

export interface BilibiliClipData {
	variables: Record<string, string>;
	title?: string;
	author?: string;
	description?: string;
	published?: string;
}

export interface BilibiliClipOptions {
	preferredSubtitleLanguage?: string;
}

export type BilibiliJsonFetcher = (url: string) => Promise<any>;

export function isBilibiliVideoUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return parsed.hostname === 'www.bilibili.com' && parsed.pathname.startsWith('/video/');
	} catch {
		return false;
	}
}

export function extractBvid(url: string): string {
	try {
		const parsed = new URL(url);
		const fromQuery = parsed.searchParams.get('bvid') || '';
		if (fromQuery.startsWith('BV')) {
			return fromQuery;
		}
		const match = parsed.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
		return match?.[1] || '';
	} catch {
		const match = String(url).match(/BV[0-9A-Za-z]+/);
		return match?.[0] || '';
	}
}

export function extractPageIndex(url: string): number {
	try {
		const parsed = new URL(url);
		const page = Number(parsed.searchParams.get('p') || parsed.searchParams.get('page') || 1);
		return Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
	} catch {
		return 1;
	}
}

export async function extractBilibiliClipData(
	url: string,
	fetchJson: BilibiliJsonFetcher,
	options: BilibiliClipOptions = {}
): Promise<BilibiliClipData | null> {
	if (!isBilibiliVideoUrl(url)) {
		return null;
	}

	const bvid = extractBvid(url);
	const page = extractPageIndex(url);
	const baseVariables = createBaseVariables({ bvid, page });

	if (!bvid) {
		return {
			variables: {
				...baseVariables,
				bilibili_error: '无法识别 Bilibili 视频 BV 号',
			},
		};
	}

	try {
		const meta = await fetchVideoMeta(bvid, fetchJson);
		const currentPage = pickPage(meta.pages, page);
		const cid = currentPage?.cid || pickCid(meta.pages, page, meta.defaultCid);
		const subtitleBundle = await fetchSubtitleBundle(meta.bvid, cid, meta.aid, fetchJson);
		const subtitleTracks = serializeSubtitleTracks(subtitleBundle.tracks);
		const selectedTrack = pickPreferredSubtitleTrack(
			subtitleBundle.tracks,
			options.preferredSubtitleLanguage
		);

		if (!selectedTrack) {
			return {
				title: meta.title,
				author: meta.author,
				description: meta.description,
				published: meta.uploadDate,
				variables: {
					...baseVariables,
					...createMetaVariables(meta, cid, page, '', '', subtitleTracks),
					bilibili_transcript: '',
					bilibili_transcript_timestamped: '',
					bilibili_embed: buildBilibiliEmbed({
						aid: meta.aid,
						bvid: meta.bvid,
						cid,
						page,
					}),
					bilibili_error: NO_SUBTITLE_MESSAGE,
				},
			};
		}

		let subtitleItems: BilibiliSubtitleItem[];
		try {
			const subtitlePayload = await fetchJson(selectedTrack.subtitleUrl);
			subtitleItems = normalizeSubtitleItems(subtitlePayload?.body || []);
		} catch (error) {
			return {
				title: meta.title,
				author: meta.author,
				description: meta.description,
				published: meta.uploadDate,
				variables: {
					...baseVariables,
					...createMetaVariables(meta, cid, page, selectedTrack.lanDoc || selectedTrack.lan || 'unknown', selectedTrack.lan, subtitleTracks),
					bilibili_transcript: '',
					bilibili_transcript_timestamped: '',
					bilibili_embed: buildBilibiliEmbed({
						aid: meta.aid,
						bvid: meta.bvid,
						cid,
						page,
					}),
					bilibili_error: error instanceof Error ? error.message : String(error),
				},
			};
		}

		return {
			title: meta.title,
			author: meta.author,
			description: meta.description,
			published: meta.uploadDate,
			variables: {
				...baseVariables,
				...createMetaVariables(meta, cid, page, selectedTrack.lanDoc || selectedTrack.lan || 'unknown', selectedTrack.lan, subtitleTracks),
				bilibili_transcript: formatTranscript(subtitleItems, false),
				bilibili_transcript_timestamped: formatTranscript(subtitleItems, true),
				bilibili_embed: buildBilibiliEmbed({
					aid: meta.aid,
					bvid: meta.bvid,
					cid,
					page,
				}),
				bilibili_error: '',
			},
		};
	} catch (error) {
		return {
			variables: {
				...baseVariables,
				bilibili_error: error instanceof Error ? error.message : String(error),
			},
		};
	}
}

export async function fetchVideoMeta(bvid: string, fetchJson: BilibiliJsonFetcher): Promise<BilibiliVideoMeta> {
	const payload = await fetchJson(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`);
	if (payload?.code !== 0) {
		throw new Error(readBilibiliMessage(payload, '无法获取视频信息'));
	}

	const data = payload.data || {};
	const pages = Array.isArray(data.pages) ? data.pages : [];

	return {
		aid: data.aid ? String(data.aid) : '',
		bvid,
		title: String(data.title || ''),
		author: String(data.owner?.name || ''),
		description: String(data.desc || ''),
		uploadDate: formatDateFromSeconds(data.pubdate),
		defaultCid: data.cid ? String(data.cid) : '',
		pages: pages.map((item: any) => ({
			cid: String(item?.cid || ''),
			page: Number(item?.page || 0) || 0,
			part: String(item?.part || ''),
			duration: Number(item?.duration || 0) || 0,
		})),
	};
}

export async function fetchSubtitleBundle(
	bvid: string,
	cid: string,
	aid: string,
	fetchJson: BilibiliJsonFetcher
): Promise<{ tracks: BilibiliSubtitleTrack[] }> {
	const requests = buildSubtitleInfoRequests({ bvid, cid, aid });
	let lastError: unknown = null;
	let receivedSuccessfulResponse = false;

	for (const request of requests) {
		try {
			const payload = await fetchJson(request.url);
			if (payload?.code !== 0) {
				throw new Error(readBilibiliMessage(payload, '无法获取字幕列表'));
			}
			receivedSuccessfulResponse = true;

			const tracks = normalizeSubtitleTracks(
				(payload.data?.subtitle?.subtitles || []).map((item: any) => ({
					id: item?.id === undefined || item?.id === null ? '' : String(item.id),
					lan: String(item?.lan || ''),
					lanDoc: String(item?.lan_doc || ''),
					subtitleUrl: normalizeSubtitleUrl(String(item?.subtitle_url || '')),
					source: request.source,
				}))
			);

			if (tracks.length > 0) {
				return { tracks };
			}
		} catch (error) {
			lastError = error;
		}
	}

	if (receivedSuccessfulResponse) {
		return { tracks: [] };
	}
	if (lastError) {
		throw lastError;
	}
	return { tracks: [] };
}

export function buildSubtitleInfoRequests({ bvid, cid, aid }: { bvid: string; cid: string; aid: string }) {
	const safeBvid = encodeURIComponent(bvid);
	const safeCid = encodeURIComponent(cid);
	const safeAid = encodeURIComponent(aid);
	const requests: Array<{ source: string; url: string }> = [];

	if (aid) {
		requests.push({
			source: 'player-wbi-v2',
			url: `https://api.bilibili.com/x/player/wbi/v2?aid=${safeAid}&cid=${safeCid}${bvid ? `&bvid=${safeBvid}` : ''}`,
		});
	}

	requests.push({
		source: 'player-v2',
		url: `https://api.bilibili.com/x/player/v2${bvid ? `?bvid=${safeBvid}&` : '?'}cid=${safeCid}${aid ? `&aid=${safeAid}` : ''}`,
	});

	return requests;
}

export function normalizeSubtitleItems(items: any[]): BilibiliSubtitleItem[] {
	return (items || [])
		.map((item) => ({
			from: Number(item?.from || 0) || 0,
			to: Number(item?.to || 0) || 0,
			content: String(item?.content || '').replace(/\s+/g, ' ').trim(),
		}))
		.filter((item) => item.content);
}

export function formatTranscript(items: BilibiliSubtitleItem[], includeTimestamp: boolean): string {
	return items
		.map((item) => includeTimestamp ? `[${formatTimestamp(item.from)}] ${item.content}` : item.content)
		.join('\n');
}

export function buildBilibiliEmbed({ aid, bvid, cid, page }: { aid: string; bvid: string; cid: string; page: number }): string {
	const params = new URLSearchParams();
	if (aid) params.set('aid', aid);
	if (bvid) params.set('bvid', bvid);
	if (cid) params.set('cid', cid);
	params.set('page', String(page || 1));
	params.set('autoplay', '0');

	return `<iframe src="https://player.bilibili.com/player.html?${params.toString()}" scrolling="no" border="0" frameborder="no" framespacing="0" allow="fullscreen"></iframe>`;
}

function createBaseVariables({ bvid, page }: { bvid: string; page: number }): Record<string, string> {
	return {
		bilibili_bvid: bvid,
		bilibili_aid: '',
		bilibili_cid: '',
		bilibili_page: String(page || 1),
		bilibili_author: '',
		bilibili_upload_date: '',
		bilibili_subtitle_lang: '',
		bilibili_subtitle_lang_code: '',
		bilibili_subtitle_tracks: '',
		bilibili_transcript: '',
		bilibili_transcript_timestamped: '',
		bilibili_embed: '',
		bilibili_error: '',
	};
}

function createMetaVariables(
	meta: BilibiliVideoMeta,
	cid: string,
	page: number,
	subtitleLang: string,
	subtitleLangCode: string,
	subtitleTracks: string
): Record<string, string> {
	return {
		bilibili_bvid: meta.bvid,
		bilibili_aid: meta.aid,
		bilibili_cid: cid,
		bilibili_page: String(page || 1),
		bilibili_author: meta.author,
		bilibili_upload_date: meta.uploadDate,
		bilibili_subtitle_lang: subtitleLang,
		bilibili_subtitle_lang_code: subtitleLangCode,
		bilibili_subtitle_tracks: subtitleTracks,
	};
}

function pickPage(pages: BilibiliPage[], pageIndex: number): BilibiliPage | null {
	const safePageIndex = pageIndex > 0 ? pageIndex : 1;
	return pages[safePageIndex - 1] || pages.find((item) => item.page === safePageIndex) || null;
}

function pickCid(pages: BilibiliPage[], pageIndex: number, fallbackCid: string): string {
	const page = pickPage(pages, pageIndex);
	if (page?.cid) return page.cid;
	if (pages[0]?.cid) return pages[0].cid;
	if (fallbackCid) return fallbackCid;
	throw new Error('没有找到当前分 P 的 CID');
}

function normalizeSubtitleTracks(tracks: BilibiliSubtitleTrack[]): BilibiliSubtitleTrack[] {
	const seen = new Set<string>();
	return tracks
		.filter((track) => track.subtitleUrl)
		.filter((track) => {
			const key = track.id || track.subtitleUrl;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.sort((a, b) => subtitlePriority(a) - subtitlePriority(b));
}

function pickPreferredSubtitleTrack(tracks: BilibiliSubtitleTrack[], preferredLanguage = ''): BilibiliSubtitleTrack | null {
	const preferredTrack = tracks.find((track) => subtitleTrackMatchesLanguage(track, preferredLanguage));
	if (preferredTrack) return preferredTrack;
	return tracks[0] || null;
}

function subtitlePriority(track: BilibiliSubtitleTrack): number {
	const lang = `${track.lan} ${track.lanDoc}`.toLowerCase();
	if (lang.includes('zh') || lang.includes('中文') || lang.includes('汉语')) return 0;
	if (lang.includes('en') || lang.includes('english')) return 1;
	return 2;
}

function serializeSubtitleTracks(tracks: BilibiliSubtitleTrack[]): string {
	return JSON.stringify(tracks.map((track) => ({
		lan: track.lan,
		lanDoc: track.lanDoc,
	})));
}

function subtitleTrackMatchesLanguage(track: BilibiliSubtitleTrack, preferredLanguage: string): boolean {
	const preferences = expandLanguagePreference(preferredLanguage);
	if (preferences.length === 0) return false;

	const candidates = [track.lan, track.lanDoc]
		.map(normalizeLanguageText)
		.filter(Boolean);

	return preferences.some((preference) =>
		candidates.some((candidate) =>
			candidate === preference
			|| candidate.startsWith(`${preference}-`)
			|| preference.startsWith(`${candidate}-`)
			|| candidate.includes(preference)
		)
	);
}

function expandLanguagePreference(value: string): string[] {
	const normalized = normalizeLanguageText(value);
	if (!normalized || ['auto', 'default'].includes(normalized)) return [];

	const aliases: Record<string, string[]> = {
		en: ['english', '英文', '英语'],
		zh: ['chinese', 'mandarin', '中文', '汉语', '漢語'],
		'zh-cn': ['zh-hans', 'simplified-chinese', '简体中文', '簡體中文'],
		'zh-tw': ['zh-hant', 'traditional-chinese', '繁体中文', '繁體中文'],
		ja: ['japanese', '日文', '日语', '日本語'],
		ko: ['korean', '韩文', '韩语', '韓文', '韓語', '한국어'],
		es: ['spanish', '西班牙文', '西班牙语'],
		fr: ['french', '法文', '法语'],
		de: ['german', '德文', '德语'],
		ru: ['russian', '俄文', '俄语'],
	};
	const preferences = new Set([normalized]);

	for (const [code, names] of Object.entries(aliases)) {
		if (normalized === code || names.includes(normalized)) {
			preferences.add(code);
			names.forEach((name) => preferences.add(name));
		}
	}

	return Array.from(preferences);
}

function normalizeLanguageText(value: string): string {
	return value.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-');
}

function normalizeSubtitleUrl(url: string): string {
	const trimmed = url.trim();
	if (!trimmed) return '';
	if (trimmed.startsWith('//')) return `https:${trimmed}`;
	if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
	if (trimmed.startsWith('/')) return `https://api.bilibili.com${trimmed}`;
	return trimmed;
}

function formatTimestamp(seconds: number): string {
	const safeSeconds = Math.max(0, Number(seconds) || 0);
	const total = Math.floor(safeSeconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	const mm = String(minutes).padStart(2, '0');
	const ss = String(secs).padStart(2, '0');
	if (hours > 0) {
		return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
	}
	return `${mm}:${ss}`;
}

function formatDateFromSeconds(value: unknown): string {
	const seconds = Number(value || 0);
	if (!seconds) return '';
	const date = new Date(seconds * 1000);
	if (Number.isNaN(date.getTime())) return '';
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function readBilibiliMessage(payload: any, fallback: string): string {
	const message = String(payload?.message || payload?.msg || '').trim();
	return message || fallback;
}
