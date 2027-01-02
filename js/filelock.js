/* 작업 파일 잠금 (PC 전용, 암호 없음)
 * 프로그램이 쓰는 작업 파일(.json: 자동 저장·저장·모든 학년·취소 전/새 고사 전 백업)을 AES-256-GCM 으로 암호화한다.
 * 열쇠는 처음 저장할 때 무작위로 만들어 이 PC·이 프로그램의 브라우저 저장소(IndexedDB)에만 둔다.
 * 꺼낼 수 없는 열쇠(non-extractable)라 파일이 USB·메신저·다운로드 폴더로 새어 나가도 내용을 볼 수 없다.
 * - 같은 PC라도 실행파일(exe)·웹판·로컬 서버는 저장소가 따로라 서로의 파일을 열 수 없다.
 * - [학생 자료 모두 지우기]를 하면 열쇠도 버려, 그 전에 저장한 파일은 어디에 남아 있든 열리지 않는다.
 * - 예전(잠금 전) 파일은 그대로 열린다.
 */
(function (root) {
  'use strict';
  const MARK = 'exam-scheduler-lock';
  const NOTE = '잠긴 작업 파일입니다. 만든 PC의 고사시간표 시스템에서만 열 수 있습니다.';
  const enc = new TextEncoder(), dec = new TextDecoder();
  let store = null;   // { get() → {key, kid}|undefined, set(v), del() }  (브라우저에서는 util.js 가 IndexedDB 로 채운다)
  let cached = null;

  const subtle = () => (root.crypto && root.crypto.subtle) || null;
  const b64 = (buf) => {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const canGz = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  const pipe = async (bytes, ts) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ts)).arrayBuffer());

  function lockedError(msg, code) { const e = new Error(msg); e.locked = code; return e; }

  /** 잠긴 작업 파일인가 */
  function isLocked(text) {
    return typeof text === 'string' && text.slice(0, 80).replace(/\s/g, '').startsWith(`{"lock":"${MARK}"`);
  }

  async function getKey(create) {
    if (cached) return cached;
    if (!store || !subtle()) return null;
    let v = null;
    try { v = await store.get(); } catch (e) { v = null; }
    if (v && v.key && v.kid) return (cached = v);
    if (!create) return null;
    const key = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    v = { key, kid: b64(root.crypto.getRandomValues(new Uint8Array(12))) };
    try {
      await store.set(v);
      const back = await store.get();           // 기억됐는지 확인 — 못 기억하면 다음에 못 여니 잠그지 않는다
      if (!back || back.kid !== v.kid) return null;
    } catch (e) { return null; }
    return (cached = v);
  }

  /** 잠그기: 잠긴 JSON 글자를 돌려준다. 열쇠를 둘 곳이 없는 환경(사생활 보호 창 등)이면 그대로 돌려준다. */
  async function seal(text) {
    text = String(text);
    if (isLocked(text)) return text;
    const k = await getKey(true);
    if (!k) return text;
    let bytes = enc.encode(text), gz = false;
    if (canGz()) { bytes = await pipe(bytes, new CompressionStream('gzip')); gz = true; }
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(MARK + k.kid) }, k.key, bytes);
    return JSON.stringify({ lock: MARK, v: 1, note: NOTE, alg: 'AES-256-GCM', kid: k.kid, gz, iv: b64(iv), data: b64(ct) });
  }

  /** 열기: 잠긴 파일이면 풀어서, 아니면(예전 파일) 그대로 돌려준다. 못 열면 e.locked 가 붙은 오류 */
  async function open(text) {
    if (!isLocked(text)) return text;
    let o;
    try { o = JSON.parse(text); } catch (e) { throw lockedError('잠긴 작업 파일이 손상되어 열 수 없습니다.', 'broken'); }
    const k = await getKey(false);
    if (!k || k.kid !== o.kid) {
      throw lockedError('이 작업 파일은 다른 곳에서 잠근 파일이라 여기서는 열 수 없습니다.\n\n'
        + '· 파일을 만든 PC의 같은 프로그램(실행파일 또는 웹판)에서 여세요. 실행파일과 웹판은 서로의 파일을 열지 못합니다.\n'
        + '· [학생 자료 모두 지우기]를 한 뒤에는 그 전에 저장한 파일도 열리지 않습니다.', 'other');
    }
    let bytes;
    try {
      bytes = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(o.iv), additionalData: enc.encode(MARK + k.kid) }, k.key, unb64(o.data)));
    } catch (e) { throw lockedError('잠긴 작업 파일이 손상되었거나 고쳐져서 열 수 없습니다.', 'broken'); }
    if (o.gz) bytes = await pipe(bytes, new DecompressionStream('gzip'));
    return dec.decode(bytes);
  }

  /** 열쇠 버리기 (학생 자료 모두 지우기): 그 전에 잠근 파일은 더 이상 열리지 않는다 */
  async function reset() { cached = null; if (store) { try { await store.del(); } catch (e) { /* 무시 */ } } }

  /** 잠글 수 있는 환경인가 (열쇠가 있거나 만들 수 있음) */
  async function ready() { return !!(await getKey(true)); }

  const api = { seal, open, isLocked, reset, ready, setStore(s) { store = s; cached = null; }, MARK };
  root.FileLock = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
