export interface YouTubeSubtitleTrack {
	lan: string;
	lanDoc: string;
}

export type YouTubeFetch = (url: string, init?: RequestInit) => Promise<Response>;

const INNERTUBE_API_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const FETCH_TIMEOUT_MS = 4000;
const INNERTUBE_CONTEXTS = [
	{
		client: {
			clientName: 'IOS',
			clientVersion: '20.10.3',
		},
	},
	{
		client: {
			clientName: 'WEB',
			clientVersion: '2.20240101.00.00',
		},
	},
];

export function isYouTubeVideoUrl(url: string): boolean {
	return Boolean(extractYouTubeVideoId(url));
}

export function extractYouTubeVideoId(url: string): string {
	try {
		const parsed = new URL(url);
		if (parsed.hostname === 'youtu.be') {
			return parsed.pathname.split('/').filter(Boolean)[0] || '';
		}
		if (parsed.hostname.endsWith('youtube.com') && parsed.pathname === '/watch') {
			return parsed.searchParams.get('v') || '';
		}
		if (parsed.hostname.endsWith('youtube.com') && parsed.pathname.startsWith('/shorts/')) {
			return parsed.pathname.split('/shorts/')[1]?.split('/')[0] || '';
		}
		return '';
	} catch {
		return '';
	}
}

export function extractYouTubeSubtitleTracksFromPlayerResponse(playerResponse: any): YouTubeSubtitleTrack[] {
	const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
	if (!Array.isArray(captionTracks)) return [];

	const seen = new Set<string>();
	return captionTracks
		.map((track: any) => ({
			lan: String(track?.languageCode || '').trim(),
			lanDoc: getYouTubeTrackDisplayName(track),
			baseUrl: String(track?.baseUrl || '').trim(),
		}))
		.filter((track) => track.lan && track.baseUrl)
		.filter((track) => {
			if (seen.has(track.lan)) return false;
			seen.add(track.lan);
			return true;
		})
		.map(({ lan, lanDoc }) => ({ lan, lanDoc: lanDoc || lan }));
}

export async function extractYouTubeSubtitleTracks(
	doc: Document,
	url: string,
	fetcher: YouTubeFetch = globalThis.fetch.bind(globalThis),
	preferredLanguage = 'zh-CN'
): Promise<YouTubeSubtitleTrack[]> {
	const inlineTracks = extractYouTubeSubtitleTracksFromDocument(doc, url);
	if (inlineTracks.length > 0) {
		return sortYouTubeSubtitleTracks(inlineTracks, preferredLanguage);
	}

	const videoId = extractYouTubeVideoId(url);
	if (!videoId) return [];
	const apiTracks = await fetchYouTubeSubtitleTracks(videoId, fetcher, preferredLanguage);
	return sortYouTubeSubtitleTracks(apiTracks, preferredLanguage);
}

export async function fetchYouTubeSubtitleTracks(
	videoId: string,
	fetcher: YouTubeFetch = globalThis.fetch.bind(globalThis),
	preferredLanguage = 'zh-CN'
): Promise<YouTubeSubtitleTrack[]> {
	for (const context of INNERTUBE_CONTEXTS) {
		try {
			const headers: Record<string, string> = {
				'Content-Type': 'application/json',
			};
			if (preferredLanguage) {
				headers['Accept-Language'] = preferredLanguage;
			}

			const response = await fetcher(INNERTUBE_API_URL, {
				method: 'POST',
				headers,
				body: JSON.stringify({ context, videoId }),
				...createTimeoutSignal(),
			});
			if (!response.ok) continue;

			const playerResponse = await response.json();
			const tracks = extractYouTubeSubtitleTracksFromPlayerResponse(playerResponse);
			if (tracks.length > 0) return tracks;
		} catch {
			continue;
		}
	}
	return [];
}

export function extractYouTubeSubtitleTracksFromDocument(doc: Document, url: string): YouTubeSubtitleTrack[] {
	const videoId = extractYouTubeVideoId(url);
	if (!videoId) return [];

	const playerResponse = parseYouTubeInlineJson(doc, 'ytInitialPlayerResponse');
	const detailVideoId = playerResponse?.videoDetails?.videoId;
	const microformatVideoId = playerResponse?.microformat?.playerMicroformatRenderer?.externalVideoId;
	if (detailVideoId !== videoId && microformatVideoId !== videoId) {
		return [];
	}

	return extractYouTubeSubtitleTracksFromPlayerResponse(playerResponse);
}

export function serializeYouTubeSubtitleTracks(tracks: YouTubeSubtitleTrack[]): string {
	return JSON.stringify(tracks);
}

function sortYouTubeSubtitleTracks(
	tracks: YouTubeSubtitleTrack[],
	preferredLanguage: string
): YouTubeSubtitleTrack[] {
	return [...tracks].sort((a, b) =>
		getLanguagePriority(a.lan, preferredLanguage) - getLanguagePriority(b.lan, preferredLanguage)
	);
}

function getLanguagePriority(languageCode: string, preferredLanguage: string): number {
	const normalized = normalizeLanguageCode(languageCode);
	const preferred = normalizeLanguageCode(preferredLanguage);
	const preferredBase = preferred.split('-')[0];
	if (normalized === preferred) return 0;
	if (preferredBase && normalized.split('-')[0] === preferredBase) return 1;
	if (normalized.startsWith('zh')) return 2;
	if (normalized.startsWith('en')) return 3;
	return 4;
}

function normalizeLanguageCode(value: string): string {
	return value.trim().toLowerCase().replace(/_/g, '-');
}

function createTimeoutSignal(): { signal?: AbortSignal } {
	if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
		return { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) };
	}
	return {};
}

function getYouTubeTrackDisplayName(track: any): string {
	return String(
		track?.name?.simpleText
		|| track?.name?.runs?.map((run: any) => run?.text || '').join('').trim()
		|| ''
	).trim();
}

function parseYouTubeInlineJson(doc: Document, globalName: string): any {
	const scripts = Array.from(doc.querySelectorAll('script'));
	for (const script of scripts) {
		const text = script.textContent || '';
		if (!text.includes(globalName)) continue;

		const start = text.indexOf('{', text.indexOf(globalName));
		if (start === -1) continue;

		const jsonText = extractJsonObject(text, start);
		if (!jsonText) continue;

		try {
			return JSON.parse(jsonText);
		} catch {
			continue;
		}
	}
	return null;
}

function extractJsonObject(text: string, start: number): string {
	let depth = 0;
	let inString = false;
	let escape = false;

	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (escape) {
			escape = false;
			continue;
		}
		if (char === '\\') {
			escape = true;
			continue;
		}
		if (char === '"') {
			inString = !inString;
			continue;
		}
		if (inString) continue;
		if (char === '{') {
			depth += 1;
		} else if (char === '}') {
			depth -= 1;
			if (depth === 0) {
				return text.slice(start, i + 1);
			}
		}
	}

	return '';
}
