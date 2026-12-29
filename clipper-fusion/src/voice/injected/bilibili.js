// Only look at the requested part. Page data is untrusted and never receives a key.
(() => {
  if (location.hostname !== "www.bilibili.com") return;
  const url = new URL(location.href);
  const bvid = url.searchParams.get("bvid") || location.pathname.match(/\/video\/(BV\w+)/)?.[1];
  const page = Number(url.searchParams.get("p") || url.searchParams.get("page") || 1);
  const video = window.__INITIAL_STATE__?.videoData;
  if (!bvid || video?.bvid !== bvid) return {bvid,page};
  const part = video.pages?.find(v => v.page === page);
  const cid = part?.cid || (page === 1 && video.cid);
  const data = window.__playinfo__?.data;
  const match = cid && String(video.cid) === String(cid);
  const urls = match ? (data?.dash?.audio || []).filter(a => a.codecs?.startsWith("mp4a"))
    .map(a => a.baseUrl || a.base_url).filter(u => typeof u === "string" && u.includes("/"+cid+"/")).slice(0,6) : [];
  return {bvid,page,title:String(video.title||"").slice(0,300),author:String(video.owner?.name||"").slice(0,120),description:String(video.desc||"").slice(0,5000),cid:cid ? String(cid) : "",duration:part?.duration || 0,urls};
})();
