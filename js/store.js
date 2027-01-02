/* 상태 관리: 학년별 작업 공간, 단계별 확정/취소(연쇄), localStorage 저장, 파생 데이터 캐시 */
(function () {
  'use strict';
  const C = window.Core;
  const LEGACY_KEY = 'exam-web/v1';
  const INDEX_KEY = 'exam-web/projects';
  const pKey = (id) => `exam-web/p/${id}`;
  const DEFAULT_SLIP_NOTE = [
    '시험 시작 10분 전까지 고사실에 들어가 지정된 좌석에 앉습니다.',
    '휴대전화 등 전자기기는 시험 시작 전에 모두 제출합니다.',
    '고사실 옆 숫자는 좌석번호입니다. 자습 교시에는 자기 교실에서 자습합니다.',
  ].join('\n');

  const blank = () => ({
    v: 1,
    title: '',
    fileName: '',
    rows: [],
    confirmed: { roster: false, basic: false, list: false, subjects: false, timetable: false, placement: false, seats: false },
    subjects: [],
    subjectClasses: [],
    rooms: [],
    dates: ['', '', '', '', ''],
    times: {},
    evalSubjects: [],
    evalSaved: null,      // 평가과목 '체크 저장'으로 남겨 둔 과목 이름 목록 ('기존 체크'로 되살림)
    combos: [],
    combosOverflow: false,
    timetable: {},
    placement: {},
    moves: {},            // 학생 강제 이동: { 회차: { 학생key: 고사실 index } }
    // 별도실 시험자: 별도 1실(개별반 학생), 별도 2실(추가 시간 학생). students: { 학생key: { room: 1|2, reason } }
    // 별도실 학생: { room, reason, extra(기본 추가 시간·분), mode: 'all'(시험 전체) | 'pick'(고른 교시만), slots: {교시 key: 추가 분} }
    special: { rooms: [{ name: '별도1실' }, { name: '별도2실' }], students: {} },
    seating: [],
    seatCols: 5,
    // 출력물 설정: 좌석표(줄 수 0=자동, 채우는 순서 col=세로 먼저|row=가로 먼저, 명렬표), 학생별 시간표(유의사항·좌석번호),
    // 봉투 라벨 모양(table|big), 전체 시간표 용지(A4|B4), 분반 이름 표기(num 1반|neis 편성현황 그대로|ganada 가나다|abc ABC|none 안 씀)
    out: { seatRows: 0, seatOrder: 'col', seatList: true, slipNoteOn: true, slipNote: DEFAULT_SLIP_NOTE, slipSeat: true, labelStyle: 'big', paper: 'A4', secLabel: 'num' },
    plLocks: [],          // 학생 배치에서 잠근 교시 (자동 배치가 바꾸지 않음)
    cellLocks: [],        // 학생 배치에서 잠근 칸 '회차key|고사실번호' (자동 배치·인원 맞추기·비우기·편집이 바꾸지 않음)
    cellLockLists: {},    // 잠근 칸의 학생 명단 { '회차key|고사실번호': [학생key] } — 잠글 때 그대로 지킨다
    subjectCodes: {},
    industryContact: {},  // 위탁학생 담임 연락 확인: { 학생key: { at: 시각 } } (시험마다 새로)
    leftStudents: [],     // 편성현황의 미재학(전출·자퇴) 학생 [{ ban, num }] — 자기 반 교실 좌석표에 '전출'로 비워 둠
    notices: [],
    // 자동 배치: 'class' 학반 교실 우선(권장) | 'original' 원본 엑셀과 동일
    // 대기 배정: 'class' 반별 우선(권장)      | 'original' 원본 엑셀과 동일
    options: { autoMode: 'rule', waitMode: 'class', ruleV: 1 },
    examDays: 5,          // 시험 기간 3·4·5일
    periods: 3,           // 하루 시험 교시 수 3·4·5교시
    extraHolidays: [],    // 학교 재량휴업일 등 추가로 건너뛸 날짜
    roomGaps: [],         // 띄워진 공간: 고사실 번호 i = i번째와 그다음 고사실 사이 (복도·계단 등으로 떨어져 있음)
  });
  const normalize = (obj) => {
    const s = Object.assign(blank(), obj);
    // 예전 데이터: 기초정보·과목현황 확정이 따로 없던 때 → 평가과목 이후 단계까지 확정했으면 둘 다 확정으로 봄
    const oc = (obj && obj.confirmed) || {};
    s.confirmed = Object.assign(blank().confirmed, oc);
    if (oc.basic === undefined) s.confirmed.basic = !!(oc.subjects || oc.timetable || oc.placement);
    if (oc.list === undefined) s.confirmed.list = !!(oc.subjects || oc.timetable || oc.placement);
    s.out = Object.assign(blank().out, obj && obj.out);
    s.options = Object.assign(blank().options, obj && obj.options);
    s.special = Object.assign(blank().special, obj && obj.special);
    if (!Array.isArray(s.special.rooms) || s.special.rooms.length < 2) s.special.rooms = blank().special.rooms;
    // 예전 데이터: 실마다 정했던 추가 시간 → 그 실 학생마다의 추가 시간으로 옮김
    s.special.rooms.forEach((r, j) => {
      if (!('extra' in r)) return;
      for (const x of Object.values(s.special.students)) if (x.room === j + 1 && x.extra == null) x.extra = j >= 1 ? Number(r.extra) || 0 : 0;
      delete r.extra;
    });
    for (const x of Object.values(s.special.students)) { if (x.extra == null) x.extra = 0; if (!x.mode) x.mode = 'all'; if (!x.slots) x.slots = {}; }
    // 학교 규칙 자동 배치가 생기기 전 작업은 자동 배치 방식을 학교 규칙으로 (대기 배정 방식은 그대로)
    if (!(obj && obj.options && obj.options.ruleV)) { s.options.autoMode = 'rule'; s.options.ruleV = 1; }
    if (!(obj && obj.examDays)) {
      // 예전 데이터: 시간표가 쓰는 마지막 일차 또는 입력된 날짜 수로 추정
      const used = Object.keys(s.timetable).map((k) => Number(k.split('_')[0]));
      const filled = s.dates.filter(Boolean).length;
      s.examDays = Math.min(5, Math.max(3, ...used, filled >= 3 ? filled : 5));
    }
    if (s.confirmed.placement && !s.confirmed.seats && s.seating.some((r) => !(r.seat > 0))) {
      s.seating.forEach((r) => { if (!(r.seat > 0)) r.seat = r.order; });
      s.seatMethod = s.seatMethod || 'order';
    }
    if (!(obj && obj.periods)) {
      // 예전 데이터: 시간이 입력되었거나 시험이 편성된 마지막 교시
      const ps = [...Object.keys(s.timetable), ...Object.keys(s.times).filter((k) => s.times[k])].map((k) => Number(k.split('_')[1]));
      s.periods = Math.min(5, Math.max(3, ...ps));
    }
    addStudySlots(s);
    const vals = Object.entries(s.times).filter(([, v]) => v);
    if (!vals.length || vals.every(([k, v]) => k.endsWith('_1') && v === '09:00 ~ 09:50')) s.times = defaultTimes();
    return s;
  };

  /**
   * 자습 교시(그날 첫 시험 전 등 시험이 없는 교시)가 생긴 예전 작업: 그 교시만 자동 배치(각자 자기 반 교실)하고,
   * 배치가 확정된 작업이면 그 교시의 응시현황(자습)만 덧붙인다. 이미 있는 배치·좌석은 그대로 둔다
   */
  function addStudySlots(s) {
    if (!s.confirmed.timetable || !s.rows.length) return;
    const study = C.studySlots(s.timetable).filter((x) => !(s.placement[x.key] || []).some(Boolean));
    if (!study.length) return;
    const students = C.buildStudents(s.rows, s.evalSubjects);
    const sbMap = C.subjectBanMap(s.subjectClasses);
    for (const sl of study) {
      const info = C.slotInfo(sl, students, s.subjectClasses);
      s.placement[sl.key] = C.autoPlaceSlot(sl, [], { rooms: s.rooms, sbMap, info, gaps: s.roomGaps }, false, s.options.autoMode);
    }
    if (s.confirmed.placement) {
      const res = C.buildSeating(s, students, s.options.waitMode, new Set(study.map((x) => x.key)));
      if (res.errors && res.errors.length) { console.warn('자습 교시 응시현황 만들기 실패', res.errors); return; }
      C.assignSeatsInOrder(res.seating);
      const order = new Map(C.placeSlots(s.timetable).map((x, i) => [x.key, i]));
      s.seating = [...s.seating, ...res.seating].sort((a, b) => order.get(a.slot) - order.get(b.slot) || a.roomIndex - b.roomIndex || a.order - b.order);
    }
  }

  /** 기본 고사 시간: 1교시 08:50~09:40, 2교시 10:10~11:00, 3교시 11:30~12:20 (모든 일차) */
  const DEFAULT_PERIOD_TIMES = ['08:50 ~ 09:40', '10:10 ~ 11:00', '11:30 ~ 12:20'];
  function defaultTimes() {
    const t = {};
    for (let d = 1; d <= C.DAYS; d++) DEFAULT_PERIOD_TIMES.forEach((v, i) => { t[C.slotKey(d, i + 1)] = v; });
    return t;
  }

  let state = blank();
  let index = { current: '', list: [] }; // list: [{ id, name }]
  let rev = 0;
  const listeners = new Set();
  const cache = new Map();

  /**
   * 저장소: 오프라인 실행파일이 띄운 서버(/api/all 응답)가 있으면 실행파일 옆 data 폴더의 파일에,
   * 아니면(인터넷 사이트·개발 서버) 브라우저 localStorage 에 저장한다.
   * 파일 저장은 시작할 때 한 번 모두 읽어 두고(동기 요청), 바뀔 때마다 서버로 보낸다.
   */
  const fileStore = (() => {
    if (typeof location !== 'undefined' && location.protocol === 'file:') return null;   // 파일로 직접 연 경우(exe판 포함)는 서버가 없으니 묻지 않는다
    try {
      const x = new XMLHttpRequest(); x.open('GET', '/api/all', false); x.send();
      if (x.status === 200) { const r = JSON.parse(x.responseText); if (r && r.mode === 'file') return { dir: r.dir, items: r.items || {} }; }
    } catch (e) { /* 파일 저장 서버가 아님 */ }
    return null;
  })();
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const storage = fileStore ? {
    getItem: (k) => (k in fileStore.items ? fileStore.items[k] : null),
    setItem: (k, v) => { fileStore.items[k] = v; post('/api/set', { key: k, value: v }).catch(() => U.toast('data 폴더에 저장하지 못했습니다. 실행파일 창이 닫혔는지 확인하세요.', 'error')); },
    removeItem: (k) => { delete fileStore.items[k]; post('/api/del', { key: k }).catch(() => {}); },
  } : localStorage;
  const readJSON = (k) => { try { const v = storage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  let saveFailed = false;
  const writeJSON = (k, v) => {
    try { storage.setItem(k, JSON.stringify(v)); saveFailed = false; return true; }
    catch (e) {
      // 저장 공간 부족: 작업이 사라지지 않도록 바로 백업 파일을 내려받게 한다 (한 번만)
      if (!saveFailed) { saveFailed = true; U.toast('브라우저 저장 공간이 부족해 저장하지 못했습니다. 백업 파일을 내려받습니다.', 'error'); try { U.download(`고사배치_긴급백업_${Date.now()}.json`, JSON.stringify(state)); } catch (e2) { /* 무시 */ } }
      return false;
    }
  };
  // 13: 자동 백업 (IndexedDB) — 단계를 확정할 때마다 한 벌 더 보관 (작업 공간마다 최근 5개)
  const DB_NAME = 'exam-web-backup', DB_STORE = 'backups';
  const openDB = () => new Promise((ok, fail) => {
    if (!window.indexedDB) return fail(new Error('no idb'));
    const rq = indexedDB.open(DB_NAME, 1);
    rq.onupgradeneeded = () => { const db = rq.result; if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' }); };
    rq.onsuccess = () => ok(rq.result); rq.onerror = () => fail(rq.error);
  });
  const dbAll = (db) => new Promise((ok, fail) => { const rq = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll(); rq.onsuccess = () => ok(rq.result || []); rq.onerror = () => fail(rq.error); });
  let lastBackup = null;
  // 저장 기록 종류: 자동 저장(2분마다) · 수동 저장 · 단계(확정 등)
  const kindOf = (label) => (label === '자동 저장' ? 'auto' : label === '수동 저장' ? 'manual' : 'step');
  /** 기록 본문 압축(gzip, 지원하는 브라우저) → { size, fields } */
  async function packText(text) {
    if (typeof CompressionStream !== 'undefined' && typeof Response !== 'undefined') {
      try {
        const blob = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
        return { size: blob.size, fields: { gz: true, blob } };
      } catch (e) { /* 압축 실패 → 그대로 */ }
    }
    return { size: typeof Blob !== 'undefined' ? new Blob([text]).size : text.length, fields: { state: text } };
  }
  async function unpackRec(rec) {
    if (rec.gz && rec.blob) return new Response(rec.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return rec.state;
  }
  const recMeta = (r) => ({ id: r.id, project: r.project, time: r.time, kind: r.kind || 'step', size: r.size || (r.state ? r.state.length : 0) });
  /** 오래된 자동 저장 솎아 내기 + 모든 학년 합계 100MB 이하로 */
  async function pruneDB(db) {
    const all = await dbAll(db);
    const del = C.pruneHistory(all.map(recMeta));
    if (!del.length) return;
    await new Promise((ok, fail) => { const tx = db.transaction(DB_STORE, 'readwrite'); const os = tx.objectStore(DB_STORE); del.forEach((id) => os.delete(id)); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); });
  }
  async function autoBackup(label, kind) {
    if (fileStore) {
      try {
        const name = (index.list.find((p) => p.id === index.current) || {}).name || '';
        await post('/api/backup', { name, label: label || '', state: JSON.stringify(state) });
        lastBackup = Date.now(); listeners.forEach((f) => f());
      } catch (e) { /* 무시 */ }
      return;
    }
    try {
      const text = JSON.stringify(state);
      const packed = await packText(text);
      const now = Date.now();
      const rec = { id: `${index.current}:${now}`, project: index.current, name: (index.list.find((p) => p.id === index.current) || {}).name || '', time: now, label: label || '', kind: kind || kindOf(label), size: packed.size, ...packed.fields };
      const db = await openDB();
      await new Promise((ok, fail) => { const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).put(rec); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); });
      await pruneDB(db);
      lastBackup = rec.time; listeners.forEach((f) => f());
    } catch (e) { /* IndexedDB 를 못 쓰는 환경이면 조용히 건너뜀 */ }
  }
  async function loadLastBackupTime() {
    try { const db = await openDB(); const all = await dbAll(db); const mine = all.filter((b) => b.project === index.current); lastBackup = mine.length ? Math.max(...mine.map((b) => b.time)) : null; } catch (e) { lastBackup = null; }
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function load() {
    index = readJSON(INDEX_KEY) || { current: '', list: [] };
    if (!index.list.length) {
      // 이전 버전(단일 작업) 데이터 이전
      const legacy = readJSON(LEGACY_KEY);
      const id = newId();
      index = { current: id, list: [{ id, name: legacy ? gradeName(legacy.rows) || '작업 1' : '새 작업' }] };
      if (legacy) { writeJSON(pKey(id), legacy); try { storage.removeItem(LEGACY_KEY); } catch (e) { /* 무시 */ } }
      writeJSON(INDEX_KEY, index);
    }
    if (!index.list.find((p) => p.id === index.current)) index.current = index.list[0].id;
    state = normalize(readJSON(pKey(index.current)));
  }
  let saveTimer = null;
  let dirty = false, lastAutoAt = Date.now();
  const AUTO_EVERY = 2 * 60000;
  function flush() { clearTimeout(saveTimer); writeJSON(pKey(index.current), state); writeJSON(INDEX_KEY, index); }
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 150); }
  function commit() {
    rev++; cache.clear(); dirty = true;
    // 작업 공간 목록에 불러온 파일명을 함께 기록 (학년 카드에 표시)
    const p = index.list.find((x) => x.id === index.current);
    if (p) p.fileName = state.rows.length ? state.fileName || '' : '';
    save(); listeners.forEach((f) => f());
  }

  /** 편성 데이터의 학년으로 작업 이름 추천: '2학년' */
  function gradeName(rows) { const g = rows && rows[0] && C.val(rows[0].학년); return g ? `${g}학년` : ''; }
  /** 새 작업/기본 이름이면 데이터의 학년으로 이름을 바꾼다 */
  function autoName() {
    const p = index.list.find((x) => x.id === index.current);
    const g = gradeName(state.rows);
    if (!p || !g || !/^(새 작업|작업 \d+)$/.test(p.name)) return;
    let name = g, n = 2;
    while (index.list.some((x) => x !== p && x.name === name)) name = `${g} (${n++})`;
    p.name = name;
  }

  /** 고사장 띄우기 고정: 지금 띄운 곳을 교실 이름으로 저장 / 이름으로 다시 적용 */
  function saveGapFix() {
    const g = S.currentGrade(); if (!g) return;
    const names = (state.roomGaps || []).map((i) => state.rooms[i] && state.rooms[i].name).filter(Boolean);
    index.gapFix = { ...(index.gapFix || {}), [g]: names };
    writeJSON(INDEX_KEY, index);
  }
  function applyGapFix() {
    const names = S.gapFixed(); if (!names) return;
    state.roomGaps = names.map((n) => state.rooms.findIndex((r) => r.name === n)).filter((i) => i >= 0).sort((a, b) => a - b);
  }

  /** 파생 데이터 메모이제이션 (상태 변경 시 초기화) */
  function memo(name, fn) { if (!cache.has(name)) cache.set(name, fn()); return cache.get(name); }

  const S = {
    get state() { return state; },
    get rev() { return rev; },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
    /** 자동 백업: 마지막 시각, 목록, 복구 */
    lastBackup: () => lastBackup,
    autoBackup: (label) => autoBackup(label),
    /** 저장 위치 안내 (사이드바) */
    storageInfo: () => (fileStore ? { mode: 'file', dir: fileStore.dir } : { mode: 'browser' }),
    async backups() {
      if (fileStore) {
        try {
          const name = (index.list.find((p) => p.id === index.current) || {}).name || '';
          const r = await fetch('/api/backups'); const all = await r.json();
          return all.filter((b) => b.name === name).map((b) => ({ id: b.file, time: b.time, label: b.label, name }));
        } catch (e) { return []; }
      }
      try { const db = await openDB(); const all = await dbAll(db); return all.filter((b) => b.project === index.current).sort((a, b) => b.time - a.time).map((r) => ({ id: r.id, time: r.time, label: r.label, name: r.name, kind: r.kind || 'step', size: recMeta(r).size })); } catch (e) { return []; } },
    /** 저장 기록 사용량 (모든 학년) → { count, bytes, max } */
    async historyUsage() {
      try { const db = await openDB(); const all = await dbAll(db); return { count: all.length, bytes: all.reduce((t, r) => t + recMeta(r).size, 0), max: C.HISTORY_MAX_BYTES }; } catch (e) { return { count: 0, bytes: 0, max: C.HISTORY_MAX_BYTES }; }
    },
    /** 자동 저장 켜기/끄기 (모든 학년 공통) */
    autoSaveOn: () => index.autoSave !== false,
    setAutoSave(on) { index.autoSave = !!on; writeJSON(INDEX_KEY, index); listeners.forEach((f) => f()); },
    async restoreBackup(id) {
      if (fileStore) {
        const r = await post('/api/backup-read', { file: id });
        if (!r || !r.state) return false;
        state = normalize(JSON.parse(r.state)); undoStack = []; redoStack = []; commit();
        return true;
      }
      const db = await openDB(); const all = await dbAll(db); const b = all.find((x) => x.id === id);
      if (!b) return false;
      const text = await unpackRec(b);
      if (!text) return false;
      // 되돌리기 전 지금 상태를 기록으로 남겨, 되돌린 것을 다시 무를 수 있게 한다
      if (state.rows.length) await autoBackup('되돌리기 전 상태', 'step');
      state = normalize(JSON.parse(text)); undoStack = []; redoStack = []; commit();
      return true;
    },
    commit,

    // ------------------------------------------------ 학년별 작업 공간
    projects: () => index.list.map((p) => ({ ...p, current: p.id === index.current })).sort((a, b) => C.cmp(a.name, b.name)),
    currentProject: () => index.list.find((p) => p.id === index.current),
    /** 학교 이름: 모든 학년 작업 공간에 공통 (출력물 머리에 인쇄) */
    school: () => index.school || '',
    setSchool(v) { index.school = String(v || '').trim(); writeJSON(INDEX_KEY, index); commit(); },
    /** 작업 파일을 넣을 폴더 이름 (첫 화면에서 정함, 모든 학년 공통) */
    saveFolder: () => (index.saveFolder === undefined ? '고사프로그램데이터' : index.saveFolder),
    setSaveFolder(v) { index.saveFolder = String(v || '').replace(/[\\/:*?"<>|]/g, '').trim(); writeJSON(INDEX_KEY, index); commit(); },
    /** 그 반 그 번호가 전출·자퇴(미재학)인가 */
    isLeft: (ban, num) => (state.leftStudents || []).some((x) => x.ban === ban && x.num === Number(num)),
    /** 작업 공간에 지정된 별도 고사실 학생 수 */
    projectSpecialCount(id) { const x = id === index.current ? state : readJSON(pKey(id)); return Object.keys((x && x.special && x.special.students) || {}).length; },
    /** 현재 작업의 학년(1~3): 편성 데이터 → 작업 이름 순으로 판단, 모르면 0 */
    currentGrade() {
      const g = C.val(state.rows[0] && state.rows[0].학년) || C.val(S.currentProject()?.name);
      return g >= 1 && g <= 3 ? g : 0;
    },
    /** 작업 공간 목록의 학년별 대표 작업 */
    /** 작업 공간에 불러온 파일명 (예전에 만든 작업은 저장된 데이터에서 한 번 읽어 목록에 기록) */
    projectFile(p) {
      if (!p) return '';
      if (p.fileName === undefined) {
        const saved = p.id === index.current ? state : readJSON(pKey(p.id));
        p.fileName = saved && saved.rows && saved.rows.length ? saved.fileName || '' : '';
        writeJSON(INDEX_KEY, index);
      }
      return p.fileName;
    },
    /** 다른 작업 공간에 학생 자료가 있는가 / 학생편성현황이 확정되었는가 (저장된 것을 읽어 봄) */
    projectHasRows(id) { const x = id === index.current ? state : readJSON(pKey(id)); return !!(x && x.rows && x.rows.length); },
    projectConfirmedRoster(id) { const x = id === index.current ? state : readJSON(pKey(id)); return !!(x && x.confirmed && x.confirmed.roster); },
    /** 모든 작업 공간의 저장 자료 (학생 자료가 있는 것만, 지금 작업이 맨 앞) — 한글 평가 일정표처럼 여러 학년을 한데 모을 때 */
    allProjectStates() {
      const out = [{ id: index.current, name: (S.currentProject() || {}).name || '', current: true, state }];
      for (const p of index.list) { if (p.id === index.current) continue; const x = readJSON(pKey(p.id)); if (x && x.rows && x.rows.length) out.push({ id: p.id, name: p.name, current: false, state: x }); }
      return out.filter((x) => x.state && x.state.rows && x.state.rows.length);
    },
    projectOfGrade(g) {
      return index.list.find((p) => p.name === `${g}학년`) || index.list.find((p) => C.val(p.name) === g && /학년/.test(p.name));
    },
    /** 학년 작업 공간을 연다. 없으면 'N학년' 이름으로 만든다(비어 있는 '새 작업'이 열려 있으면 그것을 사용) */
    openGrade(g) {
      const p = S.projectOfGrade(g);
      if (p) return S.switchProject(p.id);
      const cur = S.currentProject();
      if (!state.rows.length && cur && /^(새 작업|작업 \d+)$/.test(cur.name)) return S.renameProject(cur.id, `${g}학년`);
      S.newProject(`${g}학년`);
    },
    switchProject(id) {
      if (id === index.current || !index.list.find((p) => p.id === id)) return;
      flush();
      index.current = id;
      state = normalize(readJSON(pKey(id)));
      undoStack = []; redoStack = [];
      writeJSON(INDEX_KEY, index);
      commit();
    },
    newProject(name) {
      flush();
      const id = newId();
      index.list.push({ id, name: name || '새 작업' });
      index.current = id;
      state = blank();
      commit();
      return id;
    },
    renameProject(id, name) { const p = index.list.find((x) => x.id === id); if (p && name) { p.name = name; commit(); } },
    deleteProject(id) {
      index.list = index.list.filter((p) => p.id !== id);
      try { storage.removeItem(pKey(id)); } catch (e) { /* 무시 */ }
      if (!index.list.length) { const nid = newId(); index.list.push({ id: nid, name: '새 작업' }); }
      if (index.current === id) { index.current = index.list[0].id; state = normalize(readJSON(pKey(index.current))); }
      writeJSON(INDEX_KEY, index);
      commit();
    },
    setOption(k, v) { state.options[k] = v; commit(); },

    // ------------------------------------------------ 파생 데이터
    students: () => memo('students', () => C.buildStudents(state.rows, state.evalSubjects)),
    sets: () => memo('sets', () => C.subjectStudentSets(state.rows, state.evalSubjects)),
    sbMap: () => memo('sbMap', () => C.subjectBanMap(state.subjectClasses)),
    slots: () => memo('slots', () => C.placeSlots(state.timetable)),
    slotInfo: (slot) => memo('info:' + slot.key, () => C.slotInfo(slot, S.students(), state.subjectClasses)),
    /** 회차의 고사실별 학생 명단 (배치 확정 전 미리보기, 학생 이동 반영) */
    roster: (slot) => memo('roster:' + slot.key, () => C.slotRoster(
      { rooms: state.rooms, sbMap: S.sbMap(), students: S.students(), idx: memo('idx', () => C.studentIndex(state.rows)), waitMode: state.options.waitMode },
      slot, S.cells(slot.key), (state.moves || {})[slot.key])),
    /** 학생 이동을 적용하기 전 명단 (원래 자리 확인용) */
    rosterBase: (slot) => memo('rosterBase:' + slot.key, () => C.slotRoster(
      { rooms: state.rooms, sbMap: S.sbMap(), students: S.students(), idx: memo('idx', () => C.studentIndex(state.rows)), waitMode: state.options.waitMode },
      slot, S.cells(slot.key), {})),
    /** 학생 강제 이동 (to = 고사실 index, null 이면 원래 자리로) */
    moveStudent(slotKey, key, to) {
      if (S.isLocked(slotKey)) return U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error');
      remember('pl', '학생 이동');
      const m = (state.moves[slotKey] = state.moves[slotKey] || {});
      if (to == null) delete m[key]; else m[key] = to;
      if (!Object.keys(m).length) delete state.moves[slotKey];
      commit();
    },
    rosterStudents: () => memo('roster', () => {
      const m = new Map();
      for (const x of state.rows) {
        const k = C.studentKey(x.반, x.번호);
        if (!m.has(k)) m.set(k, { key: k, ban: x.반, num: Number(x.번호) || 0, name: x.성명, grade: x.학년, count: 0, convenience: false });
        const s = m.get(k); s.count++;
        if (/편의/.test(x.강의실)) s.convenience = true;
      }
      return [...m.values()].sort((a, b) => C.cmp(a.ban, b.ban) || a.num - b.num);
    }),
    /** 기본 고사 명칭: 이 컴퓨터의 오늘 날짜로 정한다 (고쳐 쓴 명칭이 있으면 그것을 씀) */
    defaultTitle() {
      const r = state.rows[0];
      const g = (r && C.val(r.학년)) || S.currentGrade();
      return C.examTitleFor(new Date(), g);
    },
    title() { return state.title || S.defaultTitle(); },

    // ------------------------------------------------ 1. 학생편성현황
    importRows(rows, fileName, left) {
      const keep = { dates: state.dates, times: state.times, title: state.title, seatCols: state.seatCols, rooms: state.rooms, classCap: state.classCap, examDays: state.examDays, periods: state.periods, extraHolidays: state.extraHolidays, roomGaps: state.roomGaps, special: state.special };
      state = Object.assign(blank(), keep, { rows, fileName });
      if (keep.special) state.special = keep.special;
      state.leftStudents = Array.isArray(left) ? left.map((x) => ({ ban: x.ban, num: Number(x.num) })) : [];
      autoName();
      applyGapFix();
      commit();
    },
    /**
     * 새 고사 시작: 지난 시험 자료(학생·과목·시간표·배치·명단·별도실 지정·날짜)를 지우고 빈 상태로.
     * 남기는 것: 고사실·정원·교시 시간·교시 수·시험 일수·띄워진 공간·좌석 열 수·출력 설정·별도실 이름,
     *           keepCodes 면 과목코드(중간→기말처럼 같은 과목은 코드가 같음)
     * allGrades 면 모든 학년 작업 공간에 같이 적용. 지우기 전에 자동 백업을 남긴다.
     */
    async newExam({ keepCodes = true, allGrades = false } = {}) {
      const wipe = (s) => {
        const keep = {
          rooms: s.rooms, classCap: s.classCap, times: s.times, periods: s.periods, examDays: s.examDays,
          roomGaps: s.roomGaps, seatCols: s.seatCols, out: s.out,
          special: { rooms: s.special.rooms, students: {} },
          subjectCodes: keepCodes ? s.subjectCodes : {},
        };
        const n = Object.assign(blank(), keep);
        n.rooms = (n.rooms || []).map((r) => ({ ...r, stuCount: 0 }));
        n.dates = Array.from({ length: 5 }, () => '');
        return n;
      };
      await autoBackup('새 고사 시작 전');
      const done = [];
      if (allGrades) {
        for (const p of index.list) {
          if (p.id === index.current) continue;
          const s = readJSON(pKey(p.id));
          if (!s || !s.rows || !s.rows.length) continue;
          writeJSON(pKey(p.id), wipe(normalize(s)));
          p.fileName = '';
          done.push(p.name);
        }
      }
      state = wipe(state);
      undoStack = []; redoStack = [];
      done.unshift((index.list.find((p) => p.id === index.current) || {}).name || '');
      commit();
      return done;
    },
    /** 기존 엑셀 프로그램(.xlsm) 작업 전체를 이어받는다 */
    loadProgram(program, fileName) {
      const { state: st, report } = C.stateFromProgram(program);
      if (!st) return report;
      state = normalize(Object.assign(st, { fileName }));
      autoName();
      commit();
      return report;
    },
    deleteStudent(key) {
      state.rows = state.rows.filter((x) => C.studentKey(x.반, x.번호) !== key);
      commit();
    },
    moveToConvenience(key) {
      state.rows.forEach((x) => { if (C.studentKey(x.반, x.번호) === key) x.강의실 = '편의반'; });
      commit();
    },
    restoreRoom(key) {
      state.rows.forEach((x) => { if (C.studentKey(x.반, x.번호) === key) x.강의실 = x.강의실2; });
      commit();
    },
    confirmRoster() {
      const base = C.buildBase(state.rows);
      state.subjects = base.subjects;
      state.subjectClasses = base.subjectClasses;
      state.rooms = C.mergeRooms(state.rows, state.rooms).rooms; // 고친 고사실명·수용인원, 별도실은 유지
      if (!state.dates.some(Boolean)) {
        const t = U.today();
        state.dates[0] = C.holidayReason(t, state.extraHolidays) ? C.nextSchoolDays(t, 1, state.extraHolidays)[0] : t;
        fillDates();
      }
      if (!Object.values(state.times).some(Boolean)) {
        Object.assign(state.times, defaultTimes());
      }
      state.confirmed.roster = true;
      applyGapFix();
      autoBackup('학생편성현황 확정');
      commit();
    },
    /** 확정 취소 때 사라지는 것 (3: 취소 확인 창에 보여 줌) */
    unconfirmLoss(step) {
      const c = state.confirmed, out = [];
      const order = ['roster', 'subjects', 'timetable', 'placement', 'seats'];
      const from = order.indexOf(step);
      const has = (k) => order.indexOf(k) > from && c[k];
      if (step === 'roster') out.push('기초정보·과목현황 확정 상태와 평가과목 선택 (다시 확정해야 함)');
      if (step === 'subjects' || (step === 'roster' && c.subjects)) out.push('동시 시험 가능 과목 조합');
      if (has('timetable') || step === 'timetable') out.push(`고사시간표 확정 상태 (편성한 시간표 ${Object.keys(state.timetable).length}칸은 남음)`);
      if (has('placement') || step === 'placement') out.push(`고사실별 학생 명단 ${state.seating.length}건과 좌석번호`);
      if (has('seats') || step === 'seats') out.push('응시현황 확정 상태 (출력물 사용 불가)');
      if ((has('placement') || step === 'placement') && Object.keys(state.special.students).length) out.push(`별도실 학생 지정 ${Object.keys(state.special.students).length}명 (지정 자체는 남지만 다시 확정해야 반영)`);
      return out;
    },
    /** 2. 기초정보 확정: 시험 일자·교시 시간이 다 있어야 함. 빠진 것이 있으면 그 목록을 돌려줌 */
    confirmBasic() {
      const miss = [];
      for (let d = 1; d <= state.examDays; d++) if (!state.dates[d - 1]) miss.push(`${d}일차 시행 일자`);
      for (let d = 1; d <= state.examDays; d++) for (let p = 1; p <= state.periods; p++) { const v = state.times[C.slotKey(d, p)]; if (!v || C.minutesOf(v) === 'XX분') miss.push(`${d}일차 ${p}교시 시간`); }
      if (!state.rooms.some((r) => C.isRoomUsable(r))) miss.push('고사실');
      if (miss.length) return miss;
      state.confirmed.basic = true;
      autoBackup('기초정보 확정');
      commit();
      return [];
    },
    unconfirmBasic() { state.confirmed.basic = false; commit(); },
    /** 3. 과목현황 확인 확정 (조회 단계) */
    confirmList() { state.confirmed.list = true; commit(); },
    unconfirmList() { state.confirmed.list = false; commit(); },
    unconfirmRoster() {
      S.unconfirmSubjects(true);
      state.confirmed.basic = false; state.confirmed.list = false;
      state.subjects = []; state.subjectClasses = [];
      state.confirmed.roster = false;
      commit();
    },

    // ------------------------------------------------ 2. 기초정보
    /** 일차 날짜 지정. 1일차를 바꾸면 2일차부터 휴일을 건너뛰어 자동 지정 */
    setDate(i, v) {
      remember('bs', '시행 일자');
      state.dates[i] = v;
      if (i === 0) fillDates();
      commit();
    },
    refillDates() { fillDates(); commit(); },
    resetTimes() { state.times = defaultTimes(); clearExtraPeriods(); commit(); },
    /** 하루 교시 수(3~5) 변경. 줄어드는 교시에 편성된 과목이 있으면 거부 → 해당 교시 목록 반환 */
    setPeriods(n) {
      const used = [...new Set(Object.keys(state.timetable).filter((k) => state.timetable[k].length).map((k) => Number(k.split('_')[1])).filter((p) => p > n))].sort();
      if (used.length) return used;
      state.periods = n;
      clearExtraPeriods();
      commit();
      return [];
    },
    /** 시험 기간(3~5일) 변경. 줄어드는 일차에 편성된 과목이 있으면 거부 → 해당 일차 목록 반환 */
    setExamDays(n) {
      const used = [...new Set(Object.keys(state.timetable).filter((k) => state.timetable[k].length).map((k) => Number(k.split('_')[0])).filter((d) => d > n))];
      if (used.length) return used;
      state.examDays = n;
      fillDates();
      commit();
      return [];
    },
    addHoliday(iso) { if (iso && !state.extraHolidays.includes(iso)) { state.extraHolidays.push(iso); state.extraHolidays.sort(); fillDates(); commit(); } },
    removeHoliday(iso) { state.extraHolidays = state.extraHolidays.filter((x) => x !== iso); fillDates(); commit(); },
    setTime(k, v) { remember('bs', '교시 시간'); state.times[k] = v; commit(); },
    /** 고사실 책상 배치 {cols, rows, auto}: 정해 둔 값 → 없으면 수용인원으로 기본 (별도실 번호는 인원으로) */
    seatLayout(i, count = 0) {
      const r = i >= S.SPECIAL_BASE ? null : state.rooms[i];
      const [dc, dr] = C.defaultSeatLayout((r && r.cap) || count);
      const cols = Number(r && r.seatCols) || dc, rows = Number(r && r.seatRows) || dr;
      return { cols, rows, auto: !(r && (r.seatCols || r.seatRows)) };
    },
    setSeatLayout(i, field, v) {
      if (!state.rooms[i]) return;
      remember('bs', '좌석 배치');
      const n = Math.max(0, Math.min(field === 'seatCols' ? 10 : 12, Number(v) || 0));
      if (n) state.rooms[i][field] = n; else delete state.rooms[i][field];
      commit();
    },
    setRoom(i, field, v) {
      remember('bs', '고사실 정보');
      state.rooms[i][field] = (field === 'cap' || field === 'maxClass' || field === 'stuCount') ? (v === '' ? 0 : Number(v)) : v;
      // 이미 만든 응시현황의 고사실 이름도 같이 바꿈 → 좌석배치도와 수험표에 같은 이름
      if (field === 'name' && String(v).trim()) state.seating.forEach((r) => { if (r.roomIndex === i) r.room = state.rooms[i].name; });
      commit();
    },
    /** 학반 교실(1반~마지막 반)의 최대수용인원을 기준인원으로 일괄 지정 → 바뀐 교실 수 */
    applyClassCap(n) {
      remember('bs', '기준인원 적용');
      state.classCap = n;
      let cnt = 0;
      state.rooms.forEach((r) => { if (C.isClassRoom(r)) { r.cap = n; cnt++; } });
      commit();
      return cnt;
    },
    /** 편성 데이터에서 학반 고사실을 다시 읽는다 (고친 값·별도실 유지) */
    resyncRooms() {
      const r = C.mergeRooms(state.rows, state.rooms);
      state.rooms = r.rooms; commit();
      return r;
    },
    /** 학반 고사실 한 줄 추가: 마지막 학반 다음 번호 */
    addClassRoom() {
      const grade = C.val(state.rows[0] && state.rows[0].학년) || S.currentGrade() || '';
      const classes = state.rooms.filter((r) => /^\s*\d+\s*반\s*$/.test(r.ban || ''));
      const n = Math.max(0, ...classes.map((r) => C.val(r.ban))) + 1;
      const pad = classes.some((r) => /^0\d/.test(r.ban)) && n < 10 ? '0' : '';
      const cap = Number(state.classCap) || 30;
      const room = { ban: `${pad}${n}반`, stuCount: 0, maxClass: cap, name: `${grade}-${n}`, cap, manual: true };
      const last = state.rooms.reduce((at, r, i) => (r.ban ? i : at), -1);
      state.rooms.splice(last + 1, 0, room);
      commit();
      return room;
    },
    /**
     * 다른 학년 작업에서 일정·고사실 설정 가져오기
     * 일정: 시행 일수·일자·교시 수·시간·추가 휴일 / 고사실: 학반 기준인원, 특별실(학반이 아닌 고사실)
     * withRooms=false 면 일정만 (시간표를 확정해 고사실을 바꿀 수 없을 때)
     */
    copyBasicFrom(id, withRooms) {
      const src = readJSON(pKey(id));
      if (!src) return null;
      remember('bs', '다른 학년 설정 가져오기');
      for (const k of ['examDays', 'periods', 'extraHolidays']) if (src[k] != null) state[k] = JSON.parse(JSON.stringify(src[k]));
      if (Array.isArray(src.dates)) state.dates = src.dates.slice();
      if (src.times) state.times = { ...src.times };
      let added = 0, capN = 0;
      if (withRooms) {
        if (Number(src.classCap) > 0) { state.classCap = Number(src.classCap); state.rooms.forEach((r) => { if (C.isClassRoom(r)) { r.cap = state.classCap; capN++; } }); }
        const have = new Set(state.rooms.map((r) => r.name));
        for (const r of src.rooms || []) {
          if (C.isClassRoom(r) || !r.name || have.has(r.name) || r.ban) continue;
          state.rooms.push({ ban: '', stuCount: 0, maxClass: 0, name: r.name, cap: Number(r.cap) || 30 }); added++;
        }
        if (src.seatCols) state.seatCols = src.seatCols;
      }
      commit();
      return { added, capN };
    },
    addRoom() {
      const n = state.rooms.filter((r) => /^별도실/.test(r.name)).length + 1;
      state.rooms.push({ ban: '', stuCount: 0, maxClass: 0, name: `별도실${n}`, cap: 30 });
      commit();
    },
    removeRoom(i) { remember('bs', '고사실 삭제'); state.rooms.splice(i, 1); commit(); },
    moveRoom(i, dir) {
      const j = i + dir; if (j < 0 || j >= state.rooms.length) return;
      [state.rooms[i], state.rooms[j]] = [state.rooms[j], state.rooms[i]]; commit();
    },

    // ------------------------------------------------ 4. 평가과목
    toggleEval(name, on) {
      const s = state.subjects.find((x) => x.name === name); if (s) s.evaluate = on ?? !s.evaluate; commit();
    },
    setAllEval(on) { state.subjects.forEach((s) => { s.evaluate = on; }); commit(); },
    /** 평가과목 일괄 선택: 'invert' 반전 | 'ban3' 3개 반 이상만 체크 추가 */
    evalBulk(kind) {
      if (kind === 'invert') state.subjects.forEach((s) => { s.evaluate = !s.evaluate; });
      if (kind === 'ban3') state.subjects.forEach((s) => { if (s.banCount >= 3) s.evaluate = true; });
      commit();
    },
    /** 지금 체크한 과목을 '기존 체크'로 저장 */
    saveEvalChecks() { state.evalSaved = state.subjects.filter((s) => s.evaluate).map((s) => s.name); commit(); return state.evalSaved.length; },
    /** '기존 체크' 목록: 저장한 체크가 없으면 마지막으로 확정한 평가과목 */
    evalSavedList() { return Array.isArray(state.evalSaved) ? state.evalSaved : state.evalSubjects; },
    restoreEvalChecks() {
      const names = new Set(S.evalSavedList());
      state.subjects.forEach((s) => { s.evaluate = names.has(s.name); });
      commit();
    },
    confirmSubjects() {
      state.evalSubjects = state.subjects.filter((s) => s.evaluate).map((s) => s.name);
      cache.clear();
      const evalList = state.subjects.filter((s) => s.evaluate);
      const r = C.findSameTimeCombos(evalList, S.sets(), S.rosterStudents().length);
      state.combos = r.combos; state.combosOverflow = r.overflow;
      // 평가과목이 아닌 과목은 시간표에서 제거
      const ev = new Set(state.evalSubjects);
      for (const k of Object.keys(state.timetable)) {
        state.timetable[k] = state.timetable[k].filter((s) => ev.has(s));
        if (!state.timetable[k].length) delete state.timetable[k];
      }
      state.confirmed.subjects = true;
      autoBackup('평가과목 확정');
      commit();
    },
    unconfirmSubjects(silent) {
      S.unconfirmTimetable(true);
      state.confirmed.subjects = false;
      state.combos = [];
      if (!silent) commit();
    },

    // ------------------------------------------------ 6. 시간표
    /** 두 교시 칸의 과목을 통째로 맞바꿈 */
    ttSwapCells(d1, p1, d2, p2) {
      remember('tt', '교시 맞교환');
      const a = C.slotKey(d1, p1), b = C.slotKey(d2, p2);
      const x = state.timetable[a] || [], y = state.timetable[b] || [];
      state.timetable[a] = y.slice(); state.timetable[b] = x.slice();
      cleanTT(); commit();
    },
    /** 두 일차의 시간표를 통째로 맞바꿈 (날짜·시간은 그대로) */
    ttSwapDays(d1, d2) {
      remember('tt', `${d1}·${d2}일차 바꾸기`);
      const tt = {};
      for (const [k, v] of Object.entries(state.timetable)) {
        const [d, p] = k.split('_').map(Number);
        const nd = d === d1 ? d2 : d === d2 ? d1 : d;
        tt[C.slotKey(nd, p)] = v;
      }
      state.timetable = tt; cleanTT(); commit();
    },
    ttAdd(d, p, subject) {
      remember('tt', `${subject} 편성`);
      const k = C.slotKey(d, p);
      const cur = (state.timetable[k] || []).filter(Boolean);
      if (cur.length >= C.SLOTS || cur.includes(subject)) return false;
      // 다른 칸에 있으면 이동
      for (const kk of Object.keys(state.timetable)) state.timetable[kk] = state.timetable[kk].filter((s) => s !== subject);
      state.timetable[k] = [...(state.timetable[k] || []), subject];
      cleanTT(); commit(); return true;
    },
    ttRemove(d, p, subject) {
      remember('tt', `${subject} 편성 해제`);
      const k = C.slotKey(d, p);
      state.timetable[k] = (state.timetable[k] || []).filter((s) => s !== subject);
      cleanTT(); commit();
    },
    /** 과목을 다른 칸으로 이동하거나(빈 자리) 대상 과목과 교환 (ChangeTwoSubject) */
    ttMove(subject, d, p, target) {
      remember('tt', target ? `${subject} ↔ ${target} 교환` : `${subject} 이동`);
      const from = Object.keys(state.timetable).find((k) => state.timetable[k].includes(subject));
      const k = C.slotKey(d, p);
      if (!from) return S.ttAdd(d, p, subject);
      if (target && target !== subject) {
        const a = state.timetable[from], b = state.timetable[k];
        if (from === k) { const i = a.indexOf(subject), j = a.indexOf(target); [a[i], a[j]] = [a[j], a[i]]; }
        else { a[a.indexOf(subject)] = target; b[b.indexOf(target)] = subject; }
      } else {
        if (from === k) return true;
        if ((state.timetable[k] || []).length >= C.SLOTS) { U.toast(`한 교시에는 최대 ${C.SLOTS}과목까지 편성할 수 있습니다.`, 'error'); return false; }
        state.timetable[from] = state.timetable[from].filter((s) => s !== subject);
        state.timetable[k] = [...(state.timetable[k] || []), subject];
      }
      cleanTT(); commit(); return true;
    },
    ttClear() { remember('tt', '시간표 모두 지우기'); state.timetable = {}; commit(); },
    /** 자동 편성. keep=true 이면 이미 편성한 과목은 그대로 두고 미편성 과목만 채운다 */
    ttAuto(keep) {
      remember('tt', '자동 편성');
      const avail = [];
      for (let d = 1; d <= state.examDays; d++) for (let p = 1; p <= state.periods; p++) {
        if (state.dates[d - 1] && String(state.times[C.slotKey(d, p)] || '').trim()) avail.push({ d, p });
      }
      if (!avail.length) return { error: '시험 일자·시간이 입력된 교시가 없습니다. [2. 기초정보]를 확인하세요.' };
      const subs = state.subjects.filter((s) => state.evalSubjects.includes(s.name));
      const r = C.autoTimetable(subs, S.students(), S.sets(), keep ? state.timetable : {}, avail, { grade: S.currentGrade() });
      state.timetable = r.timetable;
      cleanTT(); commit();
      return r;
    },
    confirmTimetable() {
      const slots = C.placeSlots(state.timetable);
      const keys = new Set(slots.map((s) => s.key));
      for (const k of Object.keys(state.placement)) if (!keys.has(k)) delete state.placement[k];
      const sb = C.subjectBanMap(state.subjectClasses);
      for (const sl of slots) {
        const cells = state.placement[sl.key] || [];
        const bad = cells.some((v) => { const c = C.parseCell(v); return c.type === 'exam' && (!sb.get(c.key) || !sl.subjects.includes(sb.get(c.key).subject)); });
        state.placement[sl.key] = bad ? [] : cells;
      }
      state.confirmed.timetable = true;
      autoBackup('시간표 확정');
      commit();
    },
    unconfirmTimetable(silent) {
      S.unconfirmPlacement(true);
      state.confirmed.timetable = false;
      if (!silent) commit();
    },

    // ------------------------------------------------ 7. 학생배치
    cells(slotKey) {
      const n = state.rooms.length;
      const cur = state.placement[slotKey] || [];
      return Array.from({ length: n }, (_, i) => cur[i] || '');
    },
    /** 잠긴 칸 번호 집합 */
    cellLockSet(slotKey) { const p = slotKey + '|'; return new Set((state.cellLocks || []).filter((x) => x.startsWith(p)).map((x) => Number(x.slice(p.length)))); },
    isCellLocked: (slotKey, i) => (state.cellLocks || []).includes(`${slotKey}|${i}`),
    toggleCellLock(slotKey, i) {
      const k = `${slotKey}|${i}`, l = new Set(state.cellLocks || []);
      state.cellLockLists = state.cellLockLists || {};
      if (l.has(k)) { l.delete(k); delete state.cellLockLists[k]; }
      else { l.add(k); const slot = S.slots().find((x) => x.key === slotKey); if (slot) state.cellLockLists[k] = lockList(slot, i); }
      state.cellLocks = [...l]; commit();
      return l.has(k);
    },
    setCell(slotKey, i, v) { if (S.isLocked(slotKey)) { U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error'); return { moved: 0, unresolved: [] }; }
      if (S.isCellLocked(slotKey, i)) { U.toast('잠긴 칸입니다. 칸 오른쪽 위 🔒 를 눌러 잠금을 풀고 고치세요.', 'error'); return { moved: 0, unresolved: [] }; } remember('pl', '고사실 배치 변경'); const c = S.cells(slotKey); c[i] = v; state.placement[slotKey] = c; const b = rebalance(slotKey); commit(); return b; },
    /** 한 회차의 여러 칸을 한 번에 바꿈 (되돌리기 한 번) */
    setCells(slotKey, cells, label) { if (S.isLocked(slotKey)) { U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error'); return { moved: 0, unresolved: [] }; } remember('pl', label || '고사실 배치 변경'); const L = S.cellLockSet(slotKey), cur = S.cells(slotKey); state.placement[slotKey] = cells.map((v, i) => (L.has(i) ? cur[i] : v)); const b = rebalance(slotKey); commit(); return b; },
    swapCells(slotKey, i, j) { if (S.isLocked(slotKey)) { U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error'); return { moved: 0, unresolved: [] }; }
      if (S.isCellLocked(slotKey, i) || S.isCellLocked(slotKey, j)) { U.toast('잠긴 칸은 옮기거나 바꿀 수 없습니다. 칸 오른쪽 위 🔒 를 눌러 잠금을 푸세요.', 'error'); return { moved: 0, unresolved: [] }; } remember('pl', '고사실 맞바꾸기'); const c = S.cells(slotKey); [c[i], c[j]] = [c[j], c[i]]; state.placement[slotKey] = c; const b = rebalance(slotKey); commit(); return b; },
    /** 띄워진 공간 켜기/끄기 (i번째 고사실 오른쪽) */
    toggleRoomGap(i) { remember('pl', '띄워진 공간'); const g = new Set(state.roomGaps); if (g.has(i)) g.delete(i); else g.add(i); state.roomGaps = [...g].sort((a, b) => a - b); if (S.gapFixed()) saveGapFix(); commit(); },
    // ------------------------------------------------ 고사장 띄우기 고정 (학년별, 모든 시험 공통)
    /** 지금 학년에 고정해 둔 띄우기: 그 뒤가 띄워진 교실 이름 목록, 고정 안 했으면 null */
    gapFixed(g) { const k = g || S.currentGrade(); const m = index.gapFix || {}; return k && Array.isArray(m[k]) ? m[k] : null; },
    /** 고정 켜기(지금 띄운 모양 그대로) / 끄기 */
    setGapFix(on) {
      const g = S.currentGrade(); if (!g) return;
      if (on) saveGapFix(); else { index.gapFix = { ...(index.gapFix || {}) }; delete index.gapFix[g]; writeJSON(INDEX_KEY, index); }
      commit();
    },
    /** 작업 공간의 쓸 수 있는 고사실 (첫 화면 띄우기 그림용) */
    projectRooms(id) { const x = id === index.current ? state : readJSON(pKey(id)); return ((x && x.rooms) || []).filter((r) => C.isRoomUsable(r)).map((r) => ({ name: r.name, cap: r.cap, cls: C.isClassRoom(r) })); },
    clearGapFix(g) { index.gapFix = { ...(index.gapFix || {}) }; delete index.gapFix[g]; writeJSON(INDEX_KEY, index); commit(); },
    /** 고정한 띄우기를 지금 교실 목록에 맞춰 다시 적용 (교실 이름으로 찾음) */
    applyGapFix() { applyGapFix(); commit(); },
    clearSlot(slotKey) { if (S.isLocked(slotKey)) return U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error'); remember('pl', '교시 배치 비우기'); delete state.moves[slotKey]; const L = S.cellLockSet(slotKey); state.placement[slotKey] = L.size ? S.cells(slotKey).map((v, i) => (L.has(i) ? v : '')) : []; if (L.size) rebalance(slotKey); commit(); },
    clearAllPlacement() {
      remember('pl', '배치 전체 삭제');
      for (const k of Object.keys(state.placement)) {
        if (S.isLocked(k)) continue;
        const L = S.cellLockSet(k);
        delete state.moves[k];
        if (L.size) { state.placement[k] = S.cells(k).map((v, i) => (L.has(i) ? v : '')); rebalance(k); } else delete state.placement[k];
      }
      commit();
    },
    /** 모든 교시 자동 배치 (되돌리기 한 번으로 전체 복원) */
    /** 자동 배치 전 고사실 부족 확인 (slots 를 안 주면 모든 교시) */
    roomShortage(slots) {
      const locked = {};
      for (const sl of S.slots()) { const L = S.cellLockSet(sl.key); if (L.size) { const c = S.cells(sl.key); locked[sl.key] = new Map([...L].map((i) => [i, c[i] || ''])); } }
      return C.roomShortage(slots || S.slots(), { rooms: state.rooms, sbMap: S.sbMap(), students: S.students(), subjectClasses: state.subjectClasses, locked, skip: new Set(state.plLocks || []) });
    },
    /**
     * 전체 검증: 학생별 시험 겹침 · 배치와 응시현황(좌석) 일치 · 출력물 고사실 일치 · 좌석번호 중복 · 다른 학년과 특별실 겹침
     * → [{ key, title, ok, skip, items: [문장] }]
     */
    verifyAll() {
      const res = [];
      const add = (key, title, items, skip) => res.push({ key, title, ok: !skip && !items.length, skip: skip || '', items: items.slice(0, 30), more: Math.max(0, items.length - 30) });
      const slots = S.slots(), students = S.students();
      // 1) 학생별 시험 겹침: 한 교시에 응시 과목이 둘 이상인 학생
      const clash = [];
      for (const sl of slots) {
        const subs = new Set(sl.subjects);
        for (const x of students) { const mine = x.subjects.filter((s) => subs.has(s)); if (mine.length > 1) clash.push(`${sl.title}: ${x.ban} ${x.num}번 ${x.name} — ${mine.map(C.onlySubject).join(', ')} 동시 시험`); }
      }
      const remain = C.remainingSubjects(state.evalSubjects, state.timetable);
      if (remain.length) clash.push('시간표에 넣지 않은 평가 과목: ' + remain.join(', '));
      add('tt', '학생별 시험 겹침 (한 교시에 두 과목)', clash, state.confirmed.timetable ? '' : '6. 시간표를 확정하면 확인합니다');
      const seated = state.confirmed.placement && state.seating.length;
      // 2) 배치표(7단계)와 응시현황(9단계) 고사실 일치
      const mism = [];
      if (seated) {
        const sp = new Set(Object.keys(state.special.students || {}));
        const at = new Map(state.seating.map((r) => [`${C.studentKey(r.ban, r.num)}|${r.slot}`, r]));
        for (const sl of slots) {
          for (const [i, r] of S.roster(sl).rooms) {
            for (const p of r.list) {
              const k = C.studentKey(p.ban, p.num);
              if (sp.has(k)) continue; // 별도실 학생은 따로 확인
              const rec = at.get(`${k}|${sl.key}`);
              if (!rec) mism.push(`${sl.title} ${state.rooms[i].name}: ${p.ban} ${p.num}번 ${p.name} — 응시현황에 없음`);
              else if (rec.roomIndex !== i) mism.push(`${sl.title}: ${p.ban} ${p.num}번 ${p.name} — 배치표 ${state.rooms[i].name}, 응시현황 ${rec.room}`);
            }
          }
        }
      }
      add('seat', '고사실 배치표와 응시현황(좌석) 일치', mism, seated ? '' : '7. 학생 배치를 확정하면 확인합니다');
      // 3) 출력물: 좌석배치도(교실 기준)와 수험표(학생 기준)에 같은 고사실 이름이 찍히는지 · 좌석번호 중복
      const outErr = [];
      if (seated) {
        const seen = new Map();
        for (const r of state.seating) {
          const room = r.roomIndex >= S.SPECIAL_BASE ? S.specialRoom(r.roomIndex - S.SPECIAL_BASE + 1) : state.rooms[r.roomIndex];
          const name = room && room.name;
          if (!name) outErr.push(`${r.ban} ${r.num}번 ${r.name}: 고사실이 지워졌습니다 (${r.room})`);
          else if (name !== r.room) outErr.push(`${(slots.find((x) => x.key === r.slot) || {}).title || r.slot} ${r.ban} ${r.num}번 ${r.name}: 좌석배치도는 「${name}」, 수험표는 「${r.room}」 — 고사실 이름이 확정 뒤 바뀜`);
          if (r.seat > 0) { const k = `${r.slot}|${r.roomIndex}|${r.seat}`; if (seen.has(k)) outErr.push(`${r.room} ${r.seat}번 좌석에 두 학생 (${seen.get(k)}, ${r.ban} ${r.num}번)`); else seen.set(k, `${r.ban} ${r.num}번`); }
        }
        C.validateSeating(state.seating, students, slots, state.rooms).forEach((m) => outErr.push(m));
      }
      add('out', '좌석배치도·수험표 고사실 일치, 좌석번호 중복 없음', outErr, seated ? '' : '7. 학생 배치를 확정하면 확인합니다');
      // 4) 다른 학년과 같은 날·같은 시간에 같은 고사실(특별실 등) 사용
      add('cross', '다른 학년 작업과 고사실 겹침', S.crossGradeConflicts(), '');
      return res;
    },
    /** 다른 학년 작업 공간과 같은 날짜·겹치는 시간에 같은 이름의 고사실을 쓰는지 (학년이 다른 작업만 비교) */
    crossGradeConflicts() {
      const used = (x) => {
        const out = [];
        for (const sl of C.placeSlots(x.timetable || {})) {
          const date = (x.dates || [])[sl.day - 1], t = C.timeRange((x.times || {})[sl.key]);
          if (!date || !t) continue;
          (x.placement && x.placement[sl.key] || []).forEach((v, i) => {
            const c = C.parseCell(String(v || '').trim()); const r = (x.rooms || [])[i];
            const name = r ? String(r.name).trim() : '';
            if (r && C.isRoomUsable(r) && !/^별도실\s*\d+$/.test(name) && c.type !== 'empty' && c.type !== 'void') out.push({ date, t, room: name, title: sl.title });
          });
        }
        return out;
      };
      const me = used(state), myG = C.val(gradeName(state.rows)), out = [];
      if (!me.length) return out;
      for (const p of index.list) {
        if (p.id === index.current) continue;
        const x = readJSON(pKey(p.id)); if (!x || !x.rows || !x.rows.length) continue;
        const g = C.val(gradeName(x.rows)); if (!g || g === myG) continue;
        for (const o of used(x)) for (const m of me) {
          if (o.date === m.date && o.room === m.room && o.t[0] < m.t[1] && m.t[0] < o.t[1]) out.push(`${m.date} ${m.title}: 「${m.room}」을(를) ${g}학년도 같은 시간(${o.title})에 씁니다`);
        }
      }
      return [...new Set(out)];
    },
    /** 개인정보 삭제: 모든 학년 작업·저장 기록(브라우저 안)을 지운다. 학교 이름·화면 설정은 남김 */
    async wipeStudentData() {
      S.resetEverything({ keep: false });
      try { const db = await openDB(); await new Promise((ok, fail) => { const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).clear(); tx.oncomplete = ok; tx.onerror = () => fail(tx.error); }); } catch (e) { /* 저장 기록이 없는 환경 */ }
      undoStack = []; redoStack = []; lastBackup = null;
      commit();
    },
    autoPlaceAll(fresh) {
      remember('pl', fresh ? '전체 다시 자동 배치' : '전체 자동 배치');
      for (const slot of S.slots()) {
        if (S.isLocked(slot.key)) continue; // 잠긴 교시는 그대로
        const L = S.cellLockSet(slot.key);
        if (fresh) { state.placement[slot.key] = L.size ? S.cells(slot.key).map((v, i) => (L.has(i) ? v : '')) : []; delete state.moves[slot.key]; }
        const info = S.slotInfo(slot);
        state.placement[slot.key] = C.autoPlaceSlot(slot, S.cells(slot.key), { rooms: state.rooms, sbMap: S.sbMap(), info, gaps: state.roomGaps, locked: L }, false, state.options.autoMode);
        rebalance(slot.key);
      }
      commit();
    },
    autoPlace(slot, useExtra) {
      if (S.isLocked(slot.key)) return U.toast('잠긴 교시입니다. 교시 이름 옆 🔒 을 눌러 잠금을 풀고 고치세요.', 'error');
      remember('pl', `${slot.title} 자동 배치`);
      const info = S.slotInfo(slot);
      state.placement[slot.key] = C.autoPlaceSlot(slot, S.cells(slot.key), { rooms: state.rooms, sbMap: S.sbMap(), info, gaps: state.roomGaps, locked: S.cellLockSet(slot.key) }, useExtra, state.options.autoMode);
      rebalance(slot.key);
      commit();
    },
    // ------------------------------------------------ 9. 별도실 시험자
    SPECIAL_BASE: 1000, // 별도실의 고사실 번호 (일반 고사실과 겹치지 않게)
    specialRoom(k) { const r = state.special.rooms[k - 1] || {}; return { name: r.name || `별도${k}실`, special: k, ban: '', cap: 0 }; },
    specialCount: () => state.special.rooms.length,
    /** 별도실 추가 (별도 3실, 4실 …) */
    addSpecialRoom() { const k = state.special.rooms.length + 1; state.special.rooms.push({ name: `별도${k}실` }); commit(); return k; },
    /** 별도실 삭제 (3실부터). 그 실 학생은 지정 해제, 뒤쪽 실 번호는 하나씩 당김 */
    removeSpecialRoom(k) {
      if (k <= 2) return;
      state.special.rooms.splice(k - 1, 1);
      for (const [key, x] of Object.entries(state.special.students)) {
        if (x.room === k) delete state.special.students[key];
        else if (x.room > k) x.room--;
      }
      commit();
    },
    setSpecialRoom(k, field, v) { state.special.rooms[k - 1][field] = String(v || '').trim(); commit(); },
    /** 1단계 명단 [관리] 칸 머리글: 별도 1실·2실 버튼 위에 보이는 이름 (고쳐 쓸 수 있음, 비우면 기본값) */
    specialLabel(k) { const r = state.special.rooms[k - 1] || {}; return r.label || (k === 1 ? '개별반' : k === 2 ? '추가시간' : `별도 ${k}실`); },
    setSpecialLabel(k, v) { if (!state.special.rooms[k - 1]) return; state.special.rooms[k - 1].label = String(v || '').trim().slice(0, 12); commit(); },
    setSpecialStudent(key, room) {
      if (!room) delete state.special.students[key];
      else state.special.students[key] = { reason: '', extra: 0, mode: 'all', slots: {}, ...(state.special.students[key] || {}), room };
      commit();
    },
    setSpecialReason(key, reason) { if (state.special.students[key]) { state.special.students[key].reason = String(reason || '').trim(); commit(); } },
    /** 학생 기본 추가 시간(분). 고른 교시 중 기본값을 따르던 교시도 함께 바꾼다 */
    setSpecialExtra(key, v) {
      const x = state.special.students[key]; if (!x) return;
      const old = x.extra, n = Math.max(0, Math.min(180, Math.round(Number(v) || 0)));
      for (const k of Object.keys(x.slots)) if (x.slots[k] === old) x.slots[k] = n;
      x.extra = n; commit();
    },
    /** 'all' 시험 전체 교시 | 'pick' 고른 교시만 (처음 고를 때는 모든 시험 교시를 기본 추가 시간으로 채워 둠) */
    setSpecialMode(key, mode) {
      const x = state.special.students[key]; if (!x) return;
      x.mode = mode === 'pick' ? 'pick' : 'all';
      commit();
    },
    /** 고른 교시 켜기/끄기 (minutes 가 null 이면 끔) */
    setSpecialSlot(key, slotKey, minutes) {
      const x = state.special.students[key]; if (!x) return;
      if (minutes == null) delete x.slots[slotKey]; else x.slots[slotKey] = Math.max(0, Math.min(180, Math.round(Number(minutes) || 0)));
      commit();
    },
    /** 학생이 시험을 보는 교시 목록 [{slot, subject}] */
    specialExamSlots(key) {
      if (state.seating.length) return state.seating.filter((r) => C.studentKey(r.ban, r.num) === key && r.subject !== '미응시').map((r) => ({ slot: r.slot, subject: r.subject }));
      // 응시현황을 만들기 전: 시간표와 학생의 평가 과목으로 계산
      const stu = S.students().find((x) => x.key === key);
      if (!stu) return [];
      return C.examSlots(state.timetable).map((sl) => ({ slot: sl.key, subject: sl.subjects.find((x) => stu.subjects.includes(x)) })).filter((x) => x.subject);
    },
    /** 이 교시에 별도실로 가는가 → { room, extra } 또는 null */
    specialPlan(key, slotKey) {
      const x = state.special.students[key];
      if (!x || !x.room) return null;
      if (x.mode === 'pick') return slotKey in x.slots ? { room: x.room, extra: Number(x.slots[slotKey]) || 0 } : null;
      return { room: x.room, extra: Number(x.extra) || 0 };
    },
    /**
     * 출력물용 최종 응시현황: 확정된 응시현황에 별도실 지정을 덮어씌운다.
     * 별도실 학생은 시험이 있는 교시에 원래 고사실 대신 별도실로 (좌석은 별도실 안에서 학번순)
     */
    finalSeating: () => memo('finalSeating', () => {
      const sp = state.special.students;
      if (!Object.keys(sp).length) return state.seating;
      const out = state.seating.map((r) => {
        const x = r.subject === '미응시' ? null : S.specialPlan(C.studentKey(r.ban, r.num), r.slot);
        if (!x) return r;
        const room = S.specialRoom(x.room);
        return { ...r, room: room.name, roomIndex: S.SPECIAL_BASE + x.room - 1, special: x.room, extra: x.extra, origRoom: r.room, origSeat: r.seat, seat: null };
      });
      const groups = new Map();
      out.forEach((r) => { if (r.special) { const k = r.slot + '|' + r.roomIndex; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); } });
      for (const list of groups.values()) list.sort((a, b) => C.cmp(a.ban, b.ban) || a.num - b.num).forEach((r, n) => { r.seat = n + 1; r.order = n + 1; });
      return out;
    }),
    /** 배치 확정 전 문제 목록 (학생 이동 반영) */
    placementIssues: () => memo('plIssues', () => C.placementIssues(state, S.students(), state.options.waitMode)),
    confirmPlacement() {
      // 조금이라도 문제가 있으면 확정하지 않는다
      const issues = S.placementIssues();
      if (issues.length) return { errors: issues.map((x) => `${x.title} ${x.msg}`), issues };
      const res = C.buildSeating(state, S.students(), state.options.waitMode);
      if (res.errors.length) return res;
      state.seating = res.seating;
      state.notices = res.notices;
      // 좌석번호 자동 지정 (학번순). 랜덤이 필요하면 8단계에서 [좌석 랜덤]
      C.assignSeatsInOrder(state.seating); state.seatMethod = 'order';
      state.confirmed.placement = true;
      autoBackup('배치 확정');
      commit();
      return res;
    },
    unconfirmPlacement(silent) {
      S.unconfirmSeats(true);
      state.seating = []; state.notices = [];
      state.confirmed.placement = false;
      if (!silent) commit();
    },

    // ------------------------------------------------ 학급 교체 (반 전체가 보는 시험은 반을 다른 교실로 섞기)
    /**
     * 교시마다 '반 전체가 한 교실에서 시험 보는 칸' 목록: [{ i: 교실 번호, ban: 시험 보는 반, n: 인원 }]
     * (그 교실 학생이 모두 한 반이고 그 교실이 학반 교실인 칸, 잠긴 칸 제외)
     */
    rotationCells(slot) {
      const cells = S.cells(slot.key), L = S.cellLockSet(slot.key), ros = S.rosterBase(slot);
      const out = [];
      cells.forEach((v, i) => {
        const c = C.parseCell(v), r = ros.rooms.get(i);
        if (L.has(i) || !(c.type === 'exam' || c.type === 'home') || !r || !r.list.length || !C.isClassRoom(state.rooms[i])) return;
        const bans = new Set(r.list.map((s) => s.ban));
        if (bans.size === 1) out.push({ i, ban: [...bans][0], n: r.list.length });
      });
      return out;
    },
    /** 학급 교체를 할 수 있는 교시 (반 전체 시험 칸이 2개 이상) */
    rotationSlots: () => S.slots().filter((sl) => sl.subjects.length && S.rotationCells(sl).length >= 2),
    /**
     * 학급 섞기: 교시마다 반 전체 시험 칸끼리 반을 자기 교실이 아닌 다른 교실로 무작위 배정 (좌석 수 안에서).
     * restore 면 반을 자기 반 교실로 되돌림. 배치를 확정해 두었으면 응시현황(좌석)도 새로 만든다 → 바꾼 교시 수
     */
    /** day 를 주면 그날 교시만 섞거나 되돌린다 */
    rotateClasses({ restore = false, rnd = Math.random, day = null } = {}) {
      remember('pl', restore ? '학급 교체 되돌리기' : '학급 섞기');
      let changed = 0;
      const short = []; // 좌석이 모자라는 채로 섞은 교시
      const cap = (i) => Number(state.rooms[i].cap) || Infinity;
      for (const slot of S.rotationSlots()) {
        if (day != null && slot.day !== day) continue;
        const list = S.rotationCells(slot), cells = S.cells(slot.key);
        const pos = list.map((x) => x.i), val = new Map(list.map((x) => [x.i, cells[x.i]]));
        const homeIdx = (ban) => state.rooms.findIndex((r) => r.ban === ban);
        let plan = null;
        if (restore) {
          // 자기 반 교실이 이 칸들 안에 있으면 그리로
          const want = new Map(list.map((x) => [x, homeIdx(x.ban)]));
          if (list.every((x) => pos.includes(want.get(x))) && new Set(want.values()).size === list.length) plan = want;
        } else {
          // 규칙: 어느 반도 자기 반 교실에 걸리지 않음(반드시). 그 안에서 좌석이 모자라지 않는 배정을 찾고,
          // 그런 배정이 없으면 모자라는 좌석이 가장 적은 배정을 고른다 (반이 2개뿐이면 맞바꿈)
          let bestOver = Infinity;
          for (let t = 0; t < 3000 && bestOver > 0; t++) {
            const to = pos.slice();
            for (let k = to.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [to[k], to[j]] = [to[j], to[k]]; }
            const p = new Map(list.map((x, k) => [x, to[k]]));
            if (!list.every((x) => state.rooms[p.get(x)].ban !== x.ban)) continue;
            const over = list.reduce((s2, x) => s2 + Math.max(0, x.n - cap(p.get(x))), 0);
            if (over < bestOver) { bestOver = over; plan = p; }
          }
          if (plan && bestOver > 0) short.push(slot.title + ' ' + bestOver + '명');
        }
        if (!plan) continue;
        const next = cells.slice();
        for (const [x, to] of plan) next[to] = val.get(x.i);
        if (next.join('') === cells.join('')) continue;
        state.placement[slot.key] = next;
        delete state.moves[slot.key];
        rebalance(slot.key);
        changed++;
      }
      // 배치를 확정해 두었으면 응시현황(좌석)을 새 배치로 다시 만듦 (좌석 지정 방식은 그대로)
      if (changed && state.confirmed.placement) {
        cache.clear();
        const res = C.buildSeating(state, S.students(), state.options.waitMode);
        if (!res.errors.length) {
          state.seating = res.seating; state.notices = res.notices;
          if (state.seatMethod === 'random') C.assignSeatsRandom(state.seating); else C.assignSeatsInOrder(state.seating);
        }
      }
      commit();
      S.lastRotateShort = short;
      return changed;
    },

    // ------------------------------------------------ 8. 응시현황
    seatsInOrder() { C.assignSeatsInOrder(state.seating); state.seatMethod = 'order'; commit(); },
    seatsRandom() { C.assignSeatsRandom(state.seating); state.seatMethod = 'random'; commit(); },
    confirmSeats() {
      const errs = C.validateSeating(state.seating, S.students(), S.slots(), state.rooms);
      if (errs.length) return errs;
      state.confirmed.seats = true; commit(); return [];
    },
    unconfirmSeats(silent) { state.confirmed.seats = false; if (!silent) commit(); },

    // ------------------------------------------------ 기타
    set(field, v) { state[field] = v; commit(); },
    setOut(k, v) { state.out[k] = v; commit(); },
    /** 출력 설정을 모든 학년 작업 공간에 같이 적용 (첫 화면) */
    setOutAll(k, v) {
      for (const p of index.list) {
        if (p.id === index.current) continue;
        const x = readJSON(pKey(p.id));
        if (x) { x.out = { ...(x.out || {}), [k]: v }; writeJSON(pKey(p.id), x); }
      }
      state.out[k] = v; commit();
    },
    defaultSlipNote: DEFAULT_SLIP_NOTE,
    /** 분반 이름 표기 (출력 설정 secLabel): 1반 | 편성현황 그대로 | 가나다 | ABC | 안 씀 */
    secName(x) {
      if (!x) return '';
      const m = state.out.secLabel, i = x.index || 1;
      if (m === 'none') return '';
      if (m === 'neis') return C.roomLabel(x.room);
      if (m === 'ganada') return ('가나다라마바사아자차카타파하'[i - 1] || i) + '반';
      if (m === 'abc') return (i <= 26 ? String.fromCharCode(64 + i) : i) + '반';
      return `${i}반`;
    },
    /** 학생 배치 교시 잠금 켜기/끄기 */
    toggleLock(slotKey) { const l = new Set(state.plLocks); if (l.has(slotKey)) l.delete(slotKey); else l.add(slotKey); state.plLocks = [...l]; commit(); },
    isLocked: (slotKey) => state.plLocks.includes(slotKey),
    setAllLocks(on) { state.plLocks = on ? S.slots().map((x) => x.key) : []; commit(); },
    /** 화면 색 테마 (모든 학년 공통): navy 남색 | green 초록 | plum 자주 */
    theme: () => index.theme || 'navy',
    setTheme(v) { index.theme = v; writeJSON(INDEX_KEY, index); commit(); },
    setSubjectCode(s, v) { state.subjectCodes[s] = v; commit(); },
    resetAll() { state = blank(); commit(); },
    // ------------------------------------------------ 위탁학생
    // 학번 + 이름으로 기억한다(모든 학년·시험 공통). 다음 시험에 편성 파일을 새로 불러와도 다시 표시된다.
    industryList: () => (Array.isArray(index.industry) ? index.industry : []),
    /** 위탁학생 기능은 3학년 작업에서만 쓴다 (1·2학년에는 위탁학생이 없음) */
    industryEnabled: () => S.currentGrade() === 3,
    industryNo: (x) => C.studentNo(x.grade || S.currentGrade(), x.ban, x.num),
    isIndustry(x) {
      if (!x || !S.industryEnabled()) return false;
      const no = S.industryNo(x);
      return S.industryList().some((y) => y.no === no && y.name === x.name);
    },
    setIndustry(x, on) {
      const no = S.industryNo(x);
      const list = S.industryList().filter((y) => !(y.no === no && y.name === x.name));
      if (on) list.push({ no, name: x.name });
      index.industry = list; writeJSON(INDEX_KEY, index); commit();
    },
    /** 평가 과목이 있는 위탁학생 (반·번호 순) */
    industryStudents: () => S.students().filter((x) => S.isIndustry(x)),
    industryContact: (key) => (state.industryContact || {})[key] || null,
    setIndustryContact(key, on) {
      state.industryContact = { ...(state.industryContact || {}) };
      if (on) state.industryContact[key] = { at: Date.now() }; else delete state.industryContact[key];
      commit();
    },
    industryUncontacted: () => S.industryStudents().filter((x) => !S.industryContact(x.key)),
    /** 수동 저장: 지금 상태를 기록으로 남긴다 */
    saveManual: () => autoBackup('수동 저장', 'manual'),
    /**
     * 작업 공간 하나를 비운다 (목록·이름은 그대로). 열려 있는 작업이면 화면도 바로 비운다.
     * keep: 별도 고사실 학생 지정과 위탁학생 명단은 남긴다 (편성현황을 다시 불러오면 그대로 표시)
     * keep 이 아니면 별도 고사실 지정을 지우고, 3학년이면 위탁학생 명단도 지운다
     */
    resetProject(id, { keep = false } = {}) {
      const p = index.list.find((x) => x.id === id); if (!p) return;
      const old = id === index.current ? state : readJSON(pKey(id));
      const n = blank();
      if (keep && old && old.special) n.special = { rooms: old.special.rooms || n.special.rooms, students: old.special.students || {} };
      if (!keep) { const g3 = S.projectOfGrade(3); if (g3 && g3.id === id) index.industry = []; }
      if (id === index.current) { state = n; undoStack = []; redoStack = []; }
      else writeJSON(pKey(id), n);
      p.fileName = '';
      writeJSON(INDEX_KEY, index);
      commit();
    },
    /** 모든 작업 공간을 비운다. 학년 이름·학교 이름·저장 폴더·화면 설정은 남긴다. keep 은 resetProject 와 같음 */
    resetEverything({ keep = false } = {}) {
      const ids = index.list.map((p) => p.id);
      for (const id of ids) S.resetProject(id, { keep });
      if (!keep) index.industry = [];
      writeJSON(INDEX_KEY, index);
      commit();
    },
    /** 작업 공간 하나의 저장 내용(JSON 글자). 자료가 없으면 '' */
    projectJSON(id) {
      const x = id === index.current ? state : readJSON(pKey(id));
      return x && x.rows && x.rows.length ? JSON.stringify(x) : '';
    },
    /** 현재 작업 공간을 지우고 목록에서도 삭제 */
    deleteCurrentProject() { S.deleteProject(index.current); },
    exportJSON() { return JSON.stringify(state); },
    // ------------------------------------------------ 모든 학년 한 파일 (다른 선생님께 넘기기)
    /** 자료가 있는 모든 학년 작업 + 학교 이름·위탁학생·띄우기 고정을 한 파일(JSON 글자)로 */
    exportAll() {
      flush();
      const projects = index.list.map((p) => ({ name: p.name, fileName: p.fileName || '', state: p.id === index.current ? state : readJSON(pKey(p.id)) }))
        .filter((x) => x.state && x.state.rows && x.state.rows.length);
      return JSON.stringify({ kind: 'exam-scheduler-all', v: 1, savedAt: new Date().toISOString(), school: index.school || '', industry: index.industry || [], gapFix: index.gapFix || {}, saveFolder: index.saveFolder, projects });
    },
    /** 모든 학년 파일인가 */
    isAllFile(text) { try { const o = JSON.parse(text); return !!(o && o.kind === 'exam-scheduler-all' && Array.isArray(o.projects)); } catch (e) { return false; } },
    /** 모든 학년 파일 불러오기: 같은 이름(1학년 등) 작업 공간은 바꾸고 없으면 만든다. 학교 이름·위탁학생·띄우기 고정도 가져옴 → 불러온 학년 이름들 */
    importAll(text) {
      const o = JSON.parse(text);
      if (!o || o.kind !== 'exam-scheduler-all' || !Array.isArray(o.projects)) throw new Error('모든 학년 작업 파일이 아닙니다.');
      flush();
      const names = [];
      let first = null;
      for (const pr of o.projects) {
        if (!pr || !pr.state || !Array.isArray(pr.state.rows)) continue;
        let p = index.list.find((x) => x.name === pr.name);
        if (!p) { p = { id: newId(), name: pr.name || '작업' }; index.list.push(p); }
        p.fileName = pr.fileName || pr.state.fileName || '';
        writeJSON(pKey(p.id), normalize(pr.state));
        names.push(p.name); if (!first) first = p.id;
      }
      if (o.school) index.school = o.school;
      if (Array.isArray(o.industry)) index.industry = o.industry;
      if (o.gapFix && typeof o.gapFix === 'object') index.gapFix = o.gapFix;
      if (typeof o.saveFolder === 'string') index.saveFolder = o.saveFolder;
      if (first && !names.includes((index.list.find((x) => x.id === index.current) || {}).name)) index.current = first;
      state = normalize(readJSON(pKey(index.current)) || blank()); undoStack = []; redoStack = [];
      writeJSON(INDEX_KEY, index);
      commit();
      return names;
    },
    /** 작업 파일(JSON 글자)의 학년 (모르면 0) */
    fileGrade(text) { try { const o = JSON.parse(text); return C.val(gradeName(o && o.rows)); } catch (e) { return 0; } },
    importJSON(text) {
      const obj = JSON.parse(text);
      if (!obj || obj.v !== 1 || !Array.isArray(obj.rows)) throw new Error('이 프로그램의 백업 파일이 아닙니다.');
      state = normalize(obj); autoName(); commit();
    },
  };

  /** 1일차 기준으로 2일차~마지막 일차를 휴일 제외하여 채우고, 기간 밖 날짜는 비운다 */
  function fillDates() {
    const n = state.examDays;
    if (state.dates[0]) C.nextSchoolDays(state.dates[0], n - 1, state.extraHolidays).forEach((d, k) => { state.dates[k + 1] = d; });
    for (let i = n; i < C.DAYS; i++) state.dates[i] = '';
  }

  /** 선택한 교시 수를 넘는 교시의 시간은 비운다 */
  function clearExtraPeriods() {
    for (const k of Object.keys(state.times)) if (Number(k.split('_')[1]) > state.periods) delete state.times[k];
  }

  // ------------------------------------------------ 실행 취소(Ctrl+Z) / 다시 실행(Ctrl+Y)
  // kind 'tt' = 고사시간표, 'pl' = 학생 배치. 확정되어 잠긴 단계는 되돌리지 않는다.
  let undoStack = [], redoStack = [];
  const BASIC_FIELDS = ['dates', 'times', 'examDays', 'periods', 'extraHolidays', 'rooms', 'classCap', 'title', 'seatCols', 'roomGaps'];
  const snap = (kind) => JSON.stringify(kind === 'tt' ? state.timetable : kind === 'bs' ? BASIC_FIELDS.map((k) => state[k]) : { p: state.placement, m: state.moves });
  const locked = (kind) => (kind === 'tt' ? state.confirmed.timetable : kind === 'bs' ? false : state.confirmed.placement);
  function remember(kind, label) {
    undoStack.push({ kind, label, data: snap(kind) });
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
  }
  function restore(from, to) {
    // 바뀐 것이 없는 기록(같은 자리에 놓기 등)은 건너뜀
    while (from.length && from[from.length - 1].data === snap(from[from.length - 1].kind)) from.pop();
    const e = from.pop();
    if (!e) return { empty: true };
    if (locked(e.kind)) { from.push(e); return { locked: e }; }
    to.push({ kind: e.kind, label: e.label, data: snap(e.kind) });
    if (e.kind === 'tt') state.timetable = JSON.parse(e.data);
    else if (e.kind === 'bs') { const d = JSON.parse(e.data); BASIC_FIELDS.forEach((k, i) => { state[k] = d[i]; }); }
    else { const d = JSON.parse(e.data); state.placement = d.p; state.moves = d.m || {}; }
    commit();
    return { done: e };
  }
  S.undo = () => restore(undoStack, redoStack);
  S.redo = () => restore(redoStack, undoStack);
  S.canUndo = () => undoStack.length > 0;

  /**
   * 고사실 배치가 바뀐 회차의 정원 맞추기: 정원을 넘는 인원을 같은 과목 시험실(자습실끼리)의 빈자리로 자동 이동.
   * 그 회차의 학생 이동 내역은 새로 계산한 것으로 바꾼다. → { moved, unresolved }
   */
  /** 잠근 칸에 지금 들어 있는 학생 key 목록 */
  function lockList(slot, i) {
    cache.clear();
    const r = S.roster(slot).rooms.get(i);
    return r ? r.list.map((s) => C.studentKey(s.ban, s.num)) : [];
  }
  function rebalance(slotKey, even = false) {
    const slot = C.placeSlots(state.timetable).find((x) => x.key === slotKey);
    if (!slot) return { moved: 0, unresolved: [] };
    cache.clear();
    // 잠근 칸의 학생 명단 (예전에 잠가 명단이 없으면 지금 명단을 기록)
    const L = S.cellLockSet(slotKey), lockedLists = {};
    state.cellLockLists = state.cellLockLists || {};
    for (const i of L) {
      const k = `${slotKey}|${i}`;
      if (!state.cellLockLists[k]) state.cellLockLists[k] = lockList(slot, i);
      lockedLists[i] = state.cellLockLists[k];
    }
    cache.clear();
    const ctx = { rooms: state.rooms, sbMap: C.subjectBanMap(state.subjectClasses), students: S.students(), idx: C.studentIndex(state.rows), waitMode: state.options.waitMode, locked: L, lockedLists, prevMoves: (state.moves || {})[slotKey] || {}, even };
    const r = C.balanceMoves(ctx, slot, S.cells(slotKey));
    if (r.moved) state.moves[slotKey] = r.moves; else delete state.moves[slotKey];
    return r;
  }
  /** [인원 맞추기] 자습 인원 합계를 먼저 맞추고(대기실 빈자리 채우기), 정원 초과 학생을 옮긴다 */
  S.rebalance = (slotKey) => {
    remember('pl', '정원 맞추기');
    const slot = C.placeSlots(state.timetable).find((x) => x.key === slotKey);
    let w = { added: 0, removed: 0, short: 0 };
    if (slot) {
      const info = S.slotInfo(slot), L = S.cellLockSet(slotKey);
      // 분반은 제자리에 두고(원반 유지) 자습 인원만 맞춘 뒤, 넘치는 학생만 같은 과목의 가까운 교실로 옮김
      w = C.fitWaits(S.cells(slotKey), state.rooms, info, true, L); state.placement[slotKey] = w.cells;
    }
    const r = rebalance(slotKey, true); // 버튼으로 누를 때는 자습실 인원도 골고루
    commit();
    return { ...r, waitAdded: w.added, waitRemoved: w.removed, waitShort: w.short };
  };

  function cleanTT() { for (const k of Object.keys(state.timetable)) if (!state.timetable[k].length) delete state.timetable[k]; }

  load();
  window.Store = S;
  // 자동 저장: 바뀐 내용이 있으면 2분마다 기록을 남긴다. 창을 숨기거나 닫을 때도 남긴다
  function autoTick(force) {
    if (!dirty || fileStore || !S.autoSaveOn() || !state.rows.length) return;
    if (!force && Date.now() - lastAutoAt < AUTO_EVERY) return;
    dirty = false; lastAutoAt = Date.now();
    autoBackup('자동 저장', 'auto');
  }
  if (typeof document !== 'undefined' && typeof setInterval === 'function') {
    setInterval(() => autoTick(false), 20000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoTick(true); });
  }
})();
