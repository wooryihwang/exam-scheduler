/* 10. 인쇄 및 출력물: 화면 미리보기와 인쇄용 페이지를 같은 마크업으로 만든다 */
(function () {
  'use strict';
  const C = window.Core, S = window.Store, h = U.esc;
  const st = () => S.state;
  const { stepHead, needFirst } = Views.helpers;

  const TABS = [
    ['all', '10-1 전체 시간표'],
    ['room', '10-2 고사실 응시현황'],
    ['roomtt', '10-3 고사실 시간표'],
    ['seat', '10-4 좌석 배치표'],
    ['class', '10-5 학급별 시간표'],
    ['student', '10-6 학생별 시간표'],
    ['label', '10-7 봉투 라벨'],
    ['sp', '10-8 별도 수험생'],
    ['ind', '10-9 위탁학생'],
    ['rot', '10-10 학급 교체 편성표'],
    ['ops', '10-11 시간 운영표'],
  ];
  /** 보이는 출력물 탭: 10-9 위탁학생은 3학년 작업에서만 */
  // 보이는 탭만 10-1, 10-2 … 차례로 번호를 다시 붙임 (1·2학년은 위탁학생 탭이 없어 학급 교체 편성표가 10-9)
  const tabs = () => TABS.filter(([k]) => k !== 'ind' || S.industryEnabled()).map(([k, l], i) => [k, l.replace(/^10-\d+/, `10-${i + 1}`)]);
  const ui = { tab: 'all', slot: '', room: '', ban: '', day: '', student: '', lbl: 0 };

  // ---------------------------------------------------------------- 데이터 도우미
  /** 출력용 응시현황 (확정 응시현황 + 8. 별도 고사실 지정) */
  const seatAll = () => S.finalSeating();
  /** 고사실 정보: 일반 고사실 또는 별도실(번호 SPECIAL_BASE 이상) */
  const roomAt = (i) => (i >= S.SPECIAL_BASE ? S.specialRoom(i - S.SPECIAL_BASE + 1) : st().rooms[i]);
  /** '08:50 ~ 9:40' 에 추가 시간(분)을 더한 종료 시각 */
  const endWithExtra = (t, extra) => {
    const m = String(t || '').replace(/\s/g, '').match(/^(\d{1,2}):(\d{2})~(\d{1,2}):(\d{2})$/);
    if (!m || !extra) return '';
    const e = +m[3] * 60 + +m[4] + extra;
    return `${m[1]}:${m[2]} ~ ${Math.floor(e / 60)}:${String(e % 60).padStart(2, '0')}`;
  };
  /** 별도실의 그 교시 추가 시간: 학생마다 다를 수 있음 → { max, same } */
  const roomExtra = (slotKey, i) => {
    if (i < S.SPECIAL_BASE) return { max: 0, same: true };
    const ex = seatAll().filter((r) => r.slot === slotKey && r.roomIndex === i).map((r) => Number(r.extra) || 0);
    return { max: Math.max(0, ...ex), same: new Set(ex).size <= 1 };
  };
  const extraNote = (slot, i) => {
    const e = roomExtra(slot.key, i);
    if (!e.max) return '';
    return ` <b class="p-extra">${e.same ? `추가 ${e.max}분` : `학생별 추가 시간 (최대 ${e.max}분)`} → ${h(endWithExtra(slotTime(slot), e.max))}</b>`;
  };
  const extraTag = (r) => (r.special && r.extra ? ` +${r.extra}분` : '');
  const slotTime = (slot) => st().times[slot.key] || '';
  const slotDate = (slot) => st().dates[slot.day - 1] || '';
  const usedRooms = () => {
    const used = new Set(seatAll().map((r) => r.roomIndex));
    const sp = [...used].filter((i) => i >= S.SPECIAL_BASE).sort((a, b) => a - b).map((i) => ({ ...roomAt(i), i }));
    return st().rooms.map((r, i) => ({ ...r, i })).filter((r) => used.has(r.i)).concat(sp);
  };
  /** 회차·고사실 칸 정보: {kind:'exam'|'wait'|'', subject, count, classRoom, ban} */
  /** 고사실 칸 정보. 인원은 응시현황(학생 이동 반영)에서 센다 */
  function cellOf(slot, i) {
    const here = seatAll().filter((r) => r.slot === slot.key && r.roomIndex === i);
    const real = here.length;
    if (i >= S.SPECIAL_BASE) {
      // 별도실: 여러 과목 학생이 함께 볼 수 있음
      if (!real) return { kind: '' };
      const subs = [...new Set(here.map((r) => r.subject))];
      return { kind: 'exam', subject: subs.map(C.onlySubject).join(', '), subjects: subs, count: real, classRoom: '별도실', label: roomAt(i).name, special: true };
    }
    const c = C.parseCell(S.cells(slot.key)[i]);
    if (c.type === 'exam') { const x = S.sbMap().get(c.key); return { kind: 'exam', subject: x.subject, count: real, classRoom: x.room, label: S.secName(x) }; }
    if (c.type === 'more') return { kind: 'exam', subject: c.subject, count: real, classRoom: '추가 고사장', label: '추가 고사장' };
    if (c.type === 'home') return { kind: 'exam', subject: c.subject, count: real, classRoom: `${c.ban} 학급`, label: `${c.ban} 학급` };
    if (c.type === 'wait') return { kind: 'wait', subject: '미응시', count: real };
    return { kind: '' };
  }
  const roster = (slotKey, i) => seatAll().filter((r) => r.slot === slotKey && r.roomIndex === i).sort((a, b) => a.seat - b.seat || a.order - b.order);
  const byStudent = () => {
    const m = new Map();
    seatAll().forEach((r) => m.set(`${C.studentKey(r.ban, r.num)}|${r.slot}`, r));
    return m;
  };
  const examDays = () => [...new Set(S.slots().map((s) => s.day))];
  const examPeriods = () => [...new Set(S.slots().map((s) => s.period))].sort((a, b) => a - b);
  /** 첫 칸(머리 칸)들은 정한 너비, 나머지 n칸은 남은 너비를 똑같이 나누는 colgroup */
  const eqCols = (heads, n) => {
    const used = heads.reduce((t, w) => t + w, 0), each = ((100 - used) / Math.max(1, n)).toFixed(3);
    return `<colgroup>${heads.map((w) => `<col style="width:${w}%">`).join('')}${Array.from({ length: n }, () => `<col style="width:${each}%">`).join('')}</colgroup>`;
  };
  /** 응시현황 줄·학생이 위탁학생인가 */
  const isInd = (r) => S.isIndustry({ grade: r.grade, ban: r.ban, num: r.num, name: r.name });
  const IND_MARK = '<span class="ind-mark">위탁학생</span>';
  const schoolLine = () => (S.school() ? `<div class="p-school">${h(S.school())}</div>` : '');
  /** 4칸 정보표 (머리글 한 줄 + 값 한 줄). emph: 붉게 강조할 칸 번호 */
  const infoTbl = (items, emph = [], cls = '') => `<table class="ptbl seat-info info4 ${cls}"><thead><tr>${items.map(([k]) => `<th>${k}</th>`).join('')}</tr></thead><tbody><tr>${items.map(([, v], i) => `<td class="${emph.includes(i) ? 'acc' : ''}">${v}</td>`).join('')}</tr></tbody></table>`;
  /** 쪽 머리: 작은 시험 이름 → 큰 붉은 제목(+쪽 표시) → 부제 → 정보표. title/sub 는 이미 escape 된 HTML */
  const sheetHead = (title, sub = '', info = null, emph = [], pageLabel = '') => `<div class="seat-head">${schoolLine()}<div class="sh-sub">${h(S.title())}</div><div class="sh-title">${title}${pageLabel ? ` <span class="sh-page">${h(pageLabel)}</span>` : ''}</div>${sub ? `<div class="sh-line">${sub}</div>` : ''}</div>${info ? infoTbl(info, emph) : ''}`;
  const pageHead = (title, sub = '') => `<div class="p-head">${schoolLine()}<div class="p-title">${h(title)}</div>${sub ? `<div class="p-sub">${sub}</div>` : ''}</div>`;

  // ---------------------------------------------------------------- 9-1 전체 시간표 (MakeGradeTable)
  function pageAll() {
    const rooms = usedRooms(), slots = S.slots();
    let body = '', lastDay = 0, dayNo = 0;
    slots.forEach((slot) => {
      const sameDay = slots.filter((s) => s.day === slot.day).length;
      const cells = rooms.map((r) => cellOf(slot, r.i));
      // 고사실마다 한 칸 (합치지 않음): 시험실은 과목(학점) + 분반, 대기실은 '대기'
      const kindCls = (c) => (c.kind === 'exam' ? 'p-exam' : c.kind === 'wait' ? 'p-wait' : 'p-none');
      const label = (c) => (c.kind === 'exam' ? `<span class="p-subj">${h(c.special ? c.subject : c.subject)}</span>${c.label && !c.special ? ` <span class="p-sec">${h(c.label)}</span>` : ''}` : c.kind === 'wait' ? '대기' : '·');
      const total = cells.reduce((t, c) => t + (c.kind === 'exam' ? c.count : 0), 0);
      const newDay = slot.day !== lastDay;
      if (newDay) dayNo++;
      const dayCls = `${dayNo % 2 ? 'day-odd' : 'day-even'}${newDay && dayNo > 1 ? ' day-start' : ''}`;
      const dayCell = newDay ? `<td class="p-date" rowspan="${sameDay * 2}">${h(U.fmtDateShort(slotDate(slot)) || slot.day + '일차')}</td>` : '';
      lastDay = slot.day;
      body += `<tr class="r1 ${dayCls}">${dayCell}<td class="p-gyosi">${slot.period}교시<small>(${C.minutesOf(slotTime(slot))})</small></td>${cells.map((c, k) => `<td class="${kindCls(c)} ${rooms[k].i >= S.SPECIAL_BASE ? 'p-sp' : ''}">${label(c)}</td>`).join('')}<td rowspan="2" class="p-total">${total}</td></tr>
        <tr class="r2 ${dayCls.replace(' day-start', '')}"><td class="p-time">${h(slotTime(slot).replace(/\s/g, ''))}</td>${cells.map((c, k) => `<td class="p-cnt ${kindCls(c)} ${rooms[k].i >= S.SPECIAL_BASE ? 'p-sp' : ''}">${c.count || '·'}</td>`).join('')}</tr>`;
    });
    const size = slots.length > 11 ? 'all-s' : slots.length > 8 ? 'all-m' : 'all-l';
    return `<div class="page landscape fill allpage ${size} ${st().out.paper === 'B4' ? 'b4' : ''}" data-sheet="전체 시간표"><div class="seat-head">${schoolLine()}<div class="sh-sub">${h(S.title())}</div><div class="sh-title">시험시간표</div><div class="sh-note">위 칸: 시험 과목·분반 · 아래 칸: 고사실 인원 (진한 칸 = 시험실, 연한 칸 대기 = 미응시 학생 자습)${rooms.some((r) => r.i >= S.SPECIAL_BASE) ? ' · 연한 갈색 칸: 별도실' : ''}</div></div>
      <table class="ptbl all fill-main"><colgroup><col class="c-date"><col class="c-gubun">${rooms.map(() => `<col style="width:${(76 / Math.max(1, rooms.length)).toFixed(3)}%">`).join('')}<col class="c-total"></colgroup><thead><tr><th>날짜</th><th>구분</th>${rooms.map((r) => `<th class="${r.i >= S.SPECIAL_BASE ? 'p-sp' : ''}">${h(r.name)}</th>`).join('')}<th>응시계</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- 10-10 학급 교체 편성표 (학교 인쇄물 모양)
  const ROT_BG = ['#cfe1f6', '#d3efdd', '#fbd9cf', '#e3dcf3', '#f8d5e0', '#cdebe5', '#fbe3bf', '#e4ecd1', '#dfe6ee', '#f2dccc', '#d9e9f7', '#efe0f2'];
  const ROT_INK = ['#24508f', '#1f7a4a', '#a0442b', '#5a4494', '#a3325c', '#17766b', '#a05c00', '#4d6a1f', '#3d5a7a', '#8a4b22', '#2f6290', '#7a3d86'];
  function pageRotation() {
    const g = S.currentGrade();
    const crs = st().rooms.map((r, i) => ({ ...r, i })).filter((r) => C.isClassRoom(r));
    const slots = S.rotationSlots();
    if (!slots.length) return '<div class="empty"><p>반 전체가 한 교실에서 시험 보는 교시가 없습니다. (학급 교체는 반 전체가 시험 보는 과목에 씁니다)</p></div>';
    const no = (ban) => C.val(ban);
    const colorOf = (ban) => { const k = crs.findIndex((r) => r.ban === ban); return k < 0 ? null : { bg: ROT_BG[k % ROT_BG.length], ink: ROT_INK[k % ROT_INK.length] }; };
    const classLbl = (ban) => (g ? `${g}-${no(ban)}반` : ban);
    const roomLbl = (r) => `${r.name} 교실`;
    const cellCss = (ban) => { const c = colorOf(ban); return c ? ` style="background:${c.bg};color:${c.ink}"` : ''; };
    const all = seatAll();
    const byDay = new Map(); slots.forEach((sl) => { if (!byDay.has(sl.day)) byDay.set(sl.day, []); byDay.get(sl.day).push(sl); });
    const dayCls = (d) => ([...byDay.keys()].indexOf(d) % 2 ? 'rt-day2' : 'rt-day1');
    const head = (cols) => `<tr><th class="rt-date">날짜</th><th class="rt-per">교시</th><th class="rt-time">시간</th><th class="rt-subj">과목</th>${cols}</tr>`;
    const rowsOf = (cellFn) => [...byDay].map(([d, list]) => list.map((sl, k) => {
      const subj = sl.subjects.map(C.onlySubject).join(', ');
      return `<tr data-day="${d}">${k === 0 ? `<td class="rt-date ${dayCls(d)}" rowspan="${list.length}">${h(U.fmtDateShort(slotDate(sl)) || d + '일차')}</td>` : ''}<td class="rt-per">${sl.period}교시</td><td class="rt-time">${h(slotTime(sl).replace(/\s/g, ''))}</td><td class="rt-subj">${h(subj)}</td>${cellFn(sl)}</tr>`;
    }).join('')).join('');
    // ① 반별 응시 교실: 그 반이 시험 보는 교실
    const t1 = rowsOf((sl) => crs.map((cr) => {
      const mine = all.filter((x) => x.slot === sl.key && x.ban === cr.ban && x.roomIndex < S.SPECIAL_BASE);
      const exam = [...new Set(mine.filter((x) => x.subject !== '미응시').map((x) => x.roomIndex))];
      if (!exam.length) return '<td class="rt-wait">대기</td>';
      const rs = exam.map((i) => st().rooms[i]);
      return `<td class="rt-cell"${rs.length === 1 ? cellCss(rs[0].ban) : ''}>${rs.map((r) => h(roomLbl(r))).join('<br>')}</td>`;
    }).join(''));
    // ② 교실별 응시 학급: 그 교실에서 시험 보는 반
    const t2 = rowsOf((sl) => crs.map((cr) => {
      const here = all.filter((x) => x.slot === sl.key && x.roomIndex === cr.i);
      if (!here.length) return '<td class="rt-wait">·</td>';
      const ex = here.filter((x) => x.subject !== '미응시');
      if (!ex.length) return '<td class="rt-wait">대기(자습)</td>';
      const bans = [...new Set(ex.map((x) => x.ban))];
      return `<td class="rt-cell"${bans.length === 1 ? cellCss(bans[0]) : ''}>${bans.map((b) => h(classLbl(b))).join(' · ')}</td>`;
    }).join(''));
    const colg = `<colgroup><col style="width:9%"><col style="width:6%"><col style="width:10%"><col style="width:14%">${crs.map(() => `<col style="width:${(61 / crs.length).toFixed(2)}%">`).join('')}</colgroup>`;
    return `<div class="page landscape fill rotpage ${slots.length > 8 ? 'dense' : ''}" data-sheet="학급 교체 편성표">
      <div class="rt-top">${h(S.title())}</div>
      <div class="rt-title">학급 교체 편성표</div>
      <div class="rt-cap">① 반별 응시 교실 (학생 안내용) — 각 칸: 해당 반이 시험 보는 교실</div>
      <table class="rt-tbl">${colg}<thead>${head(crs.map((r) => `<th>${h(classLbl(r.ban))}</th>`).join(''))}</thead><tbody>${t1}</tbody></table>
      <div class="rt-cap">② 교실별 응시 학급 (감독 교사용) — 각 칸: 해당 교실에서 시험 보는 반</div>
      <table class="rt-tbl">${colg}<thead>${head(crs.map((r) => `<th>${h(roomLbl(r))}</th>`).join(''))}</thead><tbody>${t2}</tbody></table>
      ${S.school() ? `<div class="rt-school">${h(S.school())}</div>` : ''}
    </div>`;
  }

  /** 섞을 날 (null = 모든 날). 시간표가 바뀌어 그날이 없어지면 모든 날로 */
  function rotDay() {
    const days = [...new Set(S.rotationSlots().map((x) => x.day))];
    return ui.rotDay != null && days.includes(ui.rotDay) ? ui.rotDay : null;
  }
  function rotDayLabel(d) {
    const sl = S.rotationSlots().find((x) => x.day === d);
    return (sl && U.fmtDateShort(slotDate(sl))) || `${d}일차`;
  }
  /** 학급 교체 편성표의 칸들: 표마다 [{el, html, style}] (위에서 아래, 왼쪽에서 오른쪽 순) */
  function rotCells() {
    if (typeof document === 'undefined') return [];
    return [...document.querySelectorAll('.preview .rotpage .rt-tbl')].map((t) => [...t.querySelectorAll('tbody td.rt-cell, tbody td.rt-wait')].map((el) => ({ el, html: el.innerHTML, style: el.getAttribute('style') || '', cls: el.className })));
  }
  /**
   * [이 학년 섞기] 뒤: 칸마다 예전 값을 잠깐 보여 준 뒤 첫날 첫 칸부터 차례로 빙글 돌며 새 값으로 바뀐다.
   * 한 쪽 전체가 약 3초. (학교 PC는 윈도우 애니메이션 효과를 꺼 둔 경우가 많아, 그 설정과 상관없이 보여 줌)
   */
  function flipRotCells(before, day = null) {
    const after = rotCells();
    if (!after.length || after.length !== before.length || !Element.prototype.animate) return Promise.resolve();
    const TOTAL = 3000, FLIP = 420;
    const jobs = [];
    after.forEach((cells, t) => {
      const old = before[t];
      if (!old || old.length !== cells.length) return;
      // 한 쪽 전체(모든 날)가 3초 걸리는 빠르기로, 섞은 날의 칸만 차례로
      const step = cells.length > 1 ? (TOTAL - FLIP) / (cells.length - 1) : 0;
      let order = 0;
      cells.forEach((c, k) => {
        if (day != null && Number(c.el.parentElement && c.el.parentElement.dataset.day) !== day) return;
        const neu = { html: c.html, style: c.style, cls: c.cls };
        const o = old[k];
        // 예전 값으로 되돌려 두었다가 차례가 되면 뒤집으며 새 값으로
        c.el.innerHTML = o.html; c.el.className = o.cls + ' rt-flip'; if (o.style) c.el.setAttribute('style', o.style); else c.el.removeAttribute('style');
        const delay = Math.round(order++ * step);
        jobs.push(new Promise((done) => {
          const a = c.el.animate([{ transform: 'perspective(400px) rotateX(0deg)' }, { transform: 'perspective(400px) rotateX(90deg)' }], { duration: FLIP / 2, delay, easing: 'ease-in', fill: 'forwards' });
          a.onfinish = () => {
            if (!c.el.isConnected) return done();
            c.el.innerHTML = neu.html; c.el.className = neu.cls + ' rt-flip rt-flash'; if (neu.style) c.el.setAttribute('style', neu.style); else c.el.removeAttribute('style');
            const b = c.el.animate([{ transform: 'perspective(400px) rotateX(-90deg)' }, { transform: 'perspective(400px) rotateX(0deg)' }], { duration: FLIP / 2, easing: 'ease-out' });
            b.onfinish = () => { a.cancel(); c.el.className = neu.cls; done(); };
            b.oncancel = () => { c.el.className = neu.cls; done(); };
          };
          a.oncancel = () => done();
        }));
      });
    });
    return Promise.all(jobs);
  }

  // ---------------------------------------------------------------- 10-11 시간 운영표 (학교 게시물 모양)
  const OPS_COLORS = [['#2f6fb0', '#9fd3ec', '#2b64a8'], ['#6b4c9a', '#d6c9ec', '#7a2f86'], ['#cc3b3b', '#f6c3a9', '#d23b3b'], ['#2f855a', '#bfe5c9', '#2f855a'], ['#b7791f', '#f6dfaa', '#b7791f']];
  function pageOps() {
    const parse = (t) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/); return m ? [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]] : null; };
    const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    const ps = [];
    for (let p = 1; p <= st().periods; p++) { const t = parse(st().times[C.slotKey(1, p)]); if (t) ps.push({ p, s: t[0], e: t[1], bell: t[0] - 10 }); }
    if (!ps.length) return '<div class="empty"><p>2. 기초정보에 1일차 교시 시간을 넣으면 시간 운영표가 만들어집니다.</p></div>';
    // 눌러서 고칠 수 있는 칸: 고사 준비 시간·예비종 시간·비고 (학년마다 저장, 비우면 기본값)
    const ov = st().out.ops || {};
    const val = (key, def) => (ov[key] != null && ov[key] !== '' ? ov[key] : def);
    const ed = (key, def, one) => `<span class="op-ed" contenteditable="true" spellcheck="false" data-ops="${key}" data-def="${h(def)}"${one ? ' data-one="1"' : ''} title="눌러서 고칠 수 있습니다">${h(val(key, def)).replace(/\n/g, '<br>')}</span>`;
    const hm = (t) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
    ps.forEach((x) => { const b = hm(ov['bell' + x.p]); if (b != null) x.bell = b; });
    const b1 = ps[0].bell;
    const span = (a, b) => `${fmt(a)} ~ ${fmt(b)}`;
    const time = (a, b) => `${fmt(a)} <span class="op-tilde">~</span> ${fmt(b)}`;
    let rows = `<tr class="op-prep"><td class="op-k" colspan="2" rowspan="2">고사 준비</td><td class="op-t op-red">${ed('prep1', span(b1 - 30, b1 - 20), true)}</td><td class="op-n op-red">${ed('prep1n', '개인사물 이동\n학습자료 복도\n(담임)')}</td></tr>
      <tr class="op-prep"><td class="op-t op-red">${ed('prep2', span(b1 - 20, b1 - 10), true)}</td><td class="op-n op-red">${ed('prep2n', '금속탐지기\n전수 검사\n(부담임)')}</td></tr>`;
    ps.forEach((x, k) => {
      const [bar, band, ink] = OPS_COLORS[k % OPS_COLORS.length];
      rows += `<tr class="op-bell"><td class="op-no" rowspan="2" style="background:${bar}">${x.p}</td><td class="op-lbl" style="background:${band}">예비종</td><td class="op-t op-big" style="background:${band}">${ed('bell' + x.p, fmt(x.s - 10), true)}</td><td class="op-n" style="background:${band}">${ed('bell' + x.p + 'n', '학 생 착 석\n감독관 입실\n필기구 배부')}</td></tr>
        <tr class="op-exam"><td class="op-lbl op-ex" style="color:${ink}">시험</td><td class="op-t op-huge" style="color:${ink}">${time(x.s, x.e)}</td><td class="op-n">${ed('ex' + x.p + 'n', '')}</td></tr>`;
      const nx = ps[k + 1];
      if (nx) rows += `<tr class="op-break"><td class="op-k2" colspan="2">쉬는 시간</td><td class="op-t">${time(x.e, nx.bell)}</td><td class="op-n">${ed('br' + x.p + 'n', '교실 이동')}</td></tr>`;
    });
    const diff = [...new Set(S.slots().map((sl) => sl.day))].some((d) => ps.some((x) => String(st().times[C.slotKey(d, x.p)] || '').replace(/\s/g, '') !== String(st().times[C.slotKey(1, x.p)] || '').replace(/\s/g, '')));
    return `<div class="page fill opspage" data-sheet="시간 운영표">
      <div class="op-title"><span>${h(S.school() || '')} 정기고사 시간 운영</span></div>
      <table class="op-tbl"><colgroup><col style="width:7%"><col style="width:17%"><col style="width:46%"><col style="width:30%"></colgroup>
        <thead><tr><th colspan="2">교 시</th><th>시 험 시 간</th><th>비 고</th></tr></thead>
        <tbody>${rows}</tbody></table>
      ${diff ? '<p class="p-note">※ 날마다 교시 시간이 다르면 1일차 시간 기준입니다.</p>' : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- 9-2 고사실 응시현황표
  function pageRoom(slot, i) {
    const room = roomAt(i), c = cellOf(slot, i), list = roster(slot.key, i);
    const isWait = c.kind === 'wait';
    const perCol = 20, perPage = 40;
    const pages = [];
    for (let p = 0; p < Math.max(1, Math.ceil(list.length / perPage)); p++) pages.push(list.slice(p * perPage, (p + 1) * perPage));
    return pages.map((chunk, pi) => {
      const sp = !!c.special;
      const col = (arr, off) => `<table class="ptbl roster roster2"><thead><tr><th>연번</th><th>학번</th><th>성명</th>${sp ? '<th>과목</th><th>추가 시간</th>' : ''}<th>좌석</th><th>비고</th></tr></thead><tbody>${Array.from({ length: perCol }, (_, k) => {
        const r = arr[k];
        const ext = (x) => (x.extra ? `+${x.extra}분 <small>(~${h(endWithExtra(slotTime(slot), x.extra).split('~')[1] || '')})</small>` : '-');
        const g5 = (k + 1) % 5 === 0 ? 'g5' : '';
        return r ? `<tr class="${g5}"><td class="no">${pi * perPage + off + k + 1}</td><td>${C.studentNo(r.grade, r.ban, r.num)}</td><td class="nm">${h(r.name)}</td>${sp ? `<td>${h(C.onlySubject(r.subject))}</td><td>${ext(r)}</td>` : ''}<td class="seat"><span class="acc">${r.seat ?? ''}</span></td><td class="memo">${isInd(r) ? IND_MARK : ''}</td></tr>` : `<tr class="blank ${g5}"><td class="no">&nbsp;</td><td></td><td></td>${sp ? '<td></td><td></td>' : ''}<td></td><td></td></tr>`;
      }).join('')}</tbody></table>`;
      const subj = isWait ? '대기(자습)' : (c.subject || '');
      return `<div class="page fill roompage" data-sheet="${h(`${slot.day}일${slot.period}교시 ${room.name}${pi ? ` (${pi + 1})` : ''}`)}">
        <div class="seat-head">${schoolLine()}<div class="sh-sub">${h(S.title())}</div><div class="sh-title">${isWait ? '대기실 인원현황표' : '고사실 응시현황표'}</div><div class="sh-line">${h(room.name)} · ${slot.period}교시 · ${h(subj)}${pi ? ` · (${pi + 1}쪽)` : ''}</div></div>
        <table class="ptbl seat-info"><thead><tr><th>시행일</th><th>교시</th><th>고사실</th><th>과목(단위)</th><th>${isWait ? '인원' : '응시인원'}</th></tr></thead>
        <tbody><tr><td>${h(U.fmtDate(slotDate(slot)))}</td><td>${slot.period}교시${extraNote(slot, i)}<small class="tm">${h(slotTime(slot))}</small></td><td class="acc">${h(room.name)}</td><td>${h(subj)}${!isWait && c.classRoom ? `<small class="tm">${h(C.roomLabel(c.classRoom))}</small>` : ''}</td><td class="acc">${list.length}명</td></tr></tbody></table>
        <div class="two-col fill-main">${col(chunk.slice(0, perCol), 0)}${col(chunk.slice(perCol), perCol)}</div>
        <div class="sign">감독교사 &nbsp; 정: ____________ (인) &nbsp;&nbsp; 부: ____________ (인)</div></div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- 9-3 고사실별 시험시간표
  function pageRoomTT(i) {
    const room = roomAt(i), days = examDays(), periods = examPeriods(), slots = S.slots();
    const classSize = room.ban ? S.students().filter((x) => x.ban === room.ban).length : 0;
    const k = periods.length >= 5 ? 'k5' : periods.length === 4 ? 'k4' : '';
    const cellAt = (d, p) => {
      const slot = slots.find((x) => x.day === d && x.period === p);
      if (!slot) return room.ban && C.isClassRoom(room) ? { subject: '자습', count: classSize || '', time: (st().times[C.slotKey(d, p)] || '').replace(/\s/g, '') } : null;
      const c = cellOf(slot, i);
      if (c.kind === 'exam') return { subject: c.special ? c.subject : C.onlySubject(c.subject), count: c.count, time: slotTime(slot).replace(/\s/g, ''), extra: c.special ? roomExtra(slot.key, i) : null };
      if (c.kind === 'wait') return { subject: '대기실', count: c.count, time: slotTime(slot).replace(/\s/g, ''), wait: true };
      return null;
    };
    const rows = periods.map((p) => `<tr class="r-subj"><th class="p-period" rowspan="3">${p}교시</th><th class="p-gubun">과목</th>${days.map((d) => { const c = cellAt(d, p); return `<td class="subj ${c && (c.wait || c.subject === '자습') ? 'wait' : ''}">${c ? h(c.subject) : '-'}</td>`; }).join('')}</tr>
      <tr class="r-cnt"><th class="p-gubun">응시자수</th>${days.map((d) => { const c = cellAt(d, p); return `<td class="acc">${c && c.count !== '' && c.count != null ? `${c.count}명` : '-'}${c && c.extra && c.extra.max ? `<span class="sp-extra">${c.extra.same ? '' : '최대 '}+${c.extra.max}분</span>` : ''}</td>`; }).join('')}</tr>
      <tr class="r-time"><th class="p-gubun">시험시간</th>${days.map((d) => { const c = cellAt(d, p); return `<td class="time">${c && c.time ? h(c.time) : '-'}</td>`; }).join('')}</tr>`).join('');
    return `<div class="page landscape fill roomttpage ${k}" data-sheet="${h(room.name)}">
      ${sheetHead(`고사실 시험시간표 (${h(room.name)})`, '', [['고사실', h(room.name)], ['소속반', h(room.ban || '-')], ['시험 일수', `${days.length}일`], ['하루 교시', `${periods.length}교시`]], [0, 2])}
      <table class="ptbl roomtt2 fill-main">${eqCols([9, 11], days.length)}<thead><tr><th>교시</th><th>구분</th>${days.map((d) => `<th>${d}일차<small>${h(U.fmtDateShort(st().dates[d - 1]))}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- 9-4 좌석 배치표
  function pageSeat(slot, i) {
    const room = roomAt(i), c = cellOf(slot, i), list = roster(slot.key, i);
    // 별도실로 옮긴 학생의 원래 좌석 (자리는 비워 둠)
    const away = new Map(seatAll().filter((r) => r.slot === slot.key && r.special && r.origRoom === room.name && r.origSeat > 0).map((r) => [r.origSeat, r]));
    const maxSeat = Math.max(list.length, ...list.map((r) => Number(r.seat) || 0), ...away.keys());
    const o = st().out;
    let L = S.seatLayout(i, maxSeat);
    // 책상보다 학생이 많으면 인원에 맞는 배치로 (아래로 길게 늘이지 않고 열을 늘림)
    if (L.cols * L.rows < maxSeat) { const [c, r] = C.defaultSeatLayout(maxSeat); const cols = Math.max(L.cols, c); L = { cols, rows: Math.max(r, Math.ceil(maxSeat / cols)) }; }
    // 책상보다 학생이 많으면 줄을 늘림
    const g = C.seatGrid(maxSeat, L.cols, o.seatOrder, Math.max(L.rows, Math.ceil(maxSeat / L.cols)));
    const bySeat = new Map(list.map((r) => [r.seat, r]));
    // 자기 반 교실(그 반 학생만)이면 빈 번호가 전출·자퇴인지 표시
    const ownRoom = list.length && room.ban && list.every((r) => r.ban === room.ban);
    const leftAt = (n) => ownRoom && S.isLeft(room.ban, n);
    const colHead = `<thead><tr>${Array.from({ length: g.cols || L.cols }, (_, k) => `<th class="col-head">${k + 1}열</th>`).join('')}</tr></thead>`;
    const grid = g.error ? `<p class="bad-text">${h(g.error)}</p>` : `<table class="seat-grid fill-main">${colHead}<tbody>${g.grid.map((line) => `<tr>${line.map((n) => {
      const r = bySeat.get(n), a = away.get(n);
      if (r) return `<td><div class="seat-card"><div class="seat-no">${n}</div><div class="seat-who"><div class="seat-id">${C.studentNo(r.grade, r.ban, r.num)}</div><div class="seat-name">${h(r.name)}</div></div></div></td>`;
      if (a) return `<td class="away-seat"><div class="seat-card"><div class="seat-no">${n}</div><div class="seat-who"><div class="seat-id">${C.studentNo(a.grade, a.ban, a.num)} ${h(a.name)}</div><div class="seat-away">→ ${h(a.room)} 응시</div></div></div></td>`;
      if (n && leftAt(n)) return `<td class="empty-seat left-seat"><div class="seat-card"><div class="seat-no">${n}</div><div class="seat-who"><div class="seat-left">전출</div></div></div></td>`;
      return n ? `<td class="empty-seat"><div class="seat-card"><div class="seat-no">${n}</div><div class="seat-who"></div></div></td>` : '<td class="empty-seat blank"></td>';
    }).join('')}</tr>`).join('')}</tbody></table>`;
    const gridRows = g.grid ? g.grid.length : 0;
    // 명렬표: 좌석번호 순 (별도실로 옮긴 학생도 원래 자리에 표시)
    const lefts = [];
    if (ownRoom) for (let n = 1; n <= maxSeat; n++) if (!bySeat.has(n) && !away.has(n) && leftAt(n)) lefts.push({ seat: n, left: true });
    const people = [...list.map((r) => ({ seat: r.seat, r })), ...[...away].map(([seat, r]) => ({ seat, r, away: true })), ...lefts].sort((a, b) => a.seat - b.seat);
    // 출입문에 붙여 멀리서도 보이게: 25명부터 3줄 묶음, 비고 칸은 별도실로 옮긴 학생이 있을 때만
    const groups = people.length > 24 ? 3 : 2;
    const memo = away.size > 0;
    const per = Math.max(1, Math.ceil(people.length / groups));
    const colsOf = Array.from({ length: groups }, (_, k) => people.slice(k * per, (k + 1) * per));
    const notes = away.size ? 1 : 0; // 점선 칸 안내는 넣지 않음 (인쇄 때 다음 쪽으로 넘어가 빈 쪽이 생기던 문제)
    const listMm = people.length && o.seatList ? 14 + per * 6.6 : 0;
    // A4 297mm − 위아래 여백 28 − 제목 23 − 정보표 26 − 교탁 15 − 표 사이 8 − 주석 − 명렬표 (모두 여백 포함, mm)
    // examtable과 같이 열이 6개 이상이면 가로 용지
    const land = false; // 출입문에 붙이므로 항상 세로 A4 (가로로 하면 명렬표까지 한 장에 들어가지 않음)
    const avail = (land ? 210 : 297) - 28 - 25 - 26 - 15 - 8 - notes * 9 - listMm - 14; // 인쇄 여유 6mm 더
    const seatH = gridRows ? Math.max(10, Math.min(26, (avail - (gridRows + 1) * 2.5) / gridRows)) : 26;
    const listTbl = people.length && o.seatList ? `<div class="seat-lists" style="--groups:${groups}">${colsOf.map((c, gi) => `<table class="ptbl seat-list2 ${memo ? '' : 'no-memo'}"><thead><tr><th>연번</th><th>학번</th><th>성명</th><th>좌석</th>${memo ? '<th>비고</th>' : ''}</tr></thead>
      <tbody>${Array.from({ length: per }, (_, k) => { const x = c[k]; if (x && x.left) return `<tr class="left-row"><td>${gi * per + k + 1}</td><td>-</td><td class="nm">전출</td><td class="acc">${x.seat}</td>${memo ? '<td></td>' : ''}</tr>`; return x ? `<tr><td>${gi * per + k + 1}</td><td>${C.studentNo(x.r.grade, x.r.ban, x.r.num)}</td><td class="nm ${x.away ? 'away' : ''}">${h(x.r.name)}</td><td class="acc">${x.seat}</td>${memo ? `<td class="memo">${x.away ? `→ ${h(x.r.room)}` : ''}</td>` : ''}</tr>` : `<tr class="pad"><td>${gi * per + k + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td>${memo ? '<td>&nbsp;</td>' : ''}</tr>`; }).join('')}</tbody></table>`).join('')}</div>` : '';
    return `<div class="page fill seatpage ${land ? 'landscape' : ''}" data-sheet="${h(`${slot.day}일${slot.period}교시 ${room.name}`)}">
      <div class="seat-head">${schoolLine()}<div class="sh-sub">${h(S.title())}</div><div class="sh-title">고사실 좌석배치도</div></div>
      <table class="ptbl seat-info"><thead><tr><th>시행일</th><th>교시</th><th>고사실</th><th>과목(단위)</th><th>응시인원</th></tr></thead>
      <tbody><tr><td>${h(U.fmtDate(slotDate(slot)))}</td><td>${slot.period}교시${extraNote(slot, i)}</td><td class="acc">${h(room.name)}</td><td>${h(c.kind === 'wait' ? '대기(자습)' : c.subject || '')}</td><td class="acc">${list.length}명</td></tr></tbody></table>
      <div class="podium top bar">교 탁 (앞)</div>${grid.replace('<table class="seat-grid fill-main">', `<table class="seat-grid cards with-list ${seatH < 15 ? 'small' : ''} ${(g.cols || L.cols) >= 6 ? 'wide' : ''}" style="--seat-h:${seatH.toFixed(1)}mm">`)}${listTbl}${away.size ? `<p class="p-note">※ 별도실로 옮긴 학생 자리 ${away.size}개는 비워 두었습니다.</p>` : ''}</div>`;
  }

  // ---------------------------------------------------------------- 9-5 학급별 고사시간표 (세로, 한 장 35명)
  function pageClass(ban, day) {
    const slots = S.slots().filter((x) => x.day === day);
    const stu = S.students().filter((x) => x.ban === ban), idx = byStudent();
    const home = st().rooms.find((r) => r.ban === ban);
    const date = U.fmtDate(st().dates[day - 1]);
    const per = 35, pages = Math.max(1, Math.ceil(stu.length / per));
    return Array.from({ length: pages }, (_, pi) => {
      const chunk = stu.slice(pi * per, (pi + 1) * per);
      const row = (x) => {
        let sp = false;
        const cells = slots.map((sl) => {
          const r = idx.get(`${x.key}|${sl.key}`);
          if (!r) return '<td class="bad-text" colspan="2">확인 필요</td>';
          if (r.subject === '미응시') return `<td class="wait">자습</td><td class="room wait">${h(r.room)}</td>`;
          if (r.special) sp = true;
          return `<td class="subj">${h(C.onlySubject(r.subject))}</td><td class="room ${r.special ? 'sp' : 'acc'}">${h(r.room)}${r.special ? '(별)' : ''}</td>`;
        }).join('');
        const ind = S.isIndustry(x);
        return `<tr class="${ind ? 'ind' : ''}"><td class="no">${x.num}</td><td class="nm">${h(x.name)}</td>${cells}<td class="memo">${ind ? IND_MARK : ''}${sp ? '별도 고사실' : ''}</td></tr>`;
      };
      // 빈 줄은 30줄까지만 채움 (35줄이면 A4 한 장을 넘어 빈 장이 생김)
      const blanks = Array.from({ length: Math.max(0, Math.min(per, 30) - chunk.length) }, (_, k) => `<tr class="blank"><td class="no">${pi * per + chunk.length + k + 1}</td><td></td>${slots.map(() => '<td></td><td></td>').join('')}<td></td></tr>`).join('');
      const inds = chunk.filter((x) => S.isIndustry(x));
      const indNote = inds.length ? `<p class="p-note ind-note">※ 위탁학생 ${inds.length}명(${inds.map((x) => `${x.num}번 ${h(x.name)}`).join(', ')}): 시험 날짜와 고사실을 꼭 연락해 주세요.</p>` : '';
      return `<div class="page fill clspage" data-sheet="${h(`${ban} ${day}일차${pi ? ` (${pi + 1})` : ''}`)}">
        ${sheetHead(`${h(ban)} 시험시간표${home ? ` (고사실 ${h(home.name)})` : ''}`, `${day}일차 · ${h(date || '-')}`, [['학급', h(ban)], ['소속 고사실', h(home ? home.name : '없음')], ['시행일', h(date || '-')], ['인원', `${stu.length}명`]], [1, 3], pages > 1 ? `#${pi + 1} / ${pages}` : '')}
        ${indNote}<table class="ptbl cls2 sheet5"><colgroup><col style="width:7%"><col style="width:12%">${slots.map(() => `<col style="width:${(72 / slots.length * 0.62).toFixed(2)}%"><col style="width:${(72 / slots.length * 0.38).toFixed(2)}%">`).join('')}<col style="width:9%"></colgroup>
        <thead><tr><th rowspan="2">번호</th><th rowspan="2">성명</th>${slots.map((sl) => `<th colspan="2">${sl.period}교시</th>`).join('')}<th rowspan="2">비고</th></tr><tr class="sub">${slots.map(() => '<th>과목명</th><th>고사실</th>').join('')}</tr></thead>
        <tbody>${chunk.map(row).join('')}${blanks}</tbody></table></div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- 9-6 개별 수험표 (A4 4분할 또는 1명 크게)
  function slipStudent(x) {
    const idx = byStudent(), days = examDays(), periods = examPeriods(), slots = S.slots();
    const home = st().rooms.find((y) => y.ban === x.ban);
    const rows = days.map((d, di) => periods.map((p, pi) => {
      const sl = slots.find((y) => y.day === d && y.period === p);
      const r = sl ? idx.get(`${x.key}|${sl.key}`) : null;
      let cls = 'wait', subj = '자습', room = home ? home.name : '-', seat = '', time = sl ? slotTime(sl).replace(/\s/g, '') : '';
      if (sl && !r) { cls = 'bad'; subj = '확인 필요'; room = '-'; }
      else if (r && r.subject !== '미응시') { cls = 'exam'; subj = C.onlySubject(r.subject); room = r.room + (r.special ? '(별)' : ''); seat = r.seat != null ? String(r.seat) : ''; }
      else if (r) room = r.room;
      return `<tr class="${cls} ${pi === 0 && di > 0 ? 'day-top' : ''}">${pi === 0 ? `<td class="day" rowspan="${periods.length}"><div class="d">${d}일차</div><div class="dt">${h(U.fmtDateShort(st().dates[d - 1]))}</div></td>` : ''}<td class="per">${p}</td><td class="time">${time ? h(time).replace('~', '~<wbr>') : '-'}</td><td class="subj">${h(subj)}</td><td class="room">${h(room)}</td><td class="seat">${st().out.slipSeat ? h(seat) : ''}</td></tr>`;
    }).join('')).join('');
    return `<div class="slip ticket g${C.val(x.grade) || S.currentGrade() || ''}">
      <div class="tk-bar"></div>
      <div class="tk-head"><span class="tk-title">${h(S.title())}</span> <span class="tk-suffix">수험표</span></div>
      <div class="tk-id"><span><small>학번</small><b class="acc">${C.studentNo(x.grade, x.ban, x.num)}</b></span><span><small>성명</small><b>${h(x.name)}</b></span>${S.isIndustry(x) ? '<span class="ind-tag">위탁학생</span>' : ''}</div>
      <table class="ptbl tk-tbl"><colgroup><col style="width:12%"><col style="width:8.5%"><col style="width:24%"><col style="width:28.5%"><col style="width:19%"><col style="width:8%"></colgroup><thead><tr><th>일자</th><th>교시</th><th>시간</th><th>과목</th><th>고사실</th><th>좌석</th></tr></thead><tbody>${rows}</tbody></table>
      ${slipNote()}${S.school() ? `<div class="tk-school">${h(S.school())}</div>` : ''}</div>`;
  }
  /** 수험표 하단 유의사항 */
  const slipNote = () => {
    const o = st().out;
    const lines = o.slipNoteOn ? String(o.slipNote || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : [];
    return lines.length ? `<div class="slip-note">${lines.map((x) => `<div>※ ${h(x)}</div>`).join('')}</div>` : '';
  };
  /** 배치 형태: grid 한 장에 4명(2×2) / one 한 장에 1명 크게 */
  const SLIP_LAYOUTS = [['grid', 'A4 4분할 (한 장에 4명)'], ['one', '1명 크게 (한 장에 1명)']];
  const pagesStudents = (list) => {
    const lay = (ui.slipLayout || 'grid') === 'one' ? 'one' : 'grid';
    const per = lay === 'one' ? 1 : 4;
    const out = [];
    for (let i = 0; i < list.length; i += per) {
      const last = list[Math.min(i + per - 1, list.length - 1)];
      const name = per === 1 ? `${list[i].ban} ${list[i].num}번 ${list[i].name}` : `${list[i].ban} ${list[i].num}~${last.num}번`;
      out.push(`<div class="page slips ${lay} ${slipNote() ? 'with-note' : ''}" data-layout="${lay}" data-sheet="${h(name)}">${list.slice(i, i + per).map((x) => slipStudent(x)).join('')}</div>`);
    }
    return out.join('');
  };

  // ---------------------------------------------------------------- 10-8 별도 수험생
  /** 별도실 학생 목록 (반·번호 순) */
  const spStudents = () => S.students().filter((x) => st().special.students[x.key] && st().special.students[x.key].room);
  const timeWith = (slot, extra) => { const t = slotTime(slot); return extra ? endWithExtra(t, extra) : t; };
  /** 학생별 안내 (한 장에 1명): 별도실에서 보는 교시 목록 + 개별 수험표 */
  function spGuide(x) {
    const idx = byStudent(), sp = st().special.students[x.key], days = examDays(), periods = examPeriods(), slots = S.slots();
    const rows = slots.map((sl) => ({ sl, r: idx.get(`${x.key}|${sl.key}`) })).filter((y) => y.r && y.r.special);
    const roomName = S.specialRoom(sp.room).name;
    const grid = periods.map((p) => `<tr><th>${p}교시</th>${days.map((d) => {
      const sl = slots.find((y) => y.day === d && y.period === p), r = sl ? idx.get(`${x.key}|${sl.key}`) : null;
      if (!r || r.subject === '미응시') return `<td class="wait">${r ? '자습' : '-'}${r ? `<small>${h(r.room)}</small>` : ''}</td>`;
      return `<td><div class="s">${h(C.onlySubject(r.subject))}</div><div class="rm ${r.special ? 'sp' : 'acc'}">${h(r.room)}${r.special ? '(별)' : ''}${!r.special && r.seat != null ? ` · ${r.seat}번` : ''}</div><small>${h(slotTime(sl).replace(/\s/g, ''))}${r.special && r.extra ? ` (+${r.extra}분)` : ''}</small></td>`;
    }).join('')}</tr>`).join('');
    return `<div class="page fill spnotice" data-sheet="${h(`별도 안내 ${x.name}`)}">
      ${sheetHead('별도 고사실 응시 안내', '아래 시간에는 소속 교실이 아니라 별도 고사실에서 시험을 봅니다.', [['학년·반·번호', `${x.grade}학년 ${h(x.ban)} ${x.num}번`], ['성명', h(x.name)], ['별도 고사실', h(roomName)], ['해당 교시', sp.mode === 'pick' ? `${rows.length}개 교시` : '모든 시험']], [1, 2])}
      ${rows.length ? `<table class="ptbl sheet5 sp-rows"><colgroup><col style="width:10%"><col style="width:24%"><col><col style="width:18%"><col style="width:14%"></colgroup><thead><tr><th>연번</th><th>교시</th><th>과목</th><th>원고사실</th><th>답안지</th></tr></thead>
        <tbody>${rows.map(({ sl, r }, k) => `<tr><td class="no">${k + 1}</td><td class="nm">${h(U.fmtDateShort(slotDate(sl)))} ${sl.period}교시</td><td>${h(C.onlySubject(r.subject))}${r.extra ? ` <small>(+${r.extra}분 → ${h((timeWith(sl, r.extra).split('~')[1] || '').trim())})</small>` : ''}</td><td class="acc">${h(r.origRoom || '')}</td><td></td></tr>`).join('')}</tbody></table>` : '<p class="p-note">아직 배치된 교시가 없습니다.</p>'}
      <p class="p-note sp-notes">· 이 학생은 <b>원고사실 명단에도 그대로 올라 있습니다.</b> 명단 비고에 '별도'로 표시됩니다.<br>· 좌석배치도에는 나오지 않습니다. 그 교실에 앉지 않기 때문입니다.<br>· 시험이 끝나면 답안지를 원고사실 것과 합쳐 주세요.</p>
      <div class="sp-ticket"><div class="sh-title small">개별 수험표</div><div class="sh-line sm">${x.grade}학년 ${h(x.ban)} ${x.num}번 ${h(x.name)} · 학번 ${C.studentNo(x.grade, x.ban, x.num)}</div>
        <table class="ptbl sp-tk">${eqCols([12], days.length)}<thead><tr><th>교시</th>${days.map((d) => `<th>${d}일차<small>${h(U.fmtDateShort(st().dates[d - 1]))}</small></th>`).join('')}</tr></thead><tbody>${grid}</tbody></table>
        <p class="p-note">고사실 뒤에 <b class="amber">(별)</b>이 붙은 교시는 별도 고사실에서 봅니다.</p></div></div>`;
  }
  const pagesSpGuide = (list) => list.map(spGuide).join('');
  /** 8단계 [자세히 보기]: 한 학생의 별도 고사실 안내 쪽 */
  Views.spGuideFor = (key) => { const x = spStudents().find((y) => y.key === key); return x ? spGuide(x) : ''; };

  // ---------------------------------------------------------------- 10-9 위탁학생
  const fmtAt = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const indExams = (x) => { const idx = byStudent(); return S.slots().map((sl) => ({ sl, r: idx.get(`${x.key}|${sl.key}`) })).filter((y) => y.r && y.r.subject !== '미응시'); };
  /** 학생별 안내·확인표 (한 장에 한 명) */
  function indGuide(x) {
    const exams = indExams(x);
    const examDaySet = new Set(exams.map((y) => y.sl.day));
    const free = examDays().filter((d) => !examDaySet.has(d)).map((d) => `${d}일차(${h(U.fmtDateShort(st().dates[d - 1]))})`);
    const c = S.industryContact(x.key);
    const rows = exams.map(({ sl, r }, k) => `<tr><td class="no">${k + 1}</td><td class="nm">${h(U.fmtDateShort(slotDate(sl)) || '-')} <small>${sl.day}일차</small></td><td>${sl.period}교시</td><td>${h(slotTime(sl).replace(/\s/g, ''))}</td><td class="nm">${h(C.onlySubject(r.subject))}</td><td class="acc">${h(r.room)}${r.special ? '(별)' : ''}</td><td>${r.seat ?? ''}</td></tr>`).join('');
    return `<div class="page fill indpage" data-sheet="${h(`위탁학생 ${x.ban} ${x.num} ${x.name}`)}">
      ${sheetHead('위탁학생 시험 안내', '위탁 기관 수업이 있는 날이라도 아래 시간에는 학교로 와서 시험을 봅니다.', [['학년·반·번호', `${x.grade}학년 ${h(x.ban)} ${x.num}번`], ['성명', h(x.name)], ['시험 과목', `${exams.length}과목`], ['시험 날짜', `${examDaySet.size}일`]], [1, 2])}
      <table class="ptbl sheet5 ind-rows"><colgroup><col style="width:8%"><col style="width:20%"><col style="width:10%"><col style="width:17%"><col><col style="width:13%"><col style="width:8%"></colgroup>
      <thead><tr><th>연번</th><th>날짜</th><th>교시</th><th>시간</th><th>과목</th><th>고사실</th><th>좌석</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">시험 보는 과목이 없습니다.</td></tr>'}</tbody></table>
      ${free.length ? `<p class="p-note">· 시험이 없는 날: ${free.join(', ')}</p>` : ''}
      <h4 class="ind-h">연락·확인</h4>
      <table class="ptbl ind-sign"><colgroup><col style="width:26%"><col style="width:26%"><col style="width:28%"><col></colgroup>
      <thead><tr><th>구분</th><th>날짜</th><th>방법</th><th>확인 체크</th></tr></thead><tbody>
        <tr><td class="nm">담임 선생님 연락</td><td>${c ? h(fmtAt(c.at)) : ''}</td><td>전화 · 문자 · 직접</td><td class="ind-chk">${c ? '☑' : '☐'}</td></tr>
        <tr><td class="nm">학생 확인</td><td></td><td></td><td class="ind-chk">☐</td></tr>
        <tr><td class="nm">위탁 기관 담당 선생님</td><td></td><td></td><td class="ind-chk">☐</td></tr></tbody></table>
      <p class="p-note ind-foot">* 담임선생님께서는 위탁학생 연락이 되었는지 반드시 체크하시고, 연락한 날짜를 기록해 두시기 바랍니다.</p></div>`;
  }
  /** 연락 확인 명단 (평가계용) */
  function pageIndList() {
    const list = S.industryStudents();
    const done = list.filter((x) => S.industryContact(x.key)).length;
    const rows = list.map((x, k) => {
      const exams = indExams(x), days = [...new Set(exams.map((y) => y.sl.day))].sort((a, b) => a - b);
      const c = S.industryContact(x.key);
      return `<tr class="${c ? '' : 'todo'}"><td class="no">${k + 1}</td><td>${C.studentNo(x.grade, x.ban, x.num)}</td><td class="nm">${h(x.name)}</td><td>${exams.length}과목</td><td>${days.map((d) => `${d}일차`).join(', ') || '-'}</td><td class="${c ? 'acc' : ''}">${c ? `✓ ${h(fmtAt(c.at))}` : '미확인'}</td><td></td></tr>`;
    }).join('');
    return `<div class="page fill indlist" data-sheet="위탁학생 연락 확인">
      ${sheetHead('위탁학생 연락 확인 명단', '담임 선생님이 시험 날짜·고사실을 알렸는지 확인합니다.', [['대상', `${list.length}명`], ['연락 완료', `${done}명`], ['미확인', `${list.length - done}명`], ['출력일', h(U.fmtDate(new Date().toISOString().slice(0, 10)))]], [2])}
      <table class="ptbl sheet5 ind-list"><colgroup><col style="width:7%"><col style="width:12%"><col style="width:14%"><col style="width:10%"><col><col style="width:18%"><col style="width:14%"></colgroup>
      <thead><tr><th>연번</th><th>학번</th><th>성명</th><th>시험</th><th>시험 날짜</th><th>담임 연락</th><th>확인</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  /** 교시별 명렬 (별도실마다 한 장): 감독용 */
  function pagesSpList() {
    const out = [];
    S.slots().forEach((sl) => {
      for (let k = 1; k <= S.specialCount(); k++) {
        const i = S.SPECIAL_BASE + k - 1;
        const rows = seatAll().filter((r) => r.slot === sl.key && r.roomIndex === i).sort((a, b) => (a.ban === b.ban ? a.num - b.num : String(a.ban).localeCompare(String(b.ban), 'ko')));
        if (!rows.length) continue;
        const room = roomAt(i);
        out.push(`<div class="page fill splist" data-sheet="${h(`별도 명렬 ${sl.day}일${sl.period}교시 ${room.name}`)}">
          ${sheetHead('별도 고사실 명렬', '아래 학생들은 소속 고사실 명단에도 올라 있습니다. 시험이 끝나면 답안지를 원고사실 것과 합쳐 주세요.', [['시행', `${sl.day}일차 ${sl.period}교시<small>${h(U.fmtDateShort(slotDate(sl)))} ${h(slotTime(sl))}</small>`], ['별도 고사실', h(room.name)], ['인원', `${rows.length}명`], ['감독', '']], [1, 2])}
          <table class="ptbl sheet5 sp-list2"><colgroup><col style="width:8%"><col style="width:15%"><col style="width:15%"><col><col style="width:14%"><col style="width:20%"><col style="width:11%"></colgroup><thead><tr><th>연번</th><th>학번</th><th>성명</th><th>과목</th><th>원고사실</th><th>비고</th><th>답안지</th></tr></thead>
          <tbody>${rows.map((r, k) => `<tr><td class="no">${k + 1}</td><td>${C.studentNo(r.grade, r.ban, r.num)}</td><td class="nm">${h(r.name)}</td><td>${h(C.onlySubject(r.subject))}</td><td class="acc">${h(r.origRoom || '')}</td><td class="memo">${r.extra ? `+${r.extra}분 (~${h((timeWith(sl, r.extra).split('~')[1] || '').trim())})` : ''}</td><td></td></tr>`).join('')}</tbody></table></div>`);
      }
    });
    return out.join('');
  }

  // ---------------------------------------------------------------- 9-7 문제지 봉투 라벨 (A4 가로 · 한 장에 하나)
  function labels() {
    const out = [];
    S.slots().forEach((slot) => {
      st().rooms.forEach((r, i) => {
        if (!C.isRoomUsable(r)) return;
        const c = cellOf(slot, i);
        if (c.kind !== 'exam') return;
        out.push({ n: out.length + 1, slot, room: r.name, subject: c.subject, classRoom: C.roomLabel(c.classRoom), count: roster(slot.key, i).length });
      });
      // 별도실
      Array.from({ length: S.specialCount() }, (_, j) => j + 1).forEach((k) => {
        const i = S.SPECIAL_BASE + k - 1, rows = seatAll().filter((x) => x.slot === slot.key && x.roomIndex === i);
        [...new Set(rows.map((x) => x.subject))].forEach((sub) => out.push({ n: out.length + 1, slot, room: roomAt(i).name, subject: sub, classRoom: `별도실${(() => { const e = roomExtra(slot.key, i); return e.max ? ` (${e.same ? '' : '최대 '}+${e.max}분)` : ''; })()}`, count: rows.filter((x) => x.subject === sub).length }));
      });
    });
    return out;
  }
  /** 스타일 A: 과목 크게 */
  const labelCardA = (l) => {
    const code = st().subjectCodes[l.subject];
    return `<div class="page landscape labelpage" data-sheet="${h(`라벨 ${l.n}`)}"><div class="env-card">
      <div class="env-title">${h(S.title())}</div>
      <div class="env-row"><span>일시: ${h(U.fmtDate(slotDate(l.slot)))} (${l.slot.day}일차 ${l.slot.period}교시) ${h(slotTime(l.slot))}</span><span class="env-seq">연번 #${l.n}</span></div>
      <div class="env-subj"><div class="env-subj-name">${h(C.onlySubject(l.subject))}</div>${code ? `<span class="env-code">【 ${h(code)} 】</span>` : ''}</div>
      <div class="env-boxes"><div class="env-box"><span>고사실</span><strong class="big">${h(l.room)}</strong></div><div class="env-box"><span>응시분반</span><strong>${h(l.classRoom || '전체')}</strong></div><div class="env-box hl"><span>응시인원</span><strong class="big">${l.count}명</strong></div></div>
    </div></div>`;
  };
  /** 스타일 B: 표 */
  const labelCardB = (l) => {
    const code = st().subjectCodes[l.subject], subj = C.onlySubject(l.subject);
    const grade = st().rows[0] ? `${C.val(st().rows[0].학년)}학년 ` : '';
    const rows = [['일시', `${h(U.fmtDate(slotDate(l.slot)))} ${l.slot.period}교시 <small>${h(slotTime(l.slot))}</small>`, false], ['과목', code ? `${h(subj)} (${h(code)})` : h(subj), false], ['고사실', h(l.room), true], ['응시분반', `${grade}${h(subj)} - ${h(l.classRoom || '전체')}`, false], ['응시인원', `${l.count}명`, false]];
    return `<div class="page landscape labelpage" data-sheet="${h(`라벨 ${l.n}`)}"><table class="env-tbl"><colgroup><col style="width:30%"><col></colgroup><tbody>${rows.map(([k, v, big]) => `<tr><th>${k}</th><td class="${big ? 'big' : ''}">${v}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const pagesLabels = (list) => list.map(st().out.labelStyle === 'table' ? labelCardB : labelCardA).join('');

  // ---------------------------------------------------------------- 화면
  const sel = (act, items, cur) => `<select class="input sm" data-change="${act}">${items.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>`;

  function ensureDefaults() {
    const slots = S.slots(), rooms = usedRooms(), studs = S.students();
    if (!slots.find((s) => s.key === ui.slot)) ui.slot = slots[0]?.key || '';
    const inSlot = seatAll().filter((r) => r.slot === ui.slot).map((r) => r.roomIndex);
    if (!inSlot.includes(+ui.room)) ui.room = String(inSlot[0] ?? rooms[0]?.i ?? '');
    const bans = [...new Set(studs.map((x) => x.ban))];
    if (!bans.includes(ui.ban)) ui.ban = bans[0] || '';
    if (!examDays().includes(+ui.day)) ui.day = String(examDays()[0] || '');
  }

  /** 라디오 묶음 (출력 설정) */
  const radios = (name, label, list, cur) => `<div class="scope-radios layout-radios" role="radiogroup" aria-label="${h(label)}"><span class="scope-label">${h(label)}</span>${list.map(([k, l]) => `<label class="scope-radio ${String(k) === String(cur) ? 'on' : ''}"><input type="radio" name="${name}" value="${k}" data-change="${name}" ${String(k) === String(cur) ? 'checked' : ''}><span>${h(l)}</span></label>`).join('')}</div>`;
  const check = (name, label, on, tip = '') => `<label class="inline chk" ${tip ? `title="${h(tip)}"` : ''}><input type="checkbox" data-change="${name}" ${on ? 'checked' : ''}> ${h(label)}</label>`;

  function controlsAndPreview() {
    ensureDefaults();
    const slots = S.slots(), slot = slots.find((s) => s.key === ui.slot), i = +ui.room;
    const roomsInSlot = [...new Set(seatAll().filter((r) => r.slot === ui.slot).map((r) => r.roomIndex))].sort((a, b) => a - b);
    const slotSel = sel('o-slot', slots.map((s) => [s.key, `${s.title} (${s.study ? '자습' : s.subjects.map(C.onlySubject).join(', ')})`]), ui.slot);
    const roomSel = (list) => sel('o-room', list.map((k) => [k, roomAt(k).name]), ui.room);
    const bans = [...new Set(S.students().map((x) => x.ban))];
    let ctrl = '', preview = '', scopes = [];
    switch (ui.tab) {
      case 'all':
        ctrl = radios('o-paper', '용지', [['A4', 'A4 가로'], ['B4', 'B4 가로']], st().out.paper) + (S.slots().length > 11 && st().out.paper !== 'B4' ? '<span class="hint-inline">교시가 많아 A4에서는 글씨가 작습니다. <b>B4</b>를 권합니다.</span>' : '');
        preview = pageAll();
        scopes = [['cur', '전체 시간표']];
        break;
      case 'room':
        ctrl = slotSel + roomSel(roomsInSlot);
        preview = pageRoom(slot, i);
        scopes = [['cur', '현재 고사실'], ['slot', '이 교시 모든 고사실'], ['every', '전체 교시·전체 고사실']];
        break;
      case 'roomtt':
        ctrl = roomSel(usedRooms().map((r) => r.i));
        preview = pageRoomTT(i);
        scopes = [['cur', '현재 고사실'], ['every', '모든 고사실']];
        break;
      case 'seat':
        ctrl = slotSel + roomSel(roomsInSlot) + (() => { const L = S.seatLayout(i), sp = i >= S.SPECIAL_BASE; return `<label class="inline" title="이 고사실 책상의 열 수 (2. 기초정보 고사실 정보에서도 바꿈)">열(가로) <input type="number" class="input sm num" min="1" max="10" value="${L.cols}" data-change="o-cols" ${sp ? 'disabled' : ''}></label>
          <label class="inline" title="이 고사실 책상의 줄 수">줄(세로) <input type="number" class="input sm num" min="1" max="12" value="${L.rows}" data-change="o-rows" ${sp ? 'disabled' : ''}></label>`; })() +
          radios('o-order', '번호 순서', [['col', '세로(한 열)로 먼저'], ['row', '가로(앞줄)로 먼저']], st().out.seatOrder) +
          radios('o-seatlist', '모양', [['1', '좌석 + 명렬'], ['0', '좌석만']], st().out.seatList ? '1' : '0') +
          '<span class="muted sm">열·줄은 고사실마다 따로 (기본: 수용 24명 4×6, 28명 4×7, 30명 5×6)</span>';
        preview = pageSeat(slot, i);
        scopes = [['cur', '현재 고사실'], ['slot', '이 교시 모든 고사실'], ['every', '전체 교시·전체 고사실']];
        break;
      case 'class':
        ctrl = sel('o-ban', bans.map((b) => [b, b]), ui.ban) + sel('o-day', examDays().map((d) => [d, `${d}일차`]), ui.day);
        preview = pageClass(ui.ban, +ui.day);
        scopes = [['cur', `${ui.ban} ${ui.day}일차`], ['slot', `${ui.ban} 모든 일차`], ['every', '전체 학급·모든 일차']];
        break;
      case 'student': {
        const studs = S.students().filter((x) => x.ban === ui.ban);
        const lay = ui.slipLayout || 'grid';
        if (!studs.some((x) => x.key === ui.stu)) ui.stu = studs[0] ? studs[0].key : '';
        const one = studs.find((x) => x.key === ui.stu);
        ctrl = sel('o-ban', bans.map((b) => [b, b]), ui.ban) + sel('o-stu', studs.map((x) => [x.key, `${x.num}번 ${x.name}`]), ui.stu) +
          check('o-slipseat', '좌석번호 표시', st().out.slipSeat) + check('o-noteon', '하단 유의사항', st().out.slipNoteOn) +
          `<button class="btn ghost sm" data-act="o-note-edit" title="학생별 시간표 아래에 인쇄할 유의사항 문구를 고칩니다">✎ 유의사항 고치기</button>` +
          `<div class="scope-radios layout-radios" role="radiogroup" aria-label="배치 형태"><span class="scope-label">배치 형태</span>${SLIP_LAYOUTS.map(([k, l]) => `<label class="scope-radio ${k === lay ? 'on' : ''}"><input type="radio" name="o-layout" value="${k}" data-change="o-layout" ${k === lay ? 'checked' : ''}><span>${h(l)}</span></label>`).join('')}</div>`;
        preview = pagesStudents(studs.slice(0, lay === 'one' ? 2 : 4));
        scopes = [['one', one ? `${one.num}번 ${one.name} 1명` : '선택한 학생'], ['slot', `${ui.ban} 전체 (${studs.length}명)`], ['every', `전체 학생 (${S.students().length}명)`]];
        break;
      }
      case 'label': {
        const ls = labels();
        const subs = st().evalSubjects;
        if (!ls.some((l) => l.n === ui.lbl)) ui.lbl = ls[0] ? ls[0].n : 0;
        const cur = ls.find((l) => l.n === ui.lbl);
        ctrl = radios('o-lstyle', '라벨 모양', [['big', '스타일 A · 과목 크게'], ['table', '스타일 B · 표']], st().out.labelStyle) +
          (ls.length ? sel('o-lbl', ls.map((l) => [l.n, `${l.n}. ${l.slot.day}일차 ${l.slot.period}교시 · ${C.onlySubject(l.subject)} · ${l.room}`]), ui.lbl) : '');
        preview = `<div class="label-layout no-print-inner">
          <div class="card code-card"><h3>과목코드 입력 <span class="muted">(선택)</span></h3>
            <p class="hint">과목마다 봉투 라벨에 함께 인쇄할 과목코드를 적습니다. 비워 두면 과목명만 인쇄됩니다.</p>
            <table class="tbl compact code-tbl"><thead><tr><th>과목</th><th><span>과목코드</span></th></tr></thead><tbody>${subs.map((x) => `<tr><td>${h(x)}</td><td><input class="input sm" data-change="o-code" data-s="${h(x)}" value="${h(st().subjectCodes[x] || '')}" placeholder="12" maxlength="6"></td></tr>`).join('')}</tbody></table>
            <div class="code-save"><button class="btn primary sm" data-act="o-code-save" title="적어 둔 과목코드를 모두 저장하고 오른쪽 미리보기를 새로 그립니다">💾 과목코드 입력 저장</button></div>
          </div>
          <div class="label-preview">${cur ? pagesLabels([cur]) : '<div class="empty"><p>인쇄할 라벨이 없습니다. 시간표와 고사장 배치를 먼저 확정하세요.</p></div>'}</div>
        </div>`;
        scopes = [['cur', cur ? `미리보기 라벨 1개 (${cur.room})` : '미리보기 라벨'], ['every', `전체 라벨 (${ls.length}개)`]];
        break;
      }
      case 'ind': {
        const list = S.industryStudents(), mode = ui.indMode || 'guide';
        if (!list.some((x) => x.key === ui.indStu)) ui.indStu = list[0] ? list[0].key : '';
        ctrl = radios('o-indmode', '종류', [['guide', '학생별 안내·확인표'], ['list', '연락 확인 명단 (평가계용)']], mode) + (mode === 'guide' && list.length ? sel('o-indstu', list.map((x) => [x.key, `${x.ban} ${x.num}번 ${x.name}`]), ui.indStu) : '');
        if (!list.length) preview = '<div class="empty"><p>위탁학생이 없습니다. <b>1. 학생편성현황</b> 명단에서 [위탁학생]을 눌러 표시하면 여기에 안내·확인표와 연락 확인 명단이 만들어집니다.</p></div>';
        else preview = mode === 'guide' ? list.filter((x) => x.key === ui.indStu).map(indGuide).join('') : pageIndList();
        scopes = mode === 'guide' ? [['cur', '선택한 학생'], ['every', `위탁학생 전체 (${list.length}명)`]] : [['every', '연락 확인 명단']];
        break;
      }
      case 'rot': {
        const n = S.rotationSlots().length, rd = rotDay();
        const days = [...new Set(S.rotationSlots().map((x) => x.day))];
        const daySeg = days.length > 1 ? `<span class="seg-wrap rot-days" title="섞을 날을 고릅니다. 하루를 고르면 그날 교시만 섞고, 다른 날은 그대로 둡니다.">${[[null, '모든 날'], ...days.map((d) => [d, rotDayLabel(d)])].map(([d, t]) => `<button class="tseg ${rd === d ? 'on' : ''}" data-act="o-rot-day" data-day="${d == null ? '' : d}">${h(t)}</button>`).join('')}</span>` : '';
        const what = rd != null ? rotDayLabel(rd) : '이 학년';
        ctrl = daySeg + `<button class="btn primary sm" data-act="o-rot-shuffle" title="${rd != null ? h(rotDayLabel(rd)) + ' 교시만' : '이 학년 안에서 반 전체가 시험 보는 교시마다'} 반을 자기 교실이 아닌 다른 교실로 무작위 배정합니다">🔀 ${h(what)} 섞기 (1~${st().rooms.filter((r) => C.isClassRoom(r)).length}반)</button>
          <button class="btn outline sm" data-act="o-rot-restore" title="${rd != null ? h(rotDayLabel(rd)) + ' 교시의 ' : ''}반을 모두 자기 반 교실로 되돌립니다">↺ ${rd != null ? h(rotDayLabel(rd)) + ' ' : ''}자기 반 교실로</button>
          <span class="muted sm">${n ? `반 전체가 시험 보는 교시 ${n}개 · 섞으면 좌석배치도·응시현황 등 모든 출력물이 새 배치로 바뀝니다` : '반 전체가 한 교실에서 시험 보는 교시가 없습니다'}</span>`;
        preview = pageRotation();
        scopes = [['every', '학급 교체 편성표']];
        break;
      }
      case 'ops': {
        ctrl = `<button class="btn outline sm" data-act="o-ops-reset" title="고친 고사 준비·예비종·비고를 모두 기본값으로 되돌립니다" ${Object.keys(st().out.ops || {}).length ? '' : 'disabled'}>↺ 기본값으로</button><span class="muted sm">✎ <b>고사 준비 시간·예비종·비고</b> 칸을 눌러 바로 고칠 수 있습니다. 시험 시간은 2. 기초정보 1일차 시간 그대로입니다.</span>`;
        preview = pageOps();
        scopes = [['every', '시간 운영표']];
        break;
      }
      case 'sp': {
        const list = spStudents(), mode = ui.spMode || 'guide';
        if (!list.some((x) => x.key === ui.spStu)) ui.spStu = list[0] ? list[0].key : '';
        ctrl = radios('o-spmode', '종류', [['guide', '학생별 안내'], ['list', '교시별 명렬 (감독용)']], mode) + (mode === 'guide' && list.length ? sel('o-spstu', list.map((x) => [x.key, `${x.ban} ${x.num}번 ${x.name}`]), ui.spStu) : '');
        if (!list.length) preview = '<div class="empty"><p>별도실 시험자가 없습니다. <b>8. 별도 고사실</b>에서 학생을 지정하면 여기에 안내문과 명렬이 만들어집니다.</p></div>';
        else preview = mode === 'guide' ? pagesSpGuide(list.filter((x) => x.key === ui.spStu)) : pagesSpList();
        scopes = mode === 'guide' ? [['cur', '선택한 학생'], ['every', `별도실 학생 전체 (${list.length}명)`]] : [['every', '교시별 명렬 전체']];
        break;
      }
    }
    // 탭마다 범위를 따로 기억. 처음에는 가장 넓은 범위(마지막 항목)를 선택
    ui.scopes = ui.scopes || {};
    if (!scopes.some(([k]) => k === ui.scopes[ui.tab])) ui.scopes[ui.tab] = scopes[scopes.length - 1][0];
    ui.scope = ui.scopes[ui.tab];
    const outBar = `<div class="out-bar">
        <div class="scope-radios" role="radiogroup" aria-label="저장·출력 범위"><span class="scope-label">범위</span>${scopes.slice().reverse().map(([k, l]) => `<label class="scope-radio ${k === ui.scope ? 'on' : ''}"><input type="radio" name="o-scope" value="${k}" data-change="o-scope" ${k === ui.scope ? 'checked' : ''}><span>${h(l)}</span></label>`).join('')}</div>
        ${printPair(scopes)}
        <button class="btn outline sm" data-act="out-excel" title="표를 엑셀 파일로 저장 (쪽마다 시트 하나)">📊 엑셀 저장</button>
        <button class="btn outline sm" data-act="out-pdf" title="A4 쪽 그대로 PDF 파일로 저장">📄 PDF 저장</button>
        <button class="btn outline sm" data-act="o-verify" title="출력 전에 학생별 시험 겹침, 좌석배치도와 수험표의 고사실이 맞는지 확인합니다">✔ 전체 검증</button>
      </div>`;
    const scopeLabel = (scopes.find(([k]) => k === ui.scope) || scopes[0])[1];
    return { ctrl, preview, printBtns: outBar, scopeLabel };
  }
  /** 범위별 쪽수 (그릴 때마다 다시 세지 않게 자료가 바뀔 때만) */
  const pageCount = (scope) => {
    const key = `${S.rev}|${ui.tab}|${scope}|${ui.slot}|${ui.room}|${ui.ban}|${ui.day}|${ui.stu}|${ui.indMode}|${ui.spMode}`;
    ui.pc = ui.pc || {};
    if (!(key in ui.pc)) { try { ui.pc[key] = (printHtml(scope).match(/class="page[\s"]/g) || []).length; } catch (e) { ui.pc[key] = 0; } }
    return ui.pc[key];
  };
  /** [🖨 출력 (N쪽)]: 고른 범위 그대로 출력, 쪽수 표시 */
  function printPair(scopes) {
    ui.widest = scopes[scopes.length - 1][0];
    const n = pageCount(ui.scope);
    return `<button class="btn primary sm print-all" data-act="out-print" title="고른 범위를 프린터로 출력">🖨 출력${n ? ` (${n}쪽)` : ''}</button>`;
  }
  /** 라벨 '선택' 범위는 하나 이상 골라야 함 */
  const scopeReady = () => { if (ui.tab === 'label' && !labels().length) { U.toast('인쇄할 라벨이 없습니다.', 'error'); return false; } return true; };
  const btn = (act, label) => `<button class="btn outline sm" data-act="${act}">${h(label)}</button>`;

  /** 인쇄 대상 페이지 HTML */
  function printHtml(scope) {
    const slots = S.slots(), slot = slots.find((s) => s.key === ui.slot);
    const roomsOf = (k) => [...new Set(seatAll().filter((r) => r.slot === k).map((r) => r.roomIndex))].sort((a, b) => a - b);
    const bans = [...new Set(S.students().map((x) => x.ban))];
    switch (ui.tab) {
      case 'all': return pageAll();
      case 'room':
      case 'seat': {
        const f = ui.tab === 'room' ? pageRoom : pageSeat;
        if (scope === 'cur') return f(slot, +ui.room);
        if (scope === 'slot') return roomsOf(slot.key).map((i) => f(slot, i)).join('');
        return slots.map((s) => roomsOf(s.key).map((i) => f(s, i)).join('')).join('');
      }
      case 'roomtt': return scope === 'cur' ? pageRoomTT(+ui.room) : usedRooms().map((r) => pageRoomTT(r.i)).join('');
      case 'class':
        if (scope === 'cur') return pageClass(ui.ban, +ui.day);
        if (scope === 'slot') return examDays().map((d) => pageClass(ui.ban, d)).join('');
        return bans.map((b) => examDays().map((d) => pageClass(b, d)).join('')).join('');
      case 'student': return pagesStudents(scope === 'one' ? S.students().filter((x) => x.key === ui.stu) : scope === 'slot' ? S.students().filter((x) => x.ban === ui.ban) : S.students());
      case 'ind': {
        const list = S.industryStudents();
        if (!list.length) return '';
        if ((ui.indMode || 'guide') === 'list') return pageIndList();
        return (scope === 'cur' ? list.filter((x) => x.key === ui.indStu) : list).map(indGuide).join('');
      }
      case 'rot': return pageRotation();
      case 'ops': return pageOps();
      case 'sp': return (ui.spMode || 'guide') === 'list' ? pagesSpList() : pagesSpGuide(scope === 'cur' ? spStudents().filter((x) => x.key === ui.spStu) : spStudents());
      case 'label': { const ls = labels(); return pagesLabels(scope === 'cur' ? ls.filter((l) => l.n === ui.lbl) : ls); }
    }
    return '';
  }

  // ---------------------------------------------------------------- 엑셀 저장 / PDF 저장
  const TAB_NAME = { all: '전체시간표', room: '고사실응시현황', roomtt: '고사실시간표', seat: '좌석배치표', class: '학급별시간표', student: '학생별시간표', label: '봉투라벨', sp: '별도수험생', ind: '위탁학생', rot: '학급교체편성표', ops: '시간운영표' };
  const safeName = (s) => String(s).replace(/[\\/:*?"<>|[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const fileBase = (scopeLabel) => safeName(`${S.school() ? S.school() + '_' : ''}${S.title()}_${TAB_NAME[ui.tab]}_${scopeLabel}`);

  /** 인쇄용 HTML을 화면 밖에 그려 쪽(.page) 목록을 얻는다 */
  function renderPages(scope) {
    const html = printHtml(scope);
    if (!html) return null;
    const host = document.createElement('div');
    host.className = 'export-host';
    host.innerHTML = html;
    document.body.appendChild(host);
    return { host, pages: [...host.querySelectorAll('.page')] };
  }

  /** 엑셀: 쪽마다 시트 하나 (제목 줄 + 표를 위에서 아래로) */
  function exportExcel(scope, scopeLabel) {
    if (!window.XLSX) return U.alert('엑셀 모듈(SheetJS)을 불러오지 못했습니다. 인터넷 연결을 확인하세요.');
    const r = renderPages(scope);
    if (!r || !r.pages.length) return U.toast('저장할 내용이 없습니다.', 'error');
    try {
      const wb = XLSX.utils.book_new();
      const used = new Set();
      r.pages.forEach((pg, n) => {
        const ws = XLSX.utils.aoa_to_sheet([]);
        let row = 0;
        const put = (text) => { XLSX.utils.sheet_add_aoa(ws, [[text]], { origin: row }); row++; };
        pg.querySelectorAll('.p-school, .p-title, .p-sub, .p-big, .lb-no').forEach((el) => { if (!el.closest('table')) put(el.innerText.replace(/\s+/g, ' ').trim()); });
        if (row) row++;
        const slips = [...pg.querySelectorAll('.slip')];
        if (slips.length) {
          // 학생별 시간표: 2×2 는 좌우 두 칸으로, 나머지는 위에서 아래로
          const grid = pg.dataset.layout === 'grid';
          let rowTop = 0, rowMax = 0;
          slips.forEach((sl, k) => {
            const col = grid && k % 2 ? 8 : 0;
            if (!grid || k % 2 === 0) { rowTop = k ? rowMax + 2 : 0; }
            const head = sl.querySelector('.slip-head');
            XLSX.utils.sheet_add_aoa(ws, [[head ? head.innerText.replace(/\s+/g, ' ').trim() : '']], { origin: { r: rowTop, c: col } });
            XLSX.utils.sheet_add_dom(ws, sl.querySelector('table'), { origin: { r: rowTop + 1, c: col }, raw: true });
            const rows = sl.querySelectorAll('tr').length;
            rowMax = Math.max(grid && k % 2 ? rowMax : 0, rowTop + 1 + rows);
          });
          row = rowMax + 1;
        } else pg.querySelectorAll('table').forEach((t) => {
          if (t.parentElement.closest('table')) return; // 표 안의 표는 바깥 표에 포함
          XLSX.utils.sheet_add_dom(ws, t, { origin: row, raw: true });
          const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
          row = range.e.r + 2;
        });
        pg.querySelectorAll('.sign, .podium, .p-note').forEach((el) => put(el.innerText.replace(/\s+/g, ' ').trim()));
        ws['!cols'] = Array.from({ length: 24 }, () => ({ wch: 12 }));
        // 시트 이름: 쪽 제목에서 (31자, 중복 금지)
        let name = safeName(pg.dataset.sheet || `${n + 1}쪽`).slice(0, 28) || `${n + 1}`;
        while (used.has(name)) name = name.slice(0, 26) + '_' + n;
        used.add(name);
        XLSX.utils.book_append_sheet(wb, ws, name);
      });
      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      U.download(`${fileBase(scopeLabel)}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      U.toast(`엑셀로 저장하였습니다. (${r.pages.length}쪽 → 시트 ${r.pages.length}개)`, 'ok');
    } catch (e) { console.error(e); U.alert('엑셀 저장 중 오류: ' + e.message); }
    finally { r.host.remove(); }
  }

  /** 필요할 때만 PDF 모듈을 불러온다 (cdnjs) */
  const loadScript = (src) => new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('모듈을 불러오지 못했습니다: ' + src)); document.head.appendChild(s); });
  async function pdfLibs() {
    if (!window.html2canvas) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    if (!(window.jspdf && window.jspdf.jsPDF)) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    return window.jspdf.jsPDF;
  }

  /** PDF: A4 쪽을 그대로 그려 저장 (가로 쪽은 가로 A4) */
  let pdfBusy = false;
  async function exportPdf(scope, scopeLabel) {
    if (pdfBusy) return;
    let JsPDF;
    try { JsPDF = await pdfLibs(); } catch (e) { return U.alert(e.message + '\n인터넷 연결을 확인하세요.'); }
    const r = renderPages(scope);
    if (!r || !r.pages.length) return U.toast('저장할 내용이 없습니다.', 'error');
    pdfBusy = true;
    const prog = document.createElement('div');
    prog.className = 'pdf-progress';
    document.body.appendChild(prog);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      let pdf = null;
      for (let n = 0; n < r.pages.length; n++) {
        prog.textContent = `PDF 만드는 중… ${n + 1} / ${r.pages.length}쪽`;
        const pg = r.pages[n];
        const land = pg.classList.contains('landscape');
        const [W, H] = pg.classList.contains('b4') ? [364, 257] : land ? [297, 210] : [210, 297];
        const canvas = await window.html2canvas(pg, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true });
        const img = canvas.toDataURL('image/jpeg', 0.92);
        const fmt = pg.classList.contains('b4') ? [257, 364] : 'a4';
        if (!pdf) pdf = new JsPDF({ orientation: land ? 'l' : 'p', unit: 'mm', format: fmt, compress: true });
        else pdf.addPage(fmt, land ? 'l' : 'p');
        // 쪽 너비에 맞추고, 내용이 길면 한 쪽 안에 들어가게 줄임
        let w = W, h = (canvas.height / canvas.width) * W;
        if (h > H) { w = (H / h) * W; h = H; }
        pdf.addImage(img, 'JPEG', (W - w) / 2, 0, w, h);
        await new Promise((res) => setTimeout(res, 0));
      }
      pdf.save(`${fileBase(scopeLabel)}.pdf`);
      U.toast(`PDF로 저장하였습니다. (${r.pages.length}쪽)`, 'ok');
    } catch (e) { console.error(e); U.alert('PDF 저장 중 오류: ' + e.message); }
    finally { r.host.remove(); prog.remove(); pdfBusy = false; }
  }

  // 10-7 미리보기: 오른쪽 칸 너비에 맞게 라벨 쪽을 축소
  function fitLabelPreview() {
    const box = document.querySelector('.label-preview'), page = box && box.querySelector('.page');
    if (!box || !page) return;
    box.style.zoom = '';
    const avail = box.clientWidth, w = page.getBoundingClientRect().width;
    if (w > avail + 1) box.style.zoom = String(Math.max(0.4, Math.floor((avail / w) * 100) / 100));
  }
  window.addEventListener('resize', fitLabelPreview);

  /**
   * 인쇄 전에 쪽마다 실제 높이를 재어, 한 장(A4 세로 297mm·가로 210mm·B4 가로 257mm)보다 조금이라도 길면
   * 그 쪽만 살짝 줄여(zoom) 한 장에 맞춘다. 끝에 몇 mm가 다음 장으로 넘어가 빈 장이 나오던 문제를 막음
   */
  function fitPagesForPrint(root, html) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;left:-30000px;top:0;visibility:hidden;pointer-events:none';
    probe.innerHTML = html;
    document.body.appendChild(probe);
    const mm = 96 / 25.4, ps = probe.querySelectorAll('.page'), rs = root.querySelectorAll('.page');
    let shrunk = 0;
    ps.forEach((p, k) => {
      if (p.classList.contains('slips') || p.classList.contains('labels')) return; // 높이가 정해진 쪽
      p.style.minHeight = '0'; p.style.height = 'auto';
      const lim = (p.classList.contains('b4') ? 257 : p.classList.contains('landscape') ? 210 : 297) - 2;
      const hmm = p.offsetHeight / mm;
      if (hmm > lim && rs[k]) { rs[k].style.zoom = String(Math.max(0.55, (lim / hmm) * 0.985)); shrunk++; }
    });
    probe.remove();
    return shrunk;
  }
  function doPrint(scope) {
    const html = printHtml(scope);
    if (!html) return U.toast('인쇄할 내용이 없습니다.', 'error');
    const root = document.getElementById('print-root');
    root.innerHTML = html;
    fitPagesForPrint(root, html);
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
  }

  /** 미리보기 위 안내: 고른 범위가 몇 쪽인지 */
  function previewNote() {
    const n = ui.tab === 'label' ? 0 : pageCount(ui.scope);
    return n > 1 ? `<div class="preview-note">범위 <b>${h(ui.scopeLabel || '')}</b> · <b>${n}쪽</b> — 아래로 내리면 모두 볼 수 있습니다. 출력·저장도 이 범위 그대로입니다.</div>` : '';
  }
  /** 미리보기: 고른 범위의 모든 쪽 (너무 많으면 30쪽씩 더 보기) */
  const PV_STEP = 30;
  function previewPages(one) {
    if (ui.tab === 'label') return one;
    const key = ui.tab + '|' + ui.scope;
    if (ui.pvKey !== key) { ui.pvKey = key; ui.pvMax = PV_STEP; }
    if (pageCount(ui.scope) <= 1) return one;
    const parts = printHtml(ui.scope).split(/(?=<div class="page[\s"])/).filter((x) => x.trim());
    const shown = parts.slice(0, ui.pvMax).join('');
    return shown + (parts.length > ui.pvMax ? `<div class="preview-more"><button class="btn outline" data-act="o-more">나머지 ${parts.length - ui.pvMax}쪽 더 보기</button></div>` : '');
  }
  const outputs = {
    id: 'outputs', no: 10, title: '인쇄 및 출력물',
    status: () => st().confirmed.seats,
    render() {
      if (!st().confirmed.seats) return stepHead(10, '인쇄 및 출력물') + needFirst('먼저 응시현황(좌석번호)을 확정하세요.', 'seats', '9. 응시현황');
      const { ctrl, preview, printBtns, scopeLabel } = controlsAndPreview();
      ui.scopeLabel = scopeLabel;
      if (ui.tab === 'label') requestAnimationFrame(fitLabelPreview);
      if (!tabs().some(([k]) => k === ui.tab)) ui.tab = 'all';
      return `<div class="sticky-group">` + stepHead(10, (tabs().find(([k]) => k === ui.tab) || [])[1] || '인쇄 및 출력물', '고사 운영에 필요한 시간표와 명단을 미리 봅니다. 범위를 고른 뒤 <b>🖨 출력</b> · <b>📊 엑셀 저장</b> · <b>📄 PDF 저장</b> 중 하나를 누르세요.') +
        `<div class="tabs">${tabs().map(([k, l]) => `<button class="tab ${ui.tab === k ? 'on' : ''}" data-act="o-tab" data-tab="${k}">${h(l)}</button>`).join('')}</div>
        <div class="toolbar">${ctrl}<span class="spacer"></span>${printBtns}</div></div>
        <div class="preview">${previewNote()}${previewPages(preview)}</div>`;
    },
    actions: {
      'o-tab'(el) { ui.tab = el.dataset.tab; rerender(); },
      'o-verify'() { if (Views.verifyDialog) Views.verifyDialog(); },
      'o-ops-reset'() { S.setOut('ops', {}); U.toast('시간 운영표를 기본값으로 되돌렸습니다.', 'ok'); },
      async 'o-rot-shuffle'() {
        if (!S.rotationSlots().length) return U.toast('반 전체가 한 교실에서 시험 보는 교시가 없습니다.', 'error');
        if (!(await U.confirm((rotDay() != null ? rotDayLabel(rotDay()) + ' 교시만 섞습니다. 다른 날은 그대로 둡니다.\n\n' : '') + '반 전체가 시험 보는 교시마다 반을 다른 교실로 무작위 배정할까요?\n\n좌석배치도·고사실 응시현황·학생별 시간표 등 모든 출력물이 새 배치로 바뀝니다. (되돌리기: [자기 반 교실로] 또는 Ctrl+Z)', '학급 섞기', '섞기'))) return;
        const day = rotDay();
        const before = rotCells();
        const n = S.rotateClasses({ day }), short = S.lastRotateShort || [];
        if (n) await flipRotCells(before, day);
        U.toast(n ? `${day != null ? rotDayLabel(day) + ' ' : ''}${n}개 교시의 학급을 섞었습니다. 어느 반도 자기 반 교실에 걸리지 않습니다. 마음에 들 때까지 다시 눌러도 됩니다.` : '섞을 수 있는 교시가 없습니다. (반이 하나뿐이거나 잠긴 칸)', n ? 'ok' : 'error');
        if (short.length) U.alert(`자기 반 교실은 모두 피했지만, 좌석이 모자라는 교실이 있습니다.

${short.join(String.fromCharCode(10))}

7. 고사장·학생 배치에서 [인원 맞추기]를 누르거나, 2. 기초정보에서 교실 수용인원을 늘려 주세요.`);
      },
      'o-rot-restore'() { const day = rotDay(); const n = S.rotateClasses({ restore: true, day }); U.toast(n ? `${day != null ? rotDayLabel(day) + ' ' : ''}${n}개 교시를 자기 반 교실로 되돌렸습니다.` : `${day != null ? rotDayLabel(day) + '은(는) ' : ''}이미 모두 자기 반 교실입니다.`, 'ok'); },
      'o-rot-day'(el) { ui.rotDay = el.dataset.day === '' ? null : +el.dataset.day; rerender(); },
      'o-more'() { ui.pvMax = (ui.pvMax || PV_STEP) + PV_STEP; rerender(); },
      'out-print'() { if (!scopeReady()) return; doPrint(ui.scope); },
      'out-excel'() { if (!scopeReady()) return; exportExcel(ui.scope, ui.scopeLabel); },
      'out-pdf'() { if (!scopeReady()) return; exportPdf(ui.scope, ui.scopeLabel); },
      'print-cur'() { doPrint('cur'); },
      'print-slot'() { doPrint('slot'); },
      'print-every'() { doPrint('every'); },
      'o-code-save'() { document.querySelectorAll('.code-card input[data-change="o-code"]').forEach((el) => S.setSubjectCode(el.dataset.s, el.value.trim())); rerender(); U.toast('과목코드를 저장하였습니다.', 'ok'); },
      async 'o-note-edit'() {
        let text = st().out.slipNote;
        const v = await U.modal({
          title: '학생별 시간표 유의사항',
          body: `<p class="hint">한 줄에 하나씩 적습니다. 줄마다 앞에 ※ 가 붙어 인쇄됩니다.</p><textarea class="input" rows="6" style="width:100%" data-note>${h(text)}</textarea>`,
          buttons: [{ label: '취소', value: null }, { label: '기본 문구로', value: 'reset' }, { label: '저장', value: 'ok', cls: 'primary' }],
          onMount(m) { const t = m.querySelector('[data-note]'); t.focus(); t.addEventListener('input', () => { text = t.value; }); },
        });
        if (v === 'ok') S.setOut('slipNote', text);
        if (v === 'reset') S.setOut('slipNote', S.defaultSlipNote);
      },
    },
    change: {
      'o-layout'(el) { ui.slipLayout = el.value; rerender(); },
      'o-scope'(el) { ui.scopes[ui.tab] = el.value; ui.scope = el.value; rerender(); },
      'o-slot'(el) { ui.slot = el.value; rerender(); },
      'o-room'(el) { ui.room = el.value; rerender(); },
      'o-ban'(el) { ui.ban = el.value; rerender(); },
      'o-day'(el) { ui.day = el.value; rerender(); },
      'o-cols'(el) { S.setSeatLayout(+ui.room, 'seatCols', el.value); },
      'o-rows'(el) { S.setSeatLayout(+ui.room, 'seatRows', el.value); },
      'o-order'(el) { S.setOut('seatOrder', el.value); },
      'o-seatlist'(el) { S.setOut('seatList', el.value === '1'); },
      'o-paper'(el) { S.setOut('paper', el.value); },
      'o-lstyle'(el) { S.setOut('labelStyle', el.value); },
      'o-slipseat'(el) { S.setOut('slipSeat', el.checked); },
      'o-noteon'(el) { S.setOut('slipNoteOn', el.checked); },
      'o-stu'(el) { ui.stu = el.value; ui.scopes.student = 'one'; rerender(); },
      'o-spmode'(el) { ui.spMode = el.value; rerender(); },
      'o-indmode'(el) { ui.indMode = el.value; rerender(); },
      'o-indstu'(el) { ui.indStu = el.value; rerender(); },
      'o-spstu'(el) { ui.spStu = el.value; rerender(); },
      'o-code'(el) { S.setSubjectCode(el.dataset.s, el.value.trim()); },
      'o-lbl'(el) { ui.lbl = +el.value; rerender(); },
    },
  };

  let rerender = () => {};
  Views.list.push(outputs);
  Views.setOutputsRerender = (f) => { rerender = f; };
  // 사이드바 '인쇄 및 출력물' 하위 메뉴
  // 시간 운영표: 칸을 고치고 나가면 저장 (비우거나 기본값과 같으면 기본값으로)
  document.addEventListener('focusout', (e) => {
    const el = e.target && e.target.closest && e.target.closest('[data-ops]');
    if (!el || !el.closest('.preview')) return;
    const v = el.innerText.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const cur = { ...(st().out.ops || {}) }, k = el.dataset.ops;
    if (!v || v === el.dataset.def) delete cur[k]; else cur[k] = v;
    if (JSON.stringify(cur) !== JSON.stringify(st().out.ops || {})) S.setOut('ops', cur);
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target && e.target.closest && e.target.closest('[data-ops]');
    if (!el) return;
    if (e.key === 'Escape') { el.textContent = el.dataset.def; el.blur(); }
    else if (e.key === 'Enter' && el.dataset.one) { e.preventDefault(); el.blur(); }
  });
  Views.outputsTabs = () => tabs();
  Views.outputsTab = () => ui.tab;
  Views.setOutputsTab = (k) => { if (tabs().some(([x]) => x === k)) ui.tab = k; };
})();
