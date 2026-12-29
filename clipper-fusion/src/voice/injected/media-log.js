// The page's Resource Timing list can fill up before a video opens in Likes.
// Keep only recent media addresses in this tab's isolated script world.
// No fetch, extension storage or communication with the page.
(() => {
  if (typeof PerformanceObserver !== "function" || globalThis.recentMedia) return;
  const match = /(^|\.)xiaohongshu\.com$/.test(location.hostname)
    ? /^https:\/\/sns-(?:video|bak)(?:-[\w-]+)?\.xhscdn\.com\//i
    : /^https:\/\/(?:[\w-]+\.)*douyinvod\.(?:com|cn)\//i;
  const entries = new Map();
  globalThis.recentMedia = entries;
  const observer = new PerformanceObserver(list => {
    for (const {name} of list.getEntries()) {
      if (!match.test(name) ||
          /\.(m3u8|m4s|ts)\b/i.test(name) || name.length > 16000) continue;
      entries.delete(name);
      entries.set(name,location.pathname);
      if (entries.size > 32) entries.delete(entries.keys().next().value);
    }
  });
  observer.observe({entryTypes:["resource"]});
})();
