/* 공통 유틸: 이스케이프, 모달, 토스트, 날짜, 파일 저장 */
(function () {
  'use strict';
  const U = {};

  U.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.$ = (sel, el = document) => el.querySelector(sel);
  U.$$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const parseDate = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  /** 2026-06-25 → 2026. 6. 25.(목) */
  U.fmtDate = (s) => { const d = parseDate(s); return d ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${WD[d.getDay()]})` : ''; };
  /** 2026-06-25 → 6.25.(목) */
  U.fmtDateShort = (s) => { const d = parseDate(s); return d ? `${d.getMonth() + 1}.${d.getDate()}.(${WD[d.getDay()]})` : ''; };
  U.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- 토스트
  U.toast = (msg, type = 'info') => {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.classList.add('out'), 2600);
    setTimeout(() => el.remove(), 3000);
  };

  // ---------------------------------------------------------------- 모달
  /**
   * U.modal({ title, body(html), wide, buttons:[{label, value, cls}], onMount(el, close) }) → Promise(value)
   */
  U.modal = (opt) => new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    const buttons = opt.buttons || [{ label: '확인', value: true, cls: 'primary' }];
    wrap.innerHTML = `
      <div class="modal ${opt.wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${U.esc(opt.title || '')}</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
        <div class="modal-body">${opt.body || ''}</div>
        <div class="modal-foot">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${U.esc(b.label)}</button>`).join('')}</div>
      </div>`;
    const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(undefined); };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close(undefined);
      const b = e.target.closest('.modal-foot [data-i]');
      if (b) close(buttons[+b.dataset.i].value);
    });
    document.addEventListener('keydown', onKey);
    root.appendChild(wrap);
    if (opt.onMount) opt.onMount(wrap.querySelector('.modal'), close);
    const primary = wrap.querySelector('.modal-foot .primary');
    (primary || wrap.querySelector('.modal-foot button'))?.focus();
  });

  U.confirm = (msg, title = '확인', okLabel = '예') => U.modal({
    title, body: `<p class="pre">${U.esc(msg)}</p>`,
    buttons: [{ label: '아니요', value: false }, { label: okLabel, value: true, cls: 'primary' }],
  }).then((v) => v === true);

  U.alert = (msg, title = '알림') => U.modal({ title, body: `<p class="pre">${U.esc(msg)}</p>` });

  U.alertList = (title, lead, items) => U.modal({
    title,
    body: `<p>${U.esc(lead)}</p><ul class="msg-list">${items.slice(0, 40).map((x) => `<li>${U.esc(x)}</li>`).join('')}${items.length > 40 ? `<li>… 외 ${items.length - 40}건</li>` : ''}</ul>`,
  });

  // ---------------------------------------------------------------- 파일
  // 작업 파일(.json)은 내려받기 전에 이 PC 전용 열쇠로 잠근다 (filelock.js)
  const lockJSON = async (name, data) => {
    if (!/\.json$/i.test(name) || !window.FileLock) return data;
    const text = data instanceof Blob ? await data.text() : String(data);
    return new Blob([await window.FileLock.seal(text)], { type: 'application/json' });
  };
  U.download = (name, data, type = 'application/json') => {
    if (/\.json$/i.test(name) && window.FileLock) return lockJSON(name, data).then((b) => rawDownload(name, b, type));
    return rawDownload(name, data, type);
  };
  const rawDownload = (name, data, type) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---------------------------------------------------------------- 저장 폴더 (작업 파일을 넣을 곳)
  // 크롬·엣지에서는 폴더를 한 번 골라 두면 그 안의 [폴더 이름] 폴더에 작업 파일(JSON)을 바로 저장한다.
  // 고른 폴더(권한 핸들)는 이 컴퓨터의 브라우저 저장소(IndexedDB)에만 기억한다. 지원하지 않으면 다운로드 폴더로 내려받는다.
  const KV_DB = 'exam-web-settings';
  const kv = (mode, fn) => new Promise((ok, fail) => {
    if (!window.indexedDB) return fail(new Error('no indexedDB'));
    const r = indexedDB.open(KV_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => fail(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('kv', mode), q = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { r.result.close(); ok(q && q.result); };
      tx.onerror = () => { r.result.close(); fail(tx.error); };
    };
  });
  // 파일 잠금 열쇠도 같은 저장소(이 PC·이 프로그램)에 둔다
  if (window.FileLock) window.FileLock.setStore({
    get: () => kv('readonly', (s) => s.get('fileKey')),
    set: (v) => kv('readwrite', (s) => s.put(v, 'fileKey')),
    del: () => kv('readwrite', (s) => s.delete('fileKey')),
  });
  let saveDir = null;
  // 프로그램 폴더 저장: 실행 파일(exe)이나 로컬 서버(serve.py)로 열면, 프로그램이 있는 폴더 안에 바로 저장한다.
  // exe 는 주소에 ?svc=포트&tok=열쇠 를 붙여 열고, 로컬 서버는 같은 주소의 /api 를 쓴다. 웹판(인터넷 주소)은 해당 없음.
  const svc = (() => {
    try {
      const q = new URLSearchParams(location.search);
      if (location.protocol === 'file:' && q.get('svc')) return { base: `http://127.0.0.1:${q.get('svc')}`, token: q.get('tok') || '' };
      if (/^https?:$/.test(location.protocol) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return { base: '', token: 'local' };
    } catch (e) { /* 무시 */ }
    return null;
  })();
  let server = null; // { base, token, dir: 프로그램 폴더 전체 경로 }
  const serverLoaded = svc
    ? fetch(`${svc.base}/api/ping`, { headers: { 'X-Exam-Token': svc.token } }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.ok && j.writable !== false) server = { ...svc, dir: j.dir }; }).catch(() => {})
    : Promise.resolve();
  const api = (path, body) => fetch(`${server.base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Exam-Token': server.token }, body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  const saveDirLoaded = Promise.all([kv('readonly', (s) => s.get('saveDir')).then((x) => { saveDir = x || null; }).catch(() => {}), serverLoaded]);
  const safeFolder = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim();
  // [폴더 이름]: 고른 폴더가 바로 그 폴더(예: 고사프로그램데이터)면 한 번 더 만들지 않음
  const mainFolder = () => { const f = safeFolder(window.Store && Store.saveFolder ? Store.saveFolder() : ''); return saveDir && f && saveDir.name === f ? '' : f; };
  const relPath = (sub2, name) => [safeFolder(window.Store && Store.saveFolder ? Store.saveFolder() : '') || '고사프로그램데이터', safeFolder(sub2), name].filter(Boolean).join('/');
  U.saveDir = {
    supported: typeof window.showDirectoryPicker === 'function',
    loaded: saveDirLoaded,
    /** 프로그램 폴더에 저장하는 중인가 (직접 고른 폴더가 없을 때) */
    isProgram: () => !saveDir && !!server,
    /** 프로그램 폴더 전체 경로 ('' = 해당 없음) */
    programDir: () => (server ? server.dir : ''),
    /** 고른 폴더 이름 ('' = 안 고름) */
    name: () => (saveDir ? saveDir.name : server ? server.dir : ''),
    /** 저장할 곳이 있는가 (고른 폴더 또는 프로그램 폴더) */
    has: () => !!saveDir || !!server,
    /** 저장 위치 안내 글자: 'E:\\프로그램\\고사프로그램데이터' (+ '\\1학년 자동저장') */
    where: (sub2) => {
      if (saveDir) return [saveDir.name, mainFolder(), safeFolder(sub2)].filter(Boolean).join('\\');
      if (server) return [server.dir, ...relPath(sub2, '').split('/')].filter(Boolean).join('\\');
      return '';
    },
    /** 폴더 자동 저장 상태 (main.js 가 채움): perm 'granted'|'prompt'|'denied'|'none', last 마지막 저장 시각 */
    status: { perm: 'none', last: 0 },
    async permission() { await saveDirLoaded; if (!saveDir) return server ? 'granted' : 'none'; try { return await saveDir.queryPermission({ mode: 'readwrite' }); } catch (e) { return 'denied'; } },
    /** 사용자가 누른 순간에만 부를 수 있음 (브라우저 권한 창) */
    async request() { await saveDirLoaded; if (!saveDir) return server ? 'granted' : 'none'; try { return await saveDir.requestPermission({ mode: 'readwrite' }); } catch (e) { return 'denied'; } },
    /** 자동 저장용: 권한이 이미 있을 때만 조용히 쓴다. 성공하면 저장 위치 글자 */
    writeAuto: (name, data, sub2, replace) => writeToSaveDir(name, data instanceof Blob ? data : new Blob([data], { type: 'application/json' }), sub2, false, replace),
    /** 학년 폴더 안의 파일 이름들 (최근 것부터). 권한이 없거나 폴더가 없으면 null */
    async list(sub2) {
      await saveDirLoaded;
      if (!saveDir && server) { try { const r = await api('/api/list', { path: relPath(sub2, '') }); return (r.names || []).sort().reverse(); } catch (e) { return null; } }
      const d = await subDir(sub2, false); if (!d) return null;
      const names = [];
      try { for await (const [n, hd] of d.entries()) if (hd.kind === 'file' && /\.json$/i.test(n)) names.push(n); } catch (e) { return null; }
      return names.sort().reverse();
    },
    /** 학년 폴더에서 pattern 에 맞는 파일을 최근 keep 개만 남기고 지운다 (자동 저장 파일만) */
    async prune(sub2, pattern, keep) {
      const all = await U.saveDir.list(sub2); if (!all) return 0;
      const old = all.filter((n) => pattern.test(n)).slice(keep);
      if (!saveDir && server) { for (const n of old) { try { await api('/api/remove', { path: relPath(sub2, n) }); } catch (e) { /* 무시 */ } } return old.length; }
      const d = await subDir(sub2, false); if (!d) return 0;
      for (const n of old) { try { await d.removeEntry(n); } catch (e) { /* 무시 */ } }
      return old.length;
    },
    async pick() {
      const hd = await window.showDirectoryPicker({ id: 'exam-save', mode: 'readwrite' });
      saveDir = hd;
      try { await kv('readwrite', (s) => s.put(hd, 'saveDir')); } catch (e) { /* 기억 못 해도 이번 실행에서는 씀 */ }
      return hd.name;
    },
    /** 고른 폴더를 해제 → 프로그램 폴더(있으면) 또는 다운로드 폴더 */
    async clear() { saveDir = null; try { await kv('readwrite', (s) => s.delete('saveDir')); } catch (e) { /* 무시 */ } },
  };
  /** [고른 폴더]\[폴더 이름]\[sub2] 폴더 핸들 (권한이 이미 있을 때만). create 면 없으면 만든다 */
  async function subDir(sub2, create) {
    await saveDirLoaded;
    if (!saveDir) return null;
    try {
      if ((await saveDir.queryPermission({ mode: 'readwrite' })) !== 'granted') return null;
      let d = saveDir;
      for (const part of [mainFolder(), safeFolder(sub2)]) if (part) d = await d.getDirectoryHandle(part, { create });
      return d;
    } catch (e) { return null; }
  }
  /** 저장 폴더에 파일을 쓴다. replace: 새로 쓴 뒤 지울 예전 파일 이름. 성공하면 저장 위치 글자, 아니면 '' */
  async function writeToSaveDir(name, blob, sub2, ask = true, replace = '') {
    await saveDirLoaded;
    if (!saveDir && !server) return '';
    blob = await lockJSON(name, blob);
    if (!saveDir && server) {
      try {
        await api('/api/file', { path: relPath(sub2, name), data: await blob.text() });
        if (replace && replace !== name) { try { await api('/api/remove', { path: relPath(sub2, replace) }); } catch (e) { /* 이미 없음 */ } }
        U.saveDir.status.perm = 'granted'; U.saveDir.status.last = Date.now();
        return U.saveDir.where(sub2);
      } catch (e) { return ''; }
    }
    if (!saveDir) return '';
    try {
      let perm = await saveDir.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && ask) perm = await saveDir.requestPermission({ mode: 'readwrite' });
      U.saveDir.status.perm = perm;
      if (perm !== 'granted') return '';
      let d = saveDir;
      for (const part of [mainFolder(), safeFolder(sub2)]) if (part) d = await d.getDirectoryHandle(part, { create: true });
      const fh = await d.getFileHandle(name, { create: true });
      const w = await fh.createWritable(); await w.write(blob); await w.close();
      if (replace && replace !== name) { try { await d.removeEntry(replace); } catch (e) { /* 이미 없음 */ } }
      U.saveDir.status.last = Date.now();
      return U.saveDir.where(sub2);
    } catch (e) { return ''; }
  }
  /** 작업 파일(JSON) 저장: 저장 폴더(고른 폴더 또는 프로그램 폴더)에, 없으면 다운로드 폴더로 */
  U.saveWork = async (name, data, sub2) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/json' });
    const where = await writeToSaveDir(name, blob, sub2);
    if (where) { U.toast(`저장 폴더(${where})에 저장했습니다: ${name}`, 'ok'); return where; }
    U.download(name, blob);
    return '';
  };

  U.readFile = (file, as = 'arrayBuffer') => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    if (as === 'text') r.readAsText(file, 'utf-8'); else r.readAsArrayBuffer(file);
  });

  window.U = U;
})();
