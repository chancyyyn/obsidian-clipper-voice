import browser from 'webextension-polyfill';
import { extractBvid, extractPageIndex, isBilibiliVideoUrl } from '../utils/bilibili';
import { extractYouTubeVideoId } from '../utils/youtube';
import { isMediaURL } from './audio';

export type Variables = Record<string,string>;
export type Source = {url:string; origin:string};
export type Media = {
  site:string; id:string; duration:number; sources:Source[];
  title?:string; author?:string; description?:string;
};

async function readPage(tabId:number,file:string,main=true) {
  const [frame] = await browser.scripting.executeScript({
    target:{tabId}, files:['voice/'+file+'.js'], ...(main ? {world:'MAIN'} : {})
  } as any);
  return frame?.result as any;
}

function unique(items:Source[]) {
  const urls = new Set<string>();
  return items.filter(s => typeof s.url === 'string' && s.url.length < 16000 &&
    isMediaURL(s.url) && !urls.has(s.url) && urls.add(s.url)).slice(0,16);
}

export async function identify(tabId:number,url:string,v:Variables):Promise<Media|null> {
  const u = new URL(url);
  if (isBilibiliVideoUrl(url)) {
    const bvid=extractBvid(url), page=extractPageIndex(url);
    const info = await readPage(tabId,'bilibili').catch(() => null);
    if (info?.bvid && (info.bvid!==bvid || info.page!==page)) throw Error('视频分 P 已切换，请重新打开剪藏。');
    const matched = info?.bvid === bvid && info.page === page ? info : null;
    const cid = v['{{bilibili_cid}}'] || matched?.cid || '';
    if (!bvid) return null;
    const urls:string[] = matched?.cid === cid && Array.isArray(matched.urls) ? matched.urls : [];
    return {site:'B 站',id:'bili:'+bvid+':'+page+':'+cid,duration:Number(matched?.duration)||0,
      sources:unique(urls.map(url => ({url,origin:'分 P 音轨'})))};
  }
  const yt=extractYouTubeVideoId(url);
  if (yt) return {site:'YouTube',id:'yt:'+yt,duration:0,sources:[]};
  const xhs=/(^|\.)xiaohongshu\.com$/.test(u.hostname);
  if (!xhs && !/(^|\.)douyin\.com$/.test(u.hostname)) return null;
  const item = await readPage(tabId,'scan',false);
  if (!item || item.error) return null;
  const live = await readPage(tabId,xhs?'xiaohongshu':'douyin').catch(()=>null);
  const id = xhs ? item.noteID : item.videoID;
  if (live && live.id !== id) throw Error('作品已切换，请重新打开剪藏。');
  const urls:string[] = Array.isArray(live?.urls) ? live.urls : [];
  if (!item.isVideo && live?.type !== 'video' && !urls.length) return null;
  const primary=unique(urls.map(url => ({url,origin:'当前作品'})));
  const sources=unique([...primary,...item.sources.filter((s:Source) => !xhs || !primary.length || s.origin !== '页面候选')]);
  const duration=Number(item.duration || live?.duration)||0;
  return {site:item.site,id:item.site+':'+(id || (item.url+'|'+item.title+'|'+duration)),duration,
    sources,title:item.title,author:item.author,description:item.body};
}

// The regular player endpoint returns full DASH audio objects, even when the
// file name ends in .m4s. Ignore split video-only tracks and multi-part durl.
export async function biliAudio(media:Media,signal:AbortSignal) {
  const [,bvid,,cid]=media.id.split(':');
  if (!/^BV[\da-z]+$/i.test(bvid) || !/^\d+$/.test(cid)) return;
  const params = new URLSearchParams({bvid,cid,qn:'16',fnval:'16'});
  const res=await fetch('https://api.bilibili.com/x/player/playurl?'+params,
    {credentials:'include',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error',cache:'no-store'});
  if (!res.ok) throw Error('B 站音轨请求失败（'+res.status+'）。');
  const {code,data}=await res.json();
  if (code!==0 || !data) throw Error('B 站没有返回这集的音轨。');
  const tracks = (data.dash?.audio || []).filter((a:any) => /^mp4a/.test(a.codecs))
    .sort((a:any,b:any)=>a.bandwidth-b.bandwidth);
  const candidates:Source[]=[];
  if (!tracks.length && data.durl?.length===1) tracks.push(data.durl[0]);
  for (const track of tracks) {
    const backups=track.backupUrl || track.backup_url;
    for (const url of [track.baseUrl || track.base_url || track.url,...(Array.isArray(backups)?backups:[])]) {
      candidates.push({url,origin:'当前分 P'});
    }
  }
  media.duration ||= Number(data.timelength)/1000 || 0;
  media.sources=unique([...candidates,...media.sources]);
}

export function durationLabel(seconds:number) {
  const time=Math.round(seconds);
  return time>0 ? Math.floor(time/60)+':'+String(time%60).padStart(2,'0') : '';
}
