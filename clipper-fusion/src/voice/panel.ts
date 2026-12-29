import browser from 'webextension-polyfill';
import { decodeMedia, downloadMedia, LIMIT, SAMPLE_RATE, wav } from './audio';
import { identify, biliAudio, durationLabel, type Media, type Variables } from './sources';
import type { Progress } from './jobs';

const get = <T extends HTMLElement=HTMLElement>(name:string) => document.getElementById('voice'+(name?'-'+name:'')) as T;
let closePanel = () => {};
export function clearVoice() {
  closePanel();
  if (get('')) get('').hidden=true;
}
async function digest(data:BufferSource) {
  const hash=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
async function task(key:string,op:string,details={}) {
  const result=await browser.runtime.sendMessage({action:'voiceTask',op,key,...details}) as {running?:boolean;error?:string};
  if (!result || result.error) throw Error(result?.error || '后台未响应，请重新打开插件。');
  return result;
}
function base64(bytes:Uint8Array):Promise<string> {
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>resolve(String(r.result).split(',')[1]);
    r.onerror=()=>reject(Error('无法传递音频。'));
    r.readAsDataURL(new Blob([bytes as BlobPart]));
  });
}

function setTranscript(v:Variables,media:Media,text:string) {
  v['{{transcript}}']=text;
  v['{{transcript_source}}']='AI 转写';
  v['{{video_duration}}']=durationLabel(media.duration);
  if (media.site==='B 站') {
    v['{{bilibili_error}}']='';
    v['{{bilibili_transcript}}']=text;
    // Compatibility with the existing Bilibili template. Never invent timestamps.
    v['{{bilibili_transcript_timestamped}}']=text;
  }
}

