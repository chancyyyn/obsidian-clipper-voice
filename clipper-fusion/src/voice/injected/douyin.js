// Runs once in the page's JavaScript world. Return media URLs only. No extension
// state, API key, or transcription data is ever passed into the page.
(() => {
  if (!/(^|\.)douyin\.com$/.test(location.hostname)) return;
  const id = new URL(location.href).searchParams.get("modal_id") ||
    location.pathname.match(/\/video\/(\d+)/)?.[1] || "";
  const urls = new Set();
  const visibleArea = el => {
    const r = el.getBoundingClientRect();
    return Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top)) *
      Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left));
  };
  const video = [...document.querySelectorAll("video")].filter(v => visibleArea(v))
    .sort((a,b) => Number(a.paused)-Number(b.paused) || visibleArea(b)-visibleArea(a))[0];

  function add(value,depth=0) {
    if (!value || depth>6 || urls.size>=24) return;
    if (typeof value === "string") {
      if (/^https?:\/\//.test(value) && value.length < 16000 && !/\.(m3u8|ts|m4s)\b/i.test(value)) {
        urls.add(value.replace(/^http:/,"https:"));
      } else if (/^[[{]/.test(value) && value.length < 500000) {
        try { add(JSON.parse(value),depth+1); } catch { /* Not a media list. */ }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value.slice(0,16)) add(item,depth+1);
    } else if (typeof value === "object") {
      for (const k of ["audio","audio_list","audioList","audioBitrate","audio_bit_rate","audioMeta","audio_meta",
        "main_url","mainUrl","baseUrl","base_url","src","url","urlList","url_list","playAddr","play_addr",
        "playApi","play_addr_h264","bitRate","bit_rate","backup_url","backupUrl","backup_url_list"]) {
        if (value[k]) add(value[k],depth+1);
      }
    }
  }

  // Avoid grabbing recommendations or neighboring slides. Only inspect the
  // current player's ancestors and match the long work ID as a string.
  function fromItem(item) {
    const itemID = item?.awemeId || item?.aweme_id;
    if (!itemID || (id && String(itemID) !== id)) return;
    add(item.video);
  }
  try {
    for (let el=video; el; el=el.parentElement) {
      const key = Object.keys(el).find(k => k.startsWith("__reactFiber$"));
      if (!key) continue;
      let fiber = el[key];
      for (let n=0; fiber && n<48; n++,fiber=fiber.return) {
        const props = fiber.memoizedProps || {};
        for (const item of [props,props.awemeInfo,props.aweme,props.videoDetail,props.item,props.data,props.value?.awemeInfo]) {
          fromItem(item);
        }
        const player = props.playerInstance || props.playerRef?.current?.getPlayer?.();
        add(player?._snapshotPlayUrl);
        add(player?._config?._config?.baseConfig?.url);
        let dep = fiber.dependencies?.firstContext;
        for (let j=0; dep && j<12; j++,dep=dep.next) {
          fromItem(dep.memoizedValue?.modalVideoDetail);
          fromItem(dep.memoizedValue?.awemeInfo);
        }
      }
      break;
    }
  } catch { /* Player internals vary across site versions. */ }

  return {id,urls:[...urls]};
})();
