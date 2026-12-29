import { describe, expect, test } from 'vitest';
import {
	buildSubtitleInfoRequests,
	extractBilibiliClipData,
	extractBvid,
	extractPageIndex,
	formatTranscript,
	normalizeSubtitleItems,
} from './bilibili';

describe('Bilibili clip data', () => {
	test('parses Bilibili video URLs', () => {
		const url = 'https://www.bilibili.com/video/BV1xx411c7mD/?p=3&spm_id_from=333.999';

		expect(extractBvid(url)).toBe('BV1xx411c7mD');
		expect(extractPageIndex(url)).toBe(3);
	});

	test('builds primary and fallback subtitle API requests', () => {
		const requests = buildSubtitleInfoRequests({
			bvid: 'BV1xx411c7mD',
			cid: '456',
			aid: '123',
		});

		expect(requests).toHaveLength(2);
		expect(requests[0].source).toBe('player-wbi-v2');
		expect(requests[0].url).toContain('aid=123');
		expect(requests[0].url).toContain('cid=456');
		expect(requests[1].source).toBe('player-v2');
	});

	test('extracts metadata, chooses the current part CID, and formats subtitles', async () => {
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/?p=2',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '测试视频',
							desc: '视频简介',
							pubdate: 1704067200,
							owner: { name: '测试 UP' },
							cid: 111,
							pages: [
								{ cid: 111, page: 1, part: 'P1', duration: 10 },
								{ cid: 222, page: 2, part: 'P2', duration: 20 },
							],
						},
					};
				}
				if (url.includes('/x/player/wbi/v2')) {
					return {
						code: 0,
						data: {
							subtitle: {
								subtitles: [
									{
										id: 1,
										lan: 'zh-CN',
										lan_doc: '中文',
										subtitle_url: '//i0.hdslb.com/subtitle.json',
									},
								],
							},
						},
					};
				}
				if (url === 'https://i0.hdslb.com/subtitle.json') {
					return {
						body: [
							{ from: 1.2, to: 2.3, content: '第一句字幕' },
							{ from: 63.8, to: 65, content: '第二句字幕' },
						],
					};
				}
				throw new Error(`Unexpected URL: ${url}`);
			}
		);

		expect(data?.title).toBe('测试视频');
		expect(data?.author).toBe('测试 UP');
		expect(data?.variables.bilibili_cid).toBe('222');
		expect(data?.variables.bilibili_subtitle_lang).toBe('中文');
		expect(data?.variables.bilibili_transcript).toBe('第一句字幕\n第二句字幕');
		expect(data?.variables.bilibili_transcript_timestamped).toBe('[00:01] 第一句字幕\n[01:03] 第二句字幕');
		expect(data?.variables.bilibili_embed).toContain('bvid=BV1xx411c7mD');
	});

	test('selects a requested subtitle language when available', async () => {
		const fetchedSubtitleUrls: string[] = [];
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '多语言视频',
							owner: { name: '测试 UP' },
							cid: 456,
							pages: [{ cid: 456, page: 1, part: 'P1', duration: 10 }],
						},
					};
				}
				if (url.includes('/x/player/wbi/v2')) {
					return {
						code: 0,
						data: {
							subtitle: {
								subtitles: [
									{
										id: 1,
										lan: 'zh-CN',
										lan_doc: '中文',
										subtitle_url: 'https://i0.hdslb.com/zh.json',
									},
									{
										id: 2,
										lan: 'en-US',
										lan_doc: 'English',
										subtitle_url: 'https://i0.hdslb.com/en.json',
									},
								],
							},
						},
					};
				}
				fetchedSubtitleUrls.push(url);
				if (url === 'https://i0.hdslb.com/en.json') {
					return { body: [{ from: 0, to: 1, content: 'English subtitle' }] };
				}
				return { body: [{ from: 0, to: 1, content: '中文字幕' }] };
			},
			{ preferredSubtitleLanguage: 'en' }
		);

		expect(data?.variables.bilibili_subtitle_lang).toBe('English');
		expect(data?.variables.bilibili_subtitle_lang_code).toBe('en-US');
		expect(data?.variables.bilibili_transcript).toBe('English subtitle');
		expect(JSON.parse(data?.variables.bilibili_subtitle_tracks || '[]')).toEqual([
			{ lan: 'zh-CN', lanDoc: '中文' },
			{ lan: 'en-US', lanDoc: 'English' },
		]);
		expect(fetchedSubtitleUrls).toEqual(['https://i0.hdslb.com/en.json']);
	});

	test('falls back to player-v2 when player-wbi-v2 fails', async () => {
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '测试视频',
							owner: { name: '测试 UP' },
							cid: 456,
							pages: [{ cid: 456, page: 1, part: 'P1', duration: 10 }],
						},
					};
				}
				if (url.includes('/x/player/wbi/v2')) {
					throw new Error('primary failed');
				}
				if (url.includes('/x/player/v2')) {
					return {
						code: 0,
						data: {
							subtitle: {
								subtitles: [
									{
										lan: 'en',
										lan_doc: 'English',
										subtitle_url: 'https://i0.hdslb.com/fallback.json',
									},
								],
							},
						},
					};
				}
				return { body: [{ from: 0, to: 1, content: 'Fallback subtitle' }] };
			}
		);

		expect(data?.variables.bilibili_subtitle_lang).toBe('English');
		expect(data?.variables.bilibili_transcript).toBe('Fallback subtitle');
		expect(data?.variables.bilibili_error).toBe('');
	});

	test('returns a clear error variable when no subtitle track exists', async () => {
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '无字幕视频',
							owner: { name: '测试 UP' },
							cid: 456,
							pages: [{ cid: 456, page: 1 }],
						},
					};
				}
				return { code: 0, data: { subtitle: { subtitles: [] } } };
			}
		);

		expect(data?.variables.bilibili_transcript).toBe('');
		expect(data?.variables.bilibili_error).toBe('当前视频未检测到可用字幕轨');
	});

	test('keeps metadata when subtitle JSON fails', async () => {
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '字幕失效视频',
							desc: '视频简介',
							pubdate: 1704067200,
							owner: { name: '测试 UP' },
							cid: 456,
							pages: [{ cid: 456, page: 1 }],
						},
					};
				}
				if (url.includes('/x/player/wbi/v2')) {
					return {
						code: 0,
						data: {
							subtitle: {
								subtitles: [
									{
										lan: 'zh-CN',
										lan_doc: '中文',
										subtitle_url: 'https://i0.hdslb.com/expired.json',
									},
								],
							},
						},
					};
				}
				throw new Error('字幕 URL 已失效');
			}
		);

		expect(data?.title).toBe('字幕失效视频');
		expect(data?.variables.bilibili_cid).toBe('456');
		expect(data?.variables.bilibili_embed).toContain('cid=456');
		expect(data?.variables.bilibili_transcript).toBe('');
		expect(data?.variables.bilibili_error).toBe('字幕 URL 已失效');
	});

	test('treats an empty fallback response as no subtitle instead of primary failure', async () => {
		const data = await extractBilibiliClipData(
			'https://www.bilibili.com/video/BV1xx411c7mD/',
			async (url) => {
				if (url.includes('/x/web-interface/view')) {
					return {
						code: 0,
						data: {
							aid: 123,
							title: '无字幕视频',
							owner: { name: '测试 UP' },
							cid: 456,
							pages: [{ cid: 456, page: 1 }],
						},
					};
				}
				if (url.includes('/x/player/wbi/v2')) {
					throw new Error('primary failed');
				}
				return { code: 0, data: { subtitle: { subtitles: [] } } };
			}
		);

		expect(data?.variables.bilibili_transcript).toBe('');
		expect(data?.variables.bilibili_error).toBe('当前视频未检测到可用字幕轨');
	});

	test('normalizes and formats subtitle body items', () => {
		const items = normalizeSubtitleItems([
			{ from: 3723.4, to: 3725, content: '  hello   world  ' },
			{ from: 4, to: 5, content: '' },
		]);

		expect(formatTranscript(items, true)).toBe('[01:02:03] hello world');
		expect(formatTranscript(items, false)).toBe('hello world');
	});
});
