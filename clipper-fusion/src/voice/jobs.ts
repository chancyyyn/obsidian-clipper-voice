import browser from 'webextension-polyfill';
import { CHUNK, LIMIT, transcribe } from './audio';

export type Progress = {
  hash:string; total:number; done:number; text:string; duration:number;
  state:'running'|'paused'|'done'; message?:string;
};
type Job = {key:string; token:string; audio:Int16Array; bytes:number; progress:Progress; stop:AbortController};
const jobs = new Map<string, Job>();

function paragraphs(raw:string) {
  const result:string[]=[];
  let part='';
  for (const sentence of raw.trim().split(/(?<=[。！？!?])|\n+/u)) {
    if (!sentence) continue;
    if (part && (part.length >= 150 || part.length + sentence.length > 300)) {
      result.push(part.trim()); part='';
    }
    part+=sentence;
  }
  if (part) result.push(part.trim());
  return result.join('\n\n');
}

async function processJob(job:Job,apiKey:string) {
  const {key,progress,audio,stop}=job;
  try {
    while (progress.done < progress.total) {
      const start=progress.done*CHUNK;
      const text=await transcribe(audio.subarray(start,start+CHUNK),apiKey,
        AbortSignal.any([stop.signal,AbortSignal.timeout(180000)]));
      progress.text=[progress.text,paragraphs(text)].filter(Boolean).join('\n\n');
      progress.done++;
      if (progress.done===progress.total) progress.state='done';
      await browser.storage.session.set({[key]:progress});
    }
  } catch(e) {
    progress.state='paused';
    progress.message=stop.signal.aborted ? '已停止。已提交的请求仍可能计费。' :
      e instanceof TypeError ? '无法连接硅基流动，请检查网络与扩展权限。' :
      e instanceof Error ? e.message : '转写中断，请重试。';
    await browser.storage.session.set({[key]:progress});
  } finally {
    jobs.delete(key);
  }
}

async function handle(m:any) {
  const {key,op,token}=m;
  if (typeof key!=='string' || !/^voice:[a-f0-9]{64}$/.test(key)) throw Error('任务标识无效。');
  const active=jobs.get(key);
  if (op==='check') return {running:!!active};
  if (op==='stop') {
    active?.stop.abort();
    if (active && active.bytes<active.audio.byteLength) jobs.delete(key);
    return {};
  }
  if (op==='prepare') {
    if (active) throw Error('当前视频已有任务，请稍后再试。');
    if (!(Number.isSafeInteger(m.samples) && m.samples>0 && m.samples<=LIMIT/2)) throw Error('音轨过长，请分段处理。');
    const saved=(await browser.storage.session.get(key))[key] as Progress|undefined;
    if (jobs.has(key)) throw Error('当前视频已有任务。');
    if (saved?.state==='done') throw Error('已有完整转写，请重新打开剪藏。');
    if (saved?.done && saved.hash!==m.hash) throw Error('音频已变化，无法接续。请选择原来的音源。');
    const progress:Progress={hash:m.hash,total:Math.ceil(m.samples/CHUNK),done:saved?.done||0,
      text:saved?.text||'',duration:m.duration,state:'running'};
    const job={key,token,audio:new Int16Array(m.samples),bytes:0,progress,stop:new AbortController()};
    jobs.set(key,job);
    // A closed popup may leave an incomplete transfer. Never upload it.
    setTimeout(()=>{
      const pending=jobs.get(key);
      if (pending && pending.token===token && pending.bytes<pending.audio.byteLength) jobs.delete(key);
    },90000);
    return {};
  }
  if (!active || token!==active.token) throw Error('后台连接已中断，请重新读取。');
  if (op!=='part' || active.bytes!==m.offset || active.bytes>=active.audio.byteLength) throw Error('音频顺序异常。');
  const binary=atob(m.data);
  const dest=new Uint8Array(active.audio.buffer);
  if (active.bytes+binary.length>dest.length) throw Error('音频长度异常。');
  for(let i=0;i<binary.length;i++) dest[active.bytes++]=binary.charCodeAt(i);
  if (active.bytes===dest.length) {
    try {
      const apiKey=(await browser.storage.local.get('voiceKey')).voiceKey;
      if (!apiKey || typeof apiKey!=='string') throw Error('请先填写硅基流动密钥。');
      await browser.storage.session.set({[key]:active.progress});
      void processJob(active,apiKey);
    } catch (e) {
      jobs.delete(key); throw e;
    }
  }
  return {};
}

browser.runtime.onMessage.addListener((msg:any,sender) => {
  if (msg?.action!=='voiceTask') return;
  // Only the extension's own top-level popup can submit audio.
  if (sender.tab || (sender.url && sender.url!==browser.runtime.getURL('popup.html'))) {
    return Promise.resolve({error:'请从工具栏弹窗发起转写。'});
  }
  return handle(msg).catch(e=>({error:e.message}));
});
