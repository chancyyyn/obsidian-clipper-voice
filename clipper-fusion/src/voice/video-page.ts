import browser from 'webextension-polyfill';
import { extractBilibiliClipData, isBilibiliVideoUrl } from '../utils/bilibili';
import { fetchBilibiliJson } from '../utils/bilibili-request';
import type { ContentResponse } from '../utils/content-extractor';

// Avoid parsing the surrounding feed or comments as the video body.
// Ordinary pages and image posts still use the original extractor.
export async function videoPage(tabId:number,url:string,language:string):Promise<ContentResponse|null> {
  const host=new URL(url).hostname;
  const bili=isBilibiliVideoUrl(url);
  if (!bili && !/(^|\.)(douyin|xiaohongshu)\.com$/.test(host)) return null;
  const [frame] = await browser.scripting.executeScript({
    target:{tabId},files:[bili?'voice/bilibili.js':'voice/scan.js'],...(bili?{world:'MAIN'}:{})
  } as any);
  const item=frame?.result as any;
  if (!bili && !item?.isVideo) {
    if (!item?.noteID || item.error) return null;
    // A note opened over the feed can exist before its <video> element does.
    const [detail] = await browser.scripting.executeScript({
      target:{tabId},files:['voice/xiaohongshu.js'],world:'MAIN'
    } as any);
    const live=detail?.result as any;
    if (live?.id!==item.noteID || live?.type!=='video') return null;
  }
  const bundle=bili ? await extractBilibiliClipData(url, path=>Promise.race([
    fetchBilibiliJson(path),
    new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('字幕请求超时')),5500))
  ]),{preferredSubtitleLanguage:language}) : null;
  const title=bundle?.title || item?.title || (await browser.tabs.get(tabId)).title || host;
  const description=bundle?.description || item?.description || item?.body || '';
  const article=document.createElement('p');
  article.textContent=description || title;
  const vars=bundle?.variables || {};
  if (bili && !vars.bilibili_cid && item?.cid && item?.bvid===vars.bilibili_bvid) {
    vars.bilibili_cid=String(item.cid);
  }
  return {title,description,author:bundle?.author || item?.author || '',content:article.outerHTML,
    extractedContent:vars,site:bili?'Bilibili':item.site,domain:host,selectedHtml:'',fullHtml:article.outerHTML,
    schemaOrgData:[],highlights:[],image:'',favicon:'',parseTime:0,published:bundle?.published || '',
    wordCount:description.length,language:'zh-CN',metaTags:[]};
}
