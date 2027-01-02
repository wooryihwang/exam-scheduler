/*
 * 한글(HWPX) 평가 일정표 만들기
 * - 학년별 고사시간표를 학교교육계획서 「평가 일정」 표 모양(종류 | 일시 | 교시 | 시간 | 1학년 | 2학년 | 3학년)으로 만든다.
 * - 한 칸에 여러 과목이 같은 시간에 시험이면 칸을 나누고, 시험이 없는 학생이 있으면 '자습' 칸을 덧붙인다.
 * - HWPX(OWPML, ZIP) 파일을 브라우저 안에서 바로 만든다. 외부 모듈 없이 동작하고 인터넷에 보내지 않는다.
 * DOM에 의존하지 않아 Node(검증 스크립트)에서도 쓴다.
 */
(function (root) {
  const C = root.Core || (typeof require === 'function' ? require('./core.js') : null);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  // ------------------------------------------------------------------ 1) 표 자료 만들기
  /** '2026학년도 2학년 1학기 기말고사' → { year: '2026학년도', kind: '1학기 기말고사' } */
  function kindOf(title) {
    const t = String(title || '');
    const y = (t.match(/\d{4}\s*학년도/) || [''])[0].replace(/\s/g, '');
    const m = t.match(/([12])\s*학기\s*(중간|기말)\s*고사/);
    const kind = m ? `${m[1]}학기 ${m[2]}고사` : t.replace(/\d{4}\s*학년도/, '').replace(/[123]\s*학년/, '').replace(/\s+/g, ' ').trim();
    return { year: y, kind };
  }
  const gradeOf = (x) => { const r = x && x.rows && x.rows[0]; return r ? C.val(r.학년) : 0; };
  /** '08:50 ~ 9:40' → '8:50~9:40' */
  const fmtTime = (t) => { const r = C.timeRange(t); if (!r) return String(t || '').replace(/\s/g, ''); const f = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; return `${f(r[0])}~${f(r[1])}`; };
  const dateParts = (s) => { const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return [`${+m[2]}/${+m[3]}`, `(${WD[d.getDay()]})`]; };

  /** 한 학년 작업 자료 → 날짜별 · 교시별 칸 내용 ({ items, time, minutes }) */
  function gradePlan(x) {
    const tt = x.timetable || {}, dates = x.dates || [], times = x.times || {};
    const students = C.buildStudents(x.rows || [], x.evalSubjects || []);
    const byDate = new Map();
    for (let d = 1; d <= 10; d++) {
      const ps = []; for (let p = 1; p <= 8; p++) if (C.ttCell(tt, d, p).length) ps.push(p);
      if (!ps.length) continue;
      const date = dates[d - 1];
      if (!date) continue;
      const last = Math.max(Number(x.periods) || 0, ...ps);
      const per = new Map();
      for (let p = 1; p <= last; p++) {
        const subs = C.ttCell(tt, d, p);
        const time = times[C.slotKey(d, p)] || '';
        if (!subs.length && !time && p > Math.max(...ps)) continue;
        const set = new Set(subs);
        const wait = students.some((st) => !st.subjects.some((s) => set.has(s)));
        const items = subs.map((s) => C.onlySubject(s));
        if (!items.length || wait) items.push('자습');
        per.set(p, { items, time, minutes: C.minutesOf(time) });
      }
      byDate.set(date, per);
    }
    return byDate;
  }

  /**
   * 평가 일정표 자료
   * @param {{title:string, grades:Array<{grade:number, state:object, current?:boolean}>}} o
   * 학년 칸: null = 자료 없음(빈칸), 'na' = 그날 그 학년 시험 없음(회색), [과목…] = 칸 내용
   */
  function scheduleModel(o) {
    const { year, kind } = kindOf(o.title);
    const plans = {};
    const order = [...o.grades].sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0));
    for (const g of order) if (g.grade >= 1 && g.grade <= 3 && !plans[g.grade]) plans[g.grade] = gradePlan(g.state);
    const dates = [...new Set(Object.values(plans).flatMap((m) => [...m.keys()]))].sort();
    const rows = [];
    for (const date of dates) {
      const ps = new Set(); Object.values(plans).forEach((m) => { const per = m.get(date); if (per) per.forEach((_, p) => ps.add(p)); });
      for (const p of [...ps].sort((a, b) => a - b)) {
        let time = '', minutes = '';
        for (const g of order) { const per = plans[g.grade] && plans[g.grade].get(date); const c = per && per.get(p); if (c && c.time) { time = c.time; minutes = c.minutes; break; } }
        const cells = {};
        for (let g = 1; g <= 3; g++) {
          if (!plans[g]) { cells[g] = null; continue; }
          const per = plans[g].get(date);
          cells[g] = per ? (per.get(p) ? per.get(p).items : ['자습']) : 'na';
        }
        const mm = String(minutes).match(/^(\d+)분$/);
        rows.push({ date, dateLabel: dateParts(date) || [date, ''], period: p, periodLabel: mm ? `${p}(${mm[1]}')` : String(p), time: time ? fmtTime(time) : '', cells });
      }
    }
    return { year, kind, heading: `${year ? year + ' ' : ''}${kind} 평가 일정`.trim(), grades: Object.keys(plans).map(Number).sort(), rows };
  }

  // ------------------------------------------------------------------ 2) HWPX(XML) 만들기
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const MM = 7200 / 25.4; // 1mm = 283.46 HWPUNIT
  const mm = (v) => Math.round(v * MM);
  const NSU = 'http:' + '//www.hancom.co.kr/hwpml/';
  const NS = `xmlns:ha="${NSU}2011/app" xmlns:hp="${NSU}2011/paragraph" xmlns:hp10="${NSU}2016/paragraph" xmlns:hs="${NSU}2011/section" xmlns:hc="${NSU}2011/core" xmlns:hh="${NSU}2011/head" xmlns:hhs="${NSU}2011/history" xmlns:hm="${NSU}2011/master-page" xmlns:hpf="http:` + `//www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http:` + `//purl.org/dc/elements/1.1/" xmlns:opf="http:` + `//www.idpf.org/2007/opf/" xmlns:ooxmlchart="${NSU}2016/ooxmlchart" xmlns:hwpunitchar="${NSU}2016/HwpUnitChar" xmlns:epub="http:` + `//www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"`;
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';
  const LANGS = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'];
  const langAttrs = (v) => `hangul="${v}" latin="${v}" hanja="${v}" japanese="${v}" other="${v}" symbol="${v}" user="${v}"`;

  const FONT = '함초롬돋움';
  // 글자 모양: 0 바탕 10pt · 1 머리/날짜 굵게 10pt · 2 본문 9.5pt · 3 작은 8.5pt · 4 제목 15pt 굵게 · 5 종류 굵게 11pt · 6 아주 작은 7.5pt
  const CHARS = [[1000, 0], [1000, 1], [950, 0], [850, 0], [1500, 1], [1100, 1], [750, 0]];
  function charPr(id, [h, bold]) {
    return `<hh:charPr id="${id}" height="${h}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${langAttrs(0)}/><hh:ratio ${langAttrs(100)}/><hh:spacing ${langAttrs(0)}/><hh:relSz ${langAttrs(100)}/><hh:offset ${langAttrs(0)}/>${bold ? '<hh:bold/>' : ''}<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>`;
  }
  // 문단 모양: 0 바탕(양쪽 160%) · 1 표 안 가운데(120%) · 2 제목 왼쪽(아래 4pt)
  const PARAS = [['JUSTIFY', 160, 0], ['CENTER', 120, 0], ['LEFT', 150, 400]];
  function paraPr(id, [align, line, next]) {
    const margin = `<hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="0" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/>`;
    return `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="${NSU}2016/HwpUnitChar">${margin}</hp:case><hp:default>${margin}</hp:default></hp:switch><hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`;
  }
  function borderFill(id, b) {
    const side = (tag, w) => `<hh:${tag} type="${w ? 'SOLID' : 'NONE'}" width="${w || '0.1 mm'}" color="#000000"/>`;
    return `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${side('leftBorder', b.l)}${side('rightBorder', b.r)}${side('topBorder', b.t)}${side('bottomBorder', b.b)}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${b.fill !== undefined ? `<hc:fillBrush><hc:winBrush faceColor="${b.fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : ''}</hh:borderFill>`;
  }
  function headerXML(fills) {
    const fonts = LANGS.map((l) => `<hh:fontface lang="${l}" fontCnt="1"><hh:font id="0" face="${FONT}" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font></hh:fontface>`).join('');
    const bfs = [{}, { fill: 'none' }, ...fills];
    return XMLH + `<hh:head ${NS} version="1.5" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>` +
      `<hh:fontfaces itemCnt="7">${fonts}</hh:fontfaces>` +
      `<hh:borderFills itemCnt="${bfs.length}">${bfs.map((b, i) => borderFill(i + 1, b)).join('')}</hh:borderFills>` +
      `<hh:charProperties itemCnt="${CHARS.length}">${CHARS.map((c, i) => charPr(i, c)).join('')}</hh:charProperties>` +
      '<hh:tabProperties itemCnt="1"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/></hh:tabProperties>' +
      '<hh:numberings itemCnt="1"><hh:numbering id="1" start="0"><hh:paraHead start="1" level="1" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^1.</hh:paraHead></hh:numbering></hh:numberings>' +
      `<hh:paraProperties itemCnt="${PARAS.length}">${PARAS.map((p, i) => paraPr(i, p)).join('')}</hh:paraProperties>` +
      '<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles>' +
      '</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>';
  }

  let pid = 1;
  const para = (paraId, runs) => `<hp:p id="${pid++}" paraPrIDRef="${paraId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${runs}</hp:p>`;
  const run = (charId, text) => `<hp:run charPrIDRef="${charId}">${text ? `<hp:t>${esc(text)}</hp:t>` : '<hp:t/>'}</hp:run>`;

  // 표 칸 폭 나누기: 한 학년 칸 = 24눈금, 과목이 한 줄(9.5pt)에 들어가는 폭에 맞춰 나누고 '자습'도 한 줄에 들어가게
  const UNITS = 24;
  const itemNeed = (s) => String(s).length * 3.35 + 1.6; // mm
  function splitUnits(items, colMM = 40) {
    const n = items.length; if (n <= 1) return [UNITS];
    const w = items.map(itemNeed), sum = w.reduce((a, b) => a + b, 0);
    const min = Math.min(Math.floor(UNITS / n), Math.max(2, Math.ceil((8.4 * UNITS) / colMM)));
    const u = w.map((x) => Math.max(min, Math.round((UNITS * x) / sum)));
    let diff = UNITS - u.reduce((a, b) => a + b, 0);
    while (diff !== 0) {
      const order = u.map((x, i) => i).sort((a, b) => (diff > 0 ? w[b] / u[b] - w[a] / u[a] : u[b] - u[a]));
      const i = order.find((k) => diff > 0 || u[k] > min); if (i === undefined) break;
      u[i] += diff > 0 ? 1 : -1; diff += diff > 0 ? -1 : 1;
    }
    return u;
  }

  /** 평가 일정표 → section0.xml */
  function sectionXML(model) {
    pid = 1;
    const TEXT_W = mm(180);
    const fixedMM = [9, 15, 13, 21];
    // 학년 칸 폭: 한 교시에 과목이 많아 넓어야 하는 학년을 넓게 (각각 적어도 24mm)
    const MIN_G = 24;
    const need = [1, 2, 3].map((g) => Math.max(MIN_G, ...model.rows.map((r) => (Array.isArray(r.cells[g]) ? r.cells[g].reduce((a, s) => a + itemNeed(s), 0) : 0))));
    const restMM = 180 - fixedMM.reduce((a, b) => a + b, 0), needSum = need.reduce((a, b) => a + b, 0);
    let gMM = needSum <= restMM ? need.map((n) => n + ((restMM - needSum) * n) / needSum) : need.map((n) => (restMM * n) / needSum);
    if (gMM.some((x) => x < MIN_G)) { const low = gMM.map((x) => x < MIN_G); const spare = restMM - MIN_G * low.filter(Boolean).length; const hiSum = need.filter((n, i) => !low[i]).reduce((a, b) => a + b, 0); gMM = gMM.map((x, i) => (low[i] ? MIN_G : (spare * need[i]) / hiSum)); }
    // 격자 세로줄(HWPUNIT 위치) 모으기
    const gStart = [], gW = [];
    let x = fixedMM.reduce((a, b) => a + b, 0) * MM;
    for (let g = 0; g < 3; g++) { gStart.push(x); gW.push(gMM[g] * MM); x += gMM[g] * MM; }
    const lines = new Set([0]); let acc = 0; for (const f of fixedMM) { acc += f; lines.add(mm(acc)); }
    const unitPos = (g, u) => (u >= UNITS ? (g === 2 ? TEXT_W : Math.round(gStart[g + 1])) : Math.round(gStart[g] + (gW[g] * u) / UNITS));
    const rowSplits = model.rows.map((r) => [1, 2, 3].map((g) => (Array.isArray(r.cells[g]) ? splitUnits(r.cells[g], gMM[g - 1]) : [UNITS])));
    for (let g = 0; g < 3; g++) { lines.add(unitPos(g, 0)); rowSplits.forEach((rs) => { let u = 0; for (const k of rs[g]) { u += k; lines.add(unitPos(g, u)); } }); }
    lines.add(TEXT_W);
    const grid = [...lines].sort((a, b) => a - b);
    const colIdx = (pos) => grid.indexOf(pos);
    const nCols = grid.length - 1;

    // 칸 테두리·바탕 (같은 모양은 한 번만 등록)
    const fills = [], fillKey = new Map();
    const bf = (o) => { const k = JSON.stringify(o); if (!fillKey.has(k)) { fills.push(o); fillKey.set(k, fills.length + 2); } return fillKey.get(k); };
    const HEAD_BG = '#D9ECF7', KIND_BG = '#EAF4FB', NA_BG = '#C8C8C8';
    const OUT = '0.4 mm', THIN = '0.12 mm', DAY = '0.3 mm';
    const nRows = model.rows.length + 1;
    const dayStart = new Set(), dayEnd = new Set();
    model.rows.forEach((r, i) => { if (i === 0 || model.rows[i - 1].date !== r.date) dayStart.add(i + 1); if (i === model.rows.length - 1 || model.rows[i + 1].date !== r.date) dayEnd.add(i + 1); });
    const edge = (r0, r1, c0, c1, fill) => bf({
      t: r0 === 0 ? OUT : r0 === 1 ? OUT : dayStart.has(r0) ? DAY : THIN,
      b: r1 === nRows - 1 ? OUT : r1 === 0 ? OUT : dayEnd.has(r1) ? DAY : THIN,
      l: c0 === 0 ? OUT : THIN, r: c1 === nCols - 1 ? OUT : THIN, fill,
    });

    const H_HEAD = mm(8), H_ROW = mm(6.6);
    const rowH = (r) => (r === 0 ? H_HEAD : H_ROW);
    const cells = []; // { r, c, rs, cs, paras, fill, vertical }
    const add = (r, c0pos, c1pos, rs, paras, fill, opt = {}) => cells.push({ r, c: colIdx(c0pos), cs: colIdx(c1pos) - colIdx(c0pos), rs, paras, fill, ...opt });
    const fixedPos = [0]; acc = 0; for (const f of fixedMM) { acc += f; fixedPos.push(mm(acc)); }
    // 머리 줄
    ['종류', '일시', '교시', '시간'].forEach((t, i) => add(0, fixedPos[i], fixedPos[i + 1], 1, [[1, t]], HEAD_BG, { header: true }));
    for (let g = 0; g < 3; g++) add(0, unitPos(g, 0), unitPos(g, UNITS), 1, [[1, `${g + 1}학년`]], HEAD_BG, { header: true });
    // 종류 (세로 글씨)
    if (model.rows.length) add(1, fixedPos[0], fixedPos[1], model.rows.length, [[5, model.kind]], KIND_BG, { vertical: true });
    model.rows.forEach((r, i) => {
      const ri = i + 1;
      if (dayStart.has(ri)) { let n = 1; while (model.rows[i + n] && model.rows[i + n].date === r.date) n++; add(ri, fixedPos[1], fixedPos[2], n, [[1, r.dateLabel[0]], [1, r.dateLabel[1]]], undefined); }
      add(ri, fixedPos[2], fixedPos[3], 1, [[2, r.periodLabel]]);
      add(ri, fixedPos[3], fixedPos[4], 1, [[2, r.time]]);
      for (let g = 0; g < 3; g++) {
        const v = r.cells[g + 1];
        if (v === 'na') {
          if (i > 0 && model.rows[i - 1].cells[g + 1] === 'na') continue; // 위 칸과 합침
          let n = 1; while (model.rows[i + n] && model.rows[i + n].cells[g + 1] === 'na') n++;
          add(ri, unitPos(g, 0), unitPos(g, UNITS), n, [[2, '']], NA_BG);
        } else if (!Array.isArray(v)) add(ri, unitPos(g, 0), unitPos(g, UNITS), 1, [[2, '']]);
        else {
          let u = 0;
          rowSplits[i][g].forEach((k, j) => {
            const a = unitPos(g, u), b = unitPos(g, u + k); u += k;
            const s = v[j], wmm = (b - a) / MM - 1;
            const size = s.length * 3.4 <= wmm ? 2 : s.length * 3.05 <= wmm * 1.9 ? 3 : 6; // 한 줄(9.5pt) · 두 줄까지(8.5pt) · 더 길면 7.5pt
            add(ri, a, b, 1, [[size, s]]);
          });
        }
      }
    });

    const heights = Array.from({ length: nRows }, (_, r) => rowH(r));
    const tc = (c) => {
      const w = grid[c.c + c.cs] - grid[c.c];
      const h = heights.slice(c.r, c.r + c.rs).reduce((a, b) => a + b, 0);
      const fid = edge(c.r, c.r + c.rs - 1, c.c, c.c + c.cs - 1, c.fill);
      const body = c.paras.map(([ch, t]) => para(1, run(ch, t))).join('');
      return `<hp:tc name="" header="${c.header ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${fid}"><hp:subList id="" textDirection="${c.vertical ? 'VERTICALALL' : 'HORIZONTAL'}" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${body}</hp:subList><hp:cellAddr colAddr="${c.c}" rowAddr="${c.r}"/><hp:cellSpan colSpan="${c.cs}" rowSpan="${c.rs}"/><hp:cellSz width="${w}" height="${h}"/><hp:cellMargin left="141" right="141" top="85" bottom="85"/></hp:tc>`;
    };
    let trs = '';
    for (let r = 0; r < nRows; r++) trs += `<hp:tr>${cells.filter((c) => c.r === r).sort((a, b) => a.c - b.c).map(tc).join('')}</hp:tr>`;
    const tblH = heights.reduce((a, b) => a + b, 0);
    const tbl = `<hp:tbl id="1700000001" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${nRows}" colCnt="${nCols}" cellSpacing="0" borderFillIDRef="${bf({})}" noAdjust="0"><hp:sz width="${TEXT_W}" widthRelTo="ABSOLUTE" height="${tblH}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="141" right="141" top="85" bottom="85"/>${trs}</hp:tbl>`;

    const M = mm(15);
    const secPr = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/><hp:pagePr landscape="WIDELY" width="59528" height="84186" gutterType="LEFT_ONLY"><hp:margin header="0" footer="0" gutter="0" left="${M}" right="${59528 - M - TEXT_W}" top="${M}" bottom="${M}"/></hp:pagePr><hp:footNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="EACH_COLUMN" beneathText="0"/></hp:footNotePr><hp:endNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="END_OF_DOCUMENT" beneathText="0"/></hp:endNotePr>${['BOTH', 'EVEN', 'ODD'].map((t) => `<hp:pageBorderFill type="${t}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`).join('')}</hp:secPr>`;
    const first = `<hp:p id="${pid++}" paraPrIDRef="2" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="4">${secPr}<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl></hp:run>${run(4, model.heading)}</hp:p>`;
    const body = first + para(0, `<hp:run charPrIDRef="0">${tbl}</hp:run>`) + para(0, run(0, ''));
    return { xml: XMLH + `<hs:sec ${NS}>${body}</hs:sec>`, fills };
  }

  function previewText(model) {
    const lines = [model.heading, '종류\t일시\t교시\t시간\t1학년\t2학년\t3학년'];
    for (const r of model.rows) lines.push([model.kind, r.dateLabel.join(''), r.periodLabel, r.time, ...[1, 2, 3].map((g) => (Array.isArray(r.cells[g]) ? r.cells[g].join(' | ') : r.cells[g] === 'na' ? '-' : ''))].join('\t'));
    return lines.join('\r\n');
  }

  // ------------------------------------------------------------------ 3) ZIP 묶기 (압축 없이 저장: HWPX 규격상 mimetype은 맨 앞·무압축)
  let CRC;
  function crc32(buf) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(entries, now = new Date()) {
    const enc = new TextEncoder();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [], central = []; let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name), data = typeof e.data === 'string' ? enc.encode(e.data) : e.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0;
    for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  /** 평가 일정표 자료 → HWPX 파일 내용(Uint8Array) */
  function build(model, now = new Date()) {
    const sec = sectionXML(model);
    const iso = now.toISOString().replace(/\.\d+Z$/, 'Z');
    const files = [
      ['mimetype', 'application/hwp+zip'],
      ['version.xml', XMLH + '<hv:HCFVersion xmlns:hv="' + NSU + '2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="1" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="13, 0, 0, 1408 WIN32LEWindows_10"/>'],
      ['Contents/header.xml', headerXML(sec.fills)],
      ['Contents/section0.xml', sec.xml],
      ['Contents/content.hpf', XMLH + `<opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>${esc(model.heading)}</opf:title><opf:language>ko</opf:language><opf:meta name="creator" content="text">고사시간표 시스템</opf:meta><opf:meta name="CreatedDate" content="text">${iso}</opf:meta><opf:meta name="ModifiedDate" content="text">${iso}</opf:meta></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`],
      ['settings.xml', XMLH + `<ha:HWPApplicationSetting xmlns:ha="${NSU}2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>`],
      ['Preview/PrvText.txt', previewText(model)],
      ['META-INF/container.xml', XMLH + '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http:' + '//www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/></ocf:rootfiles></ocf:container>'],
      ['META-INF/manifest.xml', XMLH + '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'],
    ];
    return zip(files.map(([name, data]) => ({ name, data })), now);
  }

  const api = { kindOf, gradePlan, scheduleModel, splitUnits, sectionXML, build, zip, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Hwpx = api;
})(typeof window !== 'undefined' ? window : globalThis);
