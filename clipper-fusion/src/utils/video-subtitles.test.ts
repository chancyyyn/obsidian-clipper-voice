import { describe, expect, test } from 'vitest';
import {
	buildSubtitleSelectorState,
	getSubtitleVariableKeys,
	parseSubtitleOptions,
} from './video-subtitles';

describe('video subtitle selector state', () => {
	test('uses Bilibili subtitle track variables for selectable options', () => {
		const state = buildSubtitleSelectorState({
			currentUrl: 'https://www.bilibili.com/video/BV1xx411c7mD/',
			selectedLanguage: 'zh-CN',
			variables: {
				'{{bilibili_subtitle_lang_code}}': 'zh-CN',
				'{{bilibili_subtitle_tracks}}': JSON.stringify([
					{ lan: 'zh-CN', lanDoc: '中文' },
					{ lan: 'en-US', lanDoc: 'English' },
				]),
			},
			fallbackChineseLabel: '中文',
		});

		expect(getSubtitleVariableKeys('https://www.bilibili.com/video/BV1xx411c7mD/')).toEqual({
			tracks: '{{bilibili_subtitle_tracks}}',
			selected: '{{bilibili_subtitle_lang_code}}',
		});
		expect(state.visible).toBe(true);
		expect(state.selectedLanguage).toBe('zh-CN');
		expect(state.options).toEqual([
			{ lan: 'zh-CN', lanDoc: '中文' },
			{ lan: 'en-US', lanDoc: 'English' },
		]);
	});

	test('uses YouTube subtitle track variables for selectable options', () => {
		const state = buildSubtitleSelectorState({
			currentUrl: 'https://www.youtube.com/watch?v=abc123',
			selectedLanguage: 'zh-CN',
			variables: {
				'{{youtube_subtitle_lang_code}}': 'zh-CN',
				'{{youtube_subtitle_tracks}}': JSON.stringify([
					{ lan: 'zh-CN', lanDoc: 'Chinese (Simplified)' },
					{ lan: 'en', lanDoc: 'English' },
				]),
			},
			fallbackChineseLabel: '中文',
		});

		expect(getSubtitleVariableKeys('https://www.youtube.com/watch?v=abc123')).toEqual({
			tracks: '{{youtube_subtitle_tracks}}',
			selected: '{{youtube_subtitle_lang_code}}',
		});
		expect(state.visible).toBe(true);
		expect(state.selectedLanguage).toBe('zh-CN');
		expect(state.options).toHaveLength(2);
	});

	test('keeps a video subtitle selector visible while tracks are still loading', () => {
		const state = buildSubtitleSelectorState({
			currentUrl: 'https://www.youtube.com/watch?v=abc123',
			selectedLanguage: 'zh-CN',
			fallbackChineseLabel: '中文',
		});

		expect(state.visible).toBe(true);
		expect(state.selectedLanguage).toBe('zh-CN');
		expect(state.options).toEqual([{ lan: 'zh-CN', lanDoc: '中文' }]);
	});

	test('parses and deduplicates subtitle options', () => {
		expect(parseSubtitleOptions(JSON.stringify([
			{ lan: 'zh-CN', lanDoc: '中文' },
			{ lan: 'zh-CN', lanDoc: '重复中文' },
			{ lan: 'en', lanDoc: 'English' },
		]))).toEqual([
			{ lan: 'zh-CN', lanDoc: '中文' },
			{ lan: 'en', lanDoc: 'English' },
		]);
	});
});
