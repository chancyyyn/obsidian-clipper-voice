import browser from './browser-polyfill';

export async function fetchBilibiliJson(url: string): Promise<any> {
	const response = await browser.runtime.sendMessage({
		action: 'fetchProxy',
		url,
		options: {
			method: 'GET',
			credentials: 'include',
			cache: 'no-store',
			referrer: 'https://www.bilibili.com/',
			referrerPolicy: 'strict-origin-when-cross-origin',
			headers: {
				Accept: 'application/json, text/plain, */*',
				'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
				'Cache-Control': 'no-cache',
				Pragma: 'no-cache',
			},
		},
	}) as { ok: boolean; status: number; text?: string; error?: string };

	if (!response?.ok) {
		throw new Error(response?.error || `请求失败：HTTP ${response?.status ?? 0}`);
	}

	try {
		return JSON.parse(response.text || '');
	} catch {
		throw new Error('Bilibili 返回了无法解析的 JSON');
	}
}
