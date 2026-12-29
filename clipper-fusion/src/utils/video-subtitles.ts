import { isBilibiliVideoUrl } from './bilibili';
import { isYouTubeVideoUrl } from './youtube';

export interface SubtitleOption {
	lan: string;
	lanDoc: string;
}

export interface SubtitleSelectorState {
	visible: boolean;
	selectedLanguage: string;
	options: SubtitleOption[];
}

export function getSubtitleLabel(track: SubtitleOption): string {
	if (track.lanDoc && track.lan && track.lanDoc !== track.lan) {
		return `${track.lanDoc} (${track.lan})`;
	}
	return track.lanDoc || track.lan;
}

export function parseSubtitleOptions(value: string | undefined): SubtitleOption[] {
	if (!value) return [];
	try {
		const parsed = JSON.parse(value);
		if (!Array.isArray(parsed)) return [];
		const seen = new Set<string>();
		return parsed
			.map((item: any) => ({
				lan: String(item?.lan || '').trim(),
				lanDoc: String(item?.lanDoc || '').trim(),
			}))
			.filter((track) => track.lan)
			.filter((track) => {
				if (seen.has(track.lan)) return false;
				seen.add(track.lan);
				return true;
			});
	} catch {
		return [];
	}
}

export function getSubtitleVariableKeys(currentUrl: string): { tracks: string; selected: string } | null {
	if (isBilibiliVideoUrl(currentUrl)) {
		return {
			tracks: '{{bilibili_subtitle_tracks}}',
			selected: '{{bilibili_subtitle_lang_code}}',
		};
	}
	if (isYouTubeVideoUrl(currentUrl)) {
		return {
			tracks: '{{youtube_subtitle_tracks}}',
			selected: '{{youtube_subtitle_lang_code}}',
		};
	}
	return null;
}

export function buildSubtitleSelectorState({
	currentUrl,
	variables,
	selectedLanguage,
	fallbackChineseLabel,
}: {
	currentUrl: string;
	variables?: { [key: string]: string };
	selectedLanguage: string;
	fallbackChineseLabel: string;
}): SubtitleSelectorState {
	const variableKeys = getSubtitleVariableKeys(currentUrl);
	if (!variableKeys) {
		return {
			visible: false,
			selectedLanguage: 'zh-CN',
			options: [],
		};
	}

	let nextSelectedLanguage = variables?.[variableKeys.selected] || selectedLanguage || 'zh-CN';
	const rawTracks = variables?.[variableKeys.tracks];
	const tracks = parseSubtitleOptions(rawTracks);
	if (rawTracks !== undefined && tracks.length === 0) {
		return {
			visible: false,
			selectedLanguage: nextSelectedLanguage,
			options: [],
		};
	}

	const options = tracks.length > 0
		? tracks
		: [{
			lan: nextSelectedLanguage,
			lanDoc: nextSelectedLanguage === 'zh-CN' ? fallbackChineseLabel : nextSelectedLanguage,
		}];

	if (!options.some((track) => track.lan === nextSelectedLanguage)) {
		nextSelectedLanguage = options[0].lan;
	}

	return {
		visible: !(options.length <= 1 && rawTracks !== undefined),
		selectedLanguage: nextSelectedLanguage,
		options,
	};
}
