import browser from "webextension-polyfill";
const SAMPLE_RATE = 16000;
const CHUNK = SAMPLE_RATE * 600;
const LIMIT = 256 * 1024 * 1024;
const ENDPOINT = "https://api.siliconflow.cn/v1/audio/transcriptions";
// The clipper has broad website access. Restrict media downloads separately.
const allowedHosts = ["bilivideo.com","bilivideo.cn","bilibili.com","hdslb.com",
  "douyinvod.com","douyinvod.cn","douyin.com","bytecdn.cn","byteimg.com",
  "zjcdn.com","ixigua.com","xhscdn.com","xiaohongshu.com"];
function isMediaURL(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port &&
      allowedHosts.some(host => u.hostname === host || u.hostname.endsWith("." + host));
  } catch { return false; }
}

// Some CDNs require the original page as the request source. Retry from the
// isolated content world on that tab. Never pass the API key to the page.
async function readOnTab(note, url, signal) {
  const target = {tabId:note.tabId};
  const id = "audio_" + crypto.randomUUID();
  async function onTab(func,...args) {
    const [frame] = await browser.scripting.executeScript({target,func,args:[note.sourceOrigin,id,...args]});
    return frame?.result;
  }
  try {
    const ready = await onTab(async (origin,name,mediaURL,max) => {
      if (location.origin !== origin) return false;
      const res = await fetch(mediaURL,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(45000)});
      if (!res.ok || !res.body || Number(res.headers.get("Content-Length")) > max) return false;
      const reader = res.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max) { await reader.cancel(); return false; }
        chunks.push(value);
      }
      globalThis[name] = new Blob(chunks);
      setTimeout(() => { delete globalThis[name]; },90000);
      return size;
    },url,LIMIT);
    if (!ready || signal.aborted) throw Error("没有读到完整视频。");
    // Safari extension messages are JSON. Transfer bounded slices, never a full video string.
    const bytes = new Uint8Array(ready);
    for (let offset=0; offset<ready; offset+=524288) {
      signal.throwIfAborted();
      const data = await onTab(async (origin,name,start) => {
        if (location.origin !== origin || !globalThis[name]) return null;
        const part = globalThis[name].slice(start,start+524288);
        const reader = new FileReader();
        const loaded = new Promise(resolve => { reader.onloadend = () => resolve(reader.result); });
        reader.readAsDataURL(part);
        return (await loaded)?.split(",")[1];
      },offset);
      if (!data) throw Error("原页面已关闭或改变。");
      const s = atob(data);
      for (let i=0; i<s.length; i++) bytes[offset+i] = s.charCodeAt(i);
    }
    return bytes.buffer;
  } finally {
    await onTab((origin,name) => { if (location.origin === origin) delete globalThis[name]; }).catch(() => {});
  }
}

async function downloadMedia(note,url,signal) {
  if (!isMediaURL(url)) throw Error("不支持该视频域名。");
  let response;
  try {
    response = await fetch(url, {signal, credentials:"omit", referrerPolicy:"no-referrer"});
    if (response.status === 403) throw Error("视频地址拒绝访问（403）。");
  } catch (error) {
    if (signal.aborted || !note.tabId) throw error;
    return readOnTab(note,url,signal).catch(() => { throw error; });
  }
  if (!response.ok || !isMediaURL(response.url)) throw Error("视频请求失败（" + response.status + "）。");
  if (/text\/|json/i.test(response.headers.get("Content-Type"))) throw Error("网站没有返回视频文件。");
  if (Number(response.headers.get("Content-Length")) > LIMIT) throw Error("视频超过 256 MB，请选择较小的音频文件。");
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMIT) {
      await reader.cancel();
      throw Error("视频超过 256 MB，请选择较小的音频文件。");
    }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}

async function decodeMedia(data) {
  // WebKit decodes the audio track and resamples it to the context's rate.
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  let buffer;
  try {
    buffer = await ctx.decodeAudioData(data);
  } catch {
    throw Error("无法解码音轨，可能拿到的是视频分片或无声视频。");
  }
  if (!buffer.length || !buffer.numberOfChannels) throw Error("没有找到音轨。");
  const pcm = new Int16Array(buffer.length);
  const channels = Array.from({length:buffer.numberOfChannels}, (_,i) => buffer.getChannelData(i));
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    let sum = 0;
    for (const c of channels) sum += c[i];
    const sample = Math.min(1,Math.max(-1,sum / channels.length));
    pcm[i] = Math.round(sample * 32767);
    peak = Math.max(peak,Math.abs(pcm[i]));
  }
  if (peak < 3) throw Error("这条音轨是静音，请切换视频来源。");
  return pcm;
}

function wav(pcm) {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  function label(offset,s) {
    for (let i = 0; i < s.length; i++) view.setUint8(offset+i,s.charCodeAt(i));
  }
  label(0,"RIFF");
  view.setUint32(4,36 + pcm.byteLength,true);
  label(8,"WAVEfmt ");
  view.setUint32(16,16,true);
  view.setUint16(20,1,true);
  view.setUint16(22,1,true);
  view.setUint32(24,SAMPLE_RATE,true);
  view.setUint32(28,SAMPLE_RATE * 2,true);
  view.setUint16(32,2,true);
  view.setUint16(34,16,true);
  label(36,"data");
  view.setUint32(40,pcm.byteLength,true);
  return new Blob([header,pcm],{type:"audio/wav"});
}

async function transcribe(pcm,key,signal) {
  const form = new FormData();
  form.append("file",wav(pcm),"audio.wav");
  form.append("model","FunAudioLLM/SenseVoiceSmall");
  const res = await fetch(ENDPOINT, {
    method:"POST",headers:{Authorization:"Bearer " + key},body:form,
    signal,redirect:"error",credentials:"omit",referrerPolicy:"no-referrer"
  });
  const errors = {
    400:"硅基流动未接受音频或模型参数。",401:"API Key 无效，请检查后重试。",
    403:"硅基流动拒绝了请求，请检查账户权限或余额。",429:"请求太频繁，请稍后再试。"
  };
  if (!res.ok) throw Error(errors[res.status] || "硅基流动请求失败（" + res.status + "）。");
  const data = await res.json();
  if (typeof data.text !== "string" || !data.text.trim()) throw Error("没有识别出语音。请试听音频，确认有人声。");
  return data.text.trim();
}

export {SAMPLE_RATE, CHUNK, LIMIT, isMediaURL, downloadMedia, decodeMedia, wav, transcribe};
