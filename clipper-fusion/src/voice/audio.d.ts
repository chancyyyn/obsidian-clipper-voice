export const SAMPLE_RATE:number, CHUNK:number, LIMIT:number;
export function isMediaURL(url:string): boolean;
export function downloadMedia(note:{tabId:number;sourceOrigin:string},url:string,signal:AbortSignal):Promise<ArrayBuffer>;
export function decodeMedia(data:ArrayBuffer):Promise<Int16Array>;
export function wav(pcm:Int16Array):Blob;
export function transcribe(pcm:Int16Array,key:string,signal:AbortSignal):Promise<string>;
