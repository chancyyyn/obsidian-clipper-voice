// A card opened over the feed updates the live note map without updating the
// original HTML. Read only this note, never the rest of the feed or login data.
(() => {
  if (!/(^|\.)xiaohongshu\.com$/.test(location.hostname)) return;
  const params = new URL(location.href).searchParams;
  const id = [location.pathname.match(/\/(?:explore|discovery\/item|search_result|user\/profile\/[^/]+)\/([a-f0-9]{16,32})/i)?.[1],
    params.get("note_id"),params.get("noteId")].find(v => /^[a-f0-9]{16,32}$/i.test(v));
  if (!id) return {id:""};
  const note = window.__INITIAL_STATE__?.note?.noteDetailMap?.[id]?.note;
  if (!note || (note.noteId && note.noteId !== id)) return {id};
  const urls = new Set();
  function add(value) {
    if (typeof value !== "string" || value.length > 16000 || urls.size >= 24) return;
    if (!/^(?:https?:)?\/\//i.test(value) || /\.(m3u8|m4s|ts)\b/i.test(value)) return;
    urls.add(value.replace(/^(?:http:)?\/\//i,"https://"));
  }
  let duration;
  const video = note.video;
  for (const media of [video?.media,video?.mediaV2]) {
    for (const stream of Object.values(media?.stream || {}).flat()) {
      add(stream?.masterUrl);
      if (Array.isArray(stream?.backupUrls)) stream.backupUrls.forEach(add);
      if (!duration && Number.isFinite(stream?.duration) && stream.duration > 0) {
        duration = stream.duration / 1000;
      }
    }
  }
  const key = video?.consumer?.originVideoKey;
  if (typeof key === "string" && /^[\w/-]+$/.test(key)) add("https://sns-video-bd.xhscdn.com/" + key);
  return {id,urls:[...urls],duration:duration || null,
    type:note.type === "video" || urls.size ? "video" : note.type === "normal" ? "normal" : ""};
})();