export function withTranscript(body:string,format:string,v:Variables) {
  const text=v['{{transcript}}'];
  if (!text || !v['{{transcript_source}}'] || /\{\{\s*(?:bilibili_)?transcript(?:_timestamped)?\s*[}|]/.test(format)
      || body.includes(text)) return body;
  // Standard YouTube content already includes the transcript.
  if (v['{{platform}}']==='YouTube' && v['{{transcript_source}}']==='原生字幕' && format.includes('{{content}}')) return body;
  return [body.trimEnd(),'## '+v['{{transcript_source}}'],text].filter(Boolean).join('\n\n');
}

export async function prepareVoice(tabId:number,url:string,v:Variables,onReady:()=>Promise<void>) {
  if (!get('') || window.top!==window) return;
  const controller=new AbortController(), signal=controller.signal;
  let timer=0, previewURL='';
  const action=get<HTMLButtonElement>('action'), options=get<HTMLButtonElement>('options');
  const status=get('status'), badge=get('badge'), config=get('config');
  const audio=get<HTMLAudioElement>('preview'), source=get<HTMLSelectElement>('source');
  const file=get<HTMLInputElement>('file'), keyInput=get<HTMLInputElement>('key');
  closePanel=()=>{
    controller.abort(); window.clearTimeout(timer);
    audio.pause(); audio.removeAttribute('src');
    if (previewURL) URL.revokeObjectURL(previewURL);
    keyInput.value='';
  };
  const found=await identify(tabId,url,v);
  if (!found || signal.aborted) return;
  let media:Media=found;
  const native=media.site==='B 站' ? v['{{bilibili_transcript}}'] : media.site==='YouTube' ? v['{{transcript}}'] : '';
  const storageKey='voice:'+await digest(new TextEncoder().encode(media.id));
  const cache=await browser.storage.session.get(storageKey);
  let hasKey=!!(await browser.storage.local.get('voiceKey')).voiceKey;
  if (signal.aborted) return;
  let progress=cache[storageKey] as Progress|undefined;
  let pcm:Int16Array|undefined;
  let loading=false;
  const site=media.site;
  const note={tabId,sourceOrigin:new URL(url).origin};
  const time=()=> {
    v['{{video_duration}}']=get('duration').textContent=durationLabel(media.duration);
  };
  v['{{platform}}']=site;
  v['{{transcript_source}}']=native?'原生字幕':'';
  v['{{transcript}}']=native||'';
  if (media.title) v['{{title}}']=media.title;
  if (media.author) v['{{author}}']=media.author;
  if ((site==='抖音'||site==='小红书') && !v['{{selection}}'] && !v['{{highlights}}']) {
    v['{{content}}']=media.description || media.title || v['{{content}}'];
    if (media.description) v['{{description}}']=media.description;
  }
  get('').hidden=false;
  get('site').textContent=site+' · 视频';
  audio.hidden=config.hidden=true;
  get('inputs').hidden=false;
  options.hidden=action.hidden=false;
  file.value='';
  const save=get<HTMLButtonElement>('save'), clear=get<HTMLButtonElement>('clear');
  function refreshKey(saved:boolean) {
    hasKey=saved;
    keyInput.value='';
    keyInput.placeholder=saved?'已保存到本机 · 输入新密钥可替换':'硅基流动 API Key · 保存到本机';
    save.textContent=saved?'更新':'保存';
    clear.hidden=!saved;
  }
  refreshKey(hasKey);
  time();
  function say(text:string,warn=false) {
    status.textContent=text;
    status.classList.toggle('warn',warn);
    status.hidden=!text;
  }
  function setAction(label:string,disabled=false) {
    action.hidden=!label;
    action.disabled=disabled;
    action.textContent=label;
  }
  const isYT=site==='YouTube';
  const setSources=()=>{
    source.replaceChildren();
    media.sources.forEach((s,i)=>source.add(new Option(s.origin+' '+(i+1)+' · '+new URL(s.url).hostname,String(i))));
    source.hidden=!media.sources.length;
  };
  const busy=(flag:boolean)=>{
    loading=flag;
    source.disabled=file.disabled=get<HTMLButtonElement>('file-button').disabled=flag;
    save.disabled=clear.disabled=keyInput.disabled=flag;
  };
  async function saveKey() {
    const value=keyInput.value.trim();
    if (!/^[!-~]+$/.test(value)) throw Error('请填入有效的硅基流动 API Key。');
    try {
      await browser.storage.local.set({voiceKey:value});
    } catch {
      throw Error('密钥保存失败，请检查扩展存储权限。');
    }
    if (!signal.aborted) refreshKey(true);
  }
  busy(false);
  options.onclick=()=>{config.hidden=!config.hidden;};
  save.onclick=async ()=>{
    busy(true);
    try {
      await saveKey();
      if (!signal.aborted) say(pcm?'已保存。转写将发送音频给硅基流动，可能计费。':'密钥已保存到本机。');
    } catch (e) {
      if (!signal.aborted) say((e as Error).message,true);
    } finally { if (!signal.aborted) busy(false); }
  };
  clear.onclick=async ()=>{
    busy(true);
    try {
      await browser.storage.local.remove('voiceKey');
      await browser.storage.session.remove('voiceKey');
      if (!signal.aborted) {refreshKey(false); say('已清除本机密钥。');}
    } catch {
      if (!signal.aborted) say('清除失败，请重新打开设置确认。',true);
    } finally { if (!signal.aborted) busy(false); }
  };
  if (native?.trim()) {
    badge.textContent='已读取原生字幕';
    say(''); setAction(''); get('inputs').hidden=true;
    return;
  }
  const showReady=()=>{
    badge.textContent=progress?.done ? '已完成 '+progress.done+' / '+progress.total+' 段' : '音频就绪';
    say('仅将音频发给硅基流动，可能计费。');
    setAction(progress?.done?'继续转写':'开始转写');
    if (!hasKey && !keyInput.value) config.hidden=false;
  };
  async function load(local?:File,selected?:number) {
    busy(true);
    pcm=undefined;
    audio.pause(); audio.hidden=true;
    if (previewURL) URL.revokeObjectURL(previewURL);
    setAction('读取中…',true); say('正在本机提取音频，请保持弹窗打开。');
    try {
      if (local && local.size>LIMIT) throw Error('文件超过 256 MB，请先切分。');
      if (!local && selected===undefined) {
        let fresh=await identify(tabId,url,v);
        for (let attempt=0;attempt<3 && fresh && !fresh.sources.length && (site==='抖音'||site==='小红书');attempt++) {
          await new Promise(resolve=>setTimeout(resolve,850));
          signal.throwIfAborted();
          fresh=await identify(tabId,url,v);
        }
        if (!fresh || fresh.id!==media.id) throw Error('作品已变化，请重新打开剪藏。');
        media=fresh;
        if (site==='B 站') await biliAudio(media,signal).catch(e=>{if (!media.sources.length) throw e;});
        if (signal.aborted) return;
        setSources();
      }
      if (!local && !media.sources.length) throw Error('没有完整音轨。请播放后重试或选择本地文件。');
      const first=selected??0;
      const end=local || selected!==undefined ? first+1 : Math.min(5,media.sources.length);
      for(let i=first;i<end;i++) {
        try {
          if (!local) source.value=String(i);
          if (i>first) say('正在尝试备用音源 '+(i+1)+' / '+end);
          const data=local ? await local.arrayBuffer() : await downloadMedia(note,media.sources[i].url,AbortSignal.any([signal,AbortSignal.timeout(75000)]));
          signal.throwIfAborted();
          const samples=await decodeMedia(data);
          signal.throwIfAborted();
          if (!local && media.duration && Math.abs(samples.length/SAMPLE_RATE-media.duration)>2) throw Error('音轨时长不符，请切换来源。');
          pcm=samples;
          break;
        } catch(e) {
          if (signal.aborted || i+1>=end) throw e;
        }
      }
      if (!pcm || signal.aborted) return;
      media.duration=pcm.length/SAMPLE_RATE; time();
      if (local) {source.selectedIndex=-1; source.hidden=true;}
      audio.src=previewURL=URL.createObjectURL(wav(pcm));
      audio.hidden=false; audio.load();
      showReady();
      if (!local && media.sources[Number(source.value)]?.origin==='页面候选') say('请试听核对。音频将发给硅基流动，可能计费。',true);
    } catch(e) {
      if (signal.aborted) return;
      config.hidden=false; setAction(isYT?'选择文件':'重新读取');
      say(e instanceof TypeError?'读取失败，请检查网站权限或选本地文件。':(e as Error).message,true);
    } finally { if (!signal.aborted) busy(false); }
  }
  async function poll() {
    if (signal.aborted) return;
    try {
      const state=await task(storageKey,'check');
      const entry=(await browser.storage.session.get(storageKey))[storageKey] as Progress;
      if (signal.aborted) return;
      if (entry) progress=entry;
      if (progress?.state==='running' && state.running) {
        busy(true); audio.hidden=config.hidden=options.hidden=true;
        badge.textContent='转写中 · '+(progress.done+1)+' / '+progress.total;
        setAction('停止'); say('已交给后台，可关闭弹窗。');
        timer=window.setTimeout(poll,1000);
        return;
      }
      busy(false);
      if (progress?.state==='done') {
        media.duration=progress.duration; time();
        setTranscript(v,media,progress.text);
        badge.textContent='AI 转写完成'; setAction(''); say('');
        audio.hidden=config.hidden=get('inputs').hidden=true;
        options.hidden=false;
        await onReady();
      } else {
        options.hidden=false;
        badge.textContent='转写暂停';
        say(progress?.message || '后台已中断，可重新读取后继续。',true);
        if (progress) progress.state='paused';
        setAction(pcm?'继续转写':isYT?'选择文件':'读取音频');
        config.hidden=false;
      }
    } catch(e) {
      if (!signal.aborted) {say('请重新打开剪藏查看进度。',true); setAction('');}
    }
  }
  async function start(samples:Int16Array) {
    if (!hasKey && !keyInput.value.trim()) {
      config.hidden=false; keyInput.focus(); say('请填入有效的硅基流动 API Key。',true);return;
    }
    busy(true); setAction('准备中…',true); audio.pause();
    say('正在移交后台，请暂时保持弹窗打开。');
    const token=crypto.randomUUID();
    try {
      if (keyInput.value.trim()) await saveKey();
      signal.throwIfAborted();
      const hash=await digest(samples as BufferSource);
      await task(storageKey,'prepare',{token,hash,samples:samples.length,duration:media.duration});
      const bytes=new Uint8Array(samples.buffer);
      for(let offset=0;offset<bytes.length;offset+=524288) {
        signal.throwIfAborted();
        const data=await base64(bytes.subarray(offset,offset+524288));
        await task(storageKey,'part',{token,offset,data});
      }
      await poll();
    } catch(e) {
      if (signal.aborted) return;
      busy(false); showReady(); config.hidden=false; say((e as Error).message,true);
    }
  }
  setSources();
  get('file-button').onclick=()=>file.click();
  file.onchange=()=>{const selected=file.files?.[0];file.value='';if(selected) void load(selected);};
  source.onchange=()=>void load(undefined,Number(source.value));
  action.onclick=async ()=>{
    if (progress?.state==='running') {
      await task(storageKey,'stop').catch(()=>say('未能停止，请重新打开剪藏查看进度。',true));
      return;
    }
    if (loading) return;
    if (pcm) return start(pcm);
    if (isYT) return file.click();
    return load();
  };
  const error=v['{{bilibili_error}}'];
  badge.textContent=error && !error.includes('未检测到') ? '字幕读取失败' : '未读取到字幕';
  setAction(isYT?'选择文件':'读取音频');
  say(isYT?'可用本地音视频补充转写。':'提取音频后可试听或 AI 转写。');
  if (progress?.state==='done') {
    media.duration=progress.duration; time();
    setTranscript(v,media,progress.text);
    badge.textContent='已恢复 AI 转写'; setAction('');say('');get('inputs').hidden=true;
  } else if (progress) {
    busy(true);setAction('正在恢复…',true);
    timer=window.setTimeout(poll,200);
  }
}
