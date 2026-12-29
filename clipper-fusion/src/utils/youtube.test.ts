import { describe, expect, test } from 'vitest';
import { parseHTML } from 'linkedom';
import {
	extractYouTubeSubtitleTracks,
	extractYouTubeVideoId,
	extractYouTubeSubtitleTracksFromPlayerResponse,
	isYouTubeVideoUrl,
} from './youtube';

describe('YouTube utilities', () => {
	test('parses YouTube video URLs', () => {
		expect(isYouTubeVideoUrl('https://www.youtube.com/watch?v=abc123')).toBe(true);
		expect(isYouTubeVideoUrl('https://youtu.be/abc123')).toBe(true);
		expect(isYouTubeVideoUrl('https://www.youtube.com/shorts/short123')).toBe(true);
		expect(isYouTubeVideoUrl('https://www.youtube.com/@obsidian')).toBe(false);
		expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=abc123&list=xyz')).toBe('abc123');
		expect(extractYouTubeVideoId('https://youtu.be/xyz789?t=3')).toBe('xyz789');
		expect(extractYouTubeVideoId('https://www.youtube.com/shorts/short123')).toBe('short123');
	});

	test('extracts subtitle tracks from player response', () => {
		const tracks = extractYouTubeSubtitleTracksFromPlayerResponse({
			captions: {
				playerCaptionsTracklistRenderer: {
					captionTracks: [
						{
							languageCode: 'zh-CN',
							name: { simpleText: 'Chinese (Simplified)' },
							baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh-CN',
						},
						{
							languageCode: 'en',
							name: { runs: [{ text: 'English' }] },
							baseUrl: 'https://www.youtube.com/api/timedtext?lang=en',
						},
					],
				},
			},
		});

		expect(tracks).toEqual([
			{ lan: 'zh-CN', lanDoc: 'Chinese (Simplified)' },
			{ lan: 'en', lanDoc: 'English' },
		]);
	});

	test('falls back to fresh player API data when inline data is stale', async () => {
		const { document } = parseHTML(`
			<html>
				<body>
					<script>
						var ytInitialPlayerResponse = {"videoDetails":{"videoId":"old-video"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[]}}};
					</script>
				</body>
			</html>
		`);
		const requestedClients: string[] = [];
		const tracks = await extractYouTubeSubtitleTracks(
			document,
			'https://www.youtube.com/watch?v=fresh-video',
			async (_url, init) => {
				const body = JSON.parse(String(init?.body || '{}'));
				requestedClients.push(body.context.client.clientName);
				return new Response(JSON.stringify({
					captions: {
						playerCaptionsTracklistRenderer: {
							captionTracks: [
								{
									languageCode: 'en',
									name: { simpleText: 'English' },
									baseUrl: 'https://www.youtube.com/api/timedtext?lang=en',
								},
								{
									languageCode: 'zh-CN',
									name: { simpleText: 'Chinese (Simplified)' },
									baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh-CN',
								},
							],
						},
					},
				}), { status: 200 });
			},
			'zh-CN'
		);

		expect(requestedClients).toEqual(['IOS']);
		expect(tracks).toEqual([
			{ lan: 'zh-CN', lanDoc: 'Chinese (Simplified)' },
			{ lan: 'en', lanDoc: 'English' },
		]);
	});
});
