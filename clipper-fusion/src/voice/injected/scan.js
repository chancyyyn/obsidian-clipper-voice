// Runs in the isolated world, only after a toolbar click. Return plain data.
(() => {
  const site = location.hostname;
  const xhs = /(^|\.)xiaohongshu\.com$/.test(site);
  if (!xhs && !/(^|\.)douyin\.com$/.test(site)) {
    return { error: "请先在 Safari 打开抖音视频或小红书笔记。分享短链接请等跳转完成。" };
  }

  const clean = s => typeof s === "string" ? s.replace(/\u200b/g, "").trim() : "";
  const visibleArea = el => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return 0;
    return Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) *
      Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
  };
  const largest = (root, selector) => [...root.querySelectorAll(selector)]
    .map(el => [el, visibleArea(el)]).filter(([,area]) => area)
    .sort((a,b) => b[1]-a[1])[0]?.[0];
  const address = new URL(location.href);
  const pathID = location.pathname.match(/\/(?:explore|discovery\/item|search_result|user\/profile\/[^/]+)\/([a-f0-9]{16,32})/i)?.[1];
  const noteID = [pathID,address.searchParams.get("note_id"),address.searchParams.get("noteId")]
    .find(id => /^[a-f0-9]{16,32}$/i.test(id));
  const videoID = [address.searchParams.get("modal_id"), location.pathname.match(/\/(?:video|note)\/(\d+)/)?.[1]]
    .find(id => /^\d+$/.test(id));

  // Read only the selected note from embedded JSON. Never execute page scripts.
  function initialNote() {
    if (!noteID) return;
    for (const script of document.scripts) {
      if (script.src || !script.textContent.includes("window.__INITIAL_STATE__")) continue;
      const raw = script.textContent.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*\})/)?.[1];
      if (!raw) continue;
      try {
        const state = JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|\bundefined\b/g,
          token => token === "undefined" ? "null" : token));
        return state.note?.noteDetailMap?.[noteID]?.note;
      } catch { /* The visible note still works without embedded data. */ }
    }
  }
  const note = xhs ? initialNote() : null;
  const container = xhs ? largest(document, ".note-container, #noteContainer") || largest(document, ".note-detail-mask") : null;
  const active = !xhs && largest(document,'[data-e2e="feed-active-video"]');
  const player = largest(container || active || document, "video, audio") ||
    [...(container || active || document).querySelectorAll("audio")].find(el => !el.paused);
  const slide = player?.closest('[data-e2e="feed-active-video"],[data-e2e="feed-video"],[data-e2e="video-detail"],[data-aweme-id],.swiper-slide');
  const root = xhs ? container || document : active || slide || document;
  const first = selector => root.querySelector(selector);
  const read = selector => {
    const el = first(selector);
    if (!el) return "";
    // Preserve paragraph breaks, but don't include an expand button or duplicated tags.
    const copy = el.cloneNode(true);
    copy.querySelectorAll('button, [aria-hidden="true"], .show-more, .expand, .tag, #hash-tag, a[href*="/search_result?keyword="]').forEach(n => n.remove());
    copy.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
    copy.querySelectorAll("img[alt]").forEach(img => img.replaceWith(img.alt));
    copy.querySelectorAll("p,div").forEach(p => p.append("\n"));
    return clean(copy.textContent);
  };
  const meta = key => clean(document.querySelector('meta[property="og:' + key + '"]')?.content);
  if (xhs && !container && !first("#detail-desc, #detail-title") && !note && !noteID && (!player || player.paused)) {
    return { error: "没有读到笔记。请打开单篇笔记，确认能看到正文或视频后再试。" };
  }
  if (!xhs && !player && !videoID && !first('[data-e2e="feed-active-video"]')) {
    return {error:"请打开一条抖音作品，等视频开始播放后再点插件。"};
  }
  const tags = new Set();
  function addTag(value) {
    const tag = clean(value).replace(/^#+/, "").replace(/\[话题\]#?$/, "").replace(/#$/, "");
    if (tag && tag.length <= 80) tags.add("#" + tag);
  }
  const descSelector = xhs ? "#detail-desc, .note-content .desc, .note-text" :
    '[data-e2e="video-desc"], [data-e2e="feed-video-desc"], [data-e2e="video-title"], h1';
  first(descSelector)?.querySelectorAll('#hash-tag,.tag,a[href*="search"],a[href*="hashtag"]').forEach(a => {
    if (a.textContent.trim().startsWith("#")) addTag(a.textContent);
  });
  if (Array.isArray(note?.tagList)) note.tagList.forEach(t => addTag(t?.name));
  let body = clean(note?.desc) || read(descSelector);
  if (!body && !xhs && location.pathname.startsWith("/video/")) body = meta("description");
  body = body.replace(/#([^#\n]+?)\[话题\]#/g, (_,name) => { addTag(name); return ""; })
    .replace(/(^|\s)#([^\s#，。！、,!?]{1,80})(?=[\s#，。！、,!?]|$)/gu, (_,prefix,name) => { addTag(name); return prefix; })
    .replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
  const title = xhs ? clean(note?.title) || read("#detail-title, .note-content .title") :
    (body.split("\n")[0].slice(0,52) || (videoID && !slide ? meta("title") : ""));
  const author = xhs ? clean(note?.user?.nickname) || read(".author .username, .author-wrapper .name, .user-name") :
    read('[data-e2e="video-author-name"], [data-e2e="feed-video-author"], [data-e2e="video-author"]');
  const sources = [];
  function add(raw, origin) {
    if (typeof raw !== "string" || !/^(?:https?:)?\/\//i.test(raw)) return;
    try {
      const u = new URL(raw,location.href);
      if (u.protocol === "http:") u.protocol = "https:";
      if (u.protocol !== "https:" || u.username || u.password || u.port || /\.(m3u8|m4s|ts)(\?|$)/i.test(u.href)) return;
      if (!sources.some(s => s.url === u.href) && sources.length < 12) sources.push({url:u.href,origin});
    } catch { /* Ignore incomplete URLs during player setup. */ }
  }
  if (player) {
    add(player.currentSrc, "当前播放器");
    add(player.src, "当前播放器");
    player.querySelectorAll("source[src]").forEach(s => add(s.src,"播放器备用"));
  }
  const streams = note?.video?.media?.stream || {};
  for (const item of Object.values(streams).flat()) {
    add(item?.masterUrl, "笔记视频");
    if (Array.isArray(item?.backupUrls)) item.backupUrls.forEach(url => add(url, "笔记备用"));
  }
  const original = note?.video?.consumer?.originVideoKey;
  if (typeof original === "string" && /^[\w/-]+$/.test(original)) add("https://sns-video-bd.xhscdn.com/" + original,"笔记原视频");
  const isVideo = Boolean(player || note?.type === "video" || sources.length || (!xhs && !location.pathname.startsWith("/note/")));
  if (isVideo) {
    // A blob: player may use cached network resources. These can also be preloads.
    if (globalThis.recentMedia) {
      for (const [url,path] of [...globalThis.recentMedia].reverse()) {
        if (!xhs || path === location.pathname) add(url, "页面候选");
      }
    }
    const entries = performance.getEntriesByType("resource").reverse();
    for (const r of entries) {
      if (xhs) {
        if (/^https:\/\/sns-(?:video|bak)(?:-[\w-]+)?\.xhscdn\.com\//i.test(r.name) ||
            /(?:\.(mp4|m4a)\b|\/stream\/|\/pre_post\/|mime_type=(audio|video))/i.test(r.name)) add(r.name, "页面候选");
        continue;
      }
      if (/^https:\/\/(?:[\w-]+\.)*douyinpic\.com\//i.test(r.name)) continue;
      if (/^https:\/\/(?:[\w-]+\.)*douyinvod\.(?:com|cn)\//i.test(r.name) ||
          /(?:\.mp4\b|\/video\/tos\/|mime_type=(audio|video)|\.m4a\b|\/stream\/|\/obj\/tos-|\/pre_post\/)/i.test(r.name)) add(r.name, "页面候选");
    }
  }
  if (!body && !title && !tags.size && !isVideo && !noteID) return {error:"这篇笔记暂无可读取的文字。图片内的文字需要另外识别。"};
  const url = xhs && noteID ? "https://www.xiaohongshu.com/explore/" + noteID :
    !xhs && videoID ? "https://www.douyin.com/video/" + videoID : location.origin + location.pathname;
  return {site:xhs ? "小红书" : "抖音", author:author.slice(0,100), title:clean(title).slice(0,200),
    body:body.slice(0,50000), tags:[...tags].slice(0,100), isVideo, sources, url,
    noteID:noteID || "", videoID:videoID || "", duration:Number.isFinite(player?.duration) ? player.duration : null};
})();
