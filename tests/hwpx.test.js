/* 한글(HWPX) 평가 일정표 테스트 (hwpx.js)
 * 실행: node tests/hwpx.test.js — 가상 학생 자료만 사용 */
const assert = require('assert');
const H = require('../js/hwpx.js');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };

// 가상 학년 작업 자료: 학생마다 과목 목록
const rowsOf = (grade, students) => students.flatMap(([ban, num, subs]) => subs.map((s) => ({ 학년: String(grade), 반: `${ban}반`, 번호: num, 성명: `학생${ban}-${num}`, 과목: s })));
const g2 = {
  rows: rowsOf(2, [[1, 1, ['문학(4)', '물리학(3)']], [1, 2, ['문학(4)', '화학(3)']], [2, 1, ['문학(4)', '물리학(3)']]]),
  evalSubjects: ['문학(4)', '물리학(3)', '화학(3)'],
  timetable: { '1_1': ['문학(4)'], '1_2': ['물리학(3)', '화학(3)'], '2_2': ['물리학(3)'] },
  dates: ['2026-06-25', '2026-06-26', '', '', ''],
  times: { '1_1': '08:50 ~ 9:40', '1_2': '10:10 ~ 11:00', '1_3': '11:30 ~ 12:20', '2_1': '08:50 ~ 9:40', '2_2': '10:10 ~ 11:00' },
  periods: 3,
};
const g3 = {
  rows: rowsOf(3, [[1, 1, ['화법과 언어(4)']], [1, 2, ['화법과 언어(4)']]]),
  evalSubjects: ['화법과 언어(4)'],
  timetable: { '1_1': ['화법과 언어(4)'] },
  dates: ['2026-06-25', '', '', '', ''],
  times: { '1_1': '08:50 ~ 9:40' },
  periods: 2,
};

t('고사 이름에서 학년도·학기·종류만 뽑음', () => {
  assert.deepStrictEqual(H.kindOf('2026학년도 2학년 1학기 기말고사'), { year: '2026학년도', kind: '1학기 기말고사' });
  assert.deepStrictEqual(H.kindOf('2027학년도 3학년 2학기  중간고사'), { year: '2027학년도', kind: '2학기 중간고사' });
});

const model = H.scheduleModel({ title: '2026학년도 2학년 1학기 기말고사', grades: [{ grade: 2, state: g2, current: true }, { grade: 3, state: g3 }] });

t('칸 내용: 모두 응시 → 과목만, 일부만 응시 → 자습 덧붙임, 시험 없는 교시 → 자습', () => {
  const r = (date, p) => model.rows.find((x) => x.date === date && x.period === p);
  assert.deepStrictEqual(r('2026-06-25', 1).cells[2], ['문학']);
  assert.deepStrictEqual(r('2026-06-25', 2).cells[2], ['물리학', '화학']); // 두 과목으로 전원 응시 → 자습 없음
  assert.deepStrictEqual(r('2026-06-25', 3).cells[2], ['자습']);
  assert.deepStrictEqual(r('2026-06-26', 2).cells[2], ['물리학', '자습']); // 화학 학생은 자습
});

t('다른 학년: 그날 시험 없으면 회색(na), 작업 없는 학년은 빈칸(null)', () => {
  const d1 = model.rows.filter((x) => x.date === '2026-06-25'), d2 = model.rows.filter((x) => x.date === '2026-06-26');
  assert.deepStrictEqual(d1.find((x) => x.period === 1).cells[3], ['화법과 언어']);
  assert.deepStrictEqual(d1.find((x) => x.period === 3).cells[3], ['자습']); // 3학년은 2교시까지지만 같은 날 3교시 줄은 자습
  assert.ok(d2.every((x) => x.cells[3] === 'na'));
  assert.ok(model.rows.every((x) => x.cells[1] === null));
  assert.deepStrictEqual(model.grades, [2, 3]);
});

t('일시·교시·시간 표시 (6/25 (목), 1(50\'), 8:50~9:40)', () => {
  const r = model.rows[0];
  assert.deepStrictEqual(r.dateLabel, ['6/25', '(목)']);
  assert.strictEqual(r.periodLabel, "1(50')");
  assert.strictEqual(r.time, '8:50~9:40');
  assert.strictEqual(model.heading, '2026학년도 1학기 기말고사 평가 일정');
});

t('칸 나누기: 24눈금을 빠짐없이 나누고 자습도 너무 좁지 않게', () => {
  for (const items of [['가'], ['미술 감상과 비평', '자습'], ['현대사회와 윤리', '지구시스템과학', '언어생활 탐구', '동아시아 역사 기행', '자습']]) {
    const u = H.splitUnits(items, 40);
    assert.strictEqual(u.reduce((a, b) => a + b, 0), 24);
    assert.strictEqual(u.length, items.length);
    assert.ok(u.every((x) => x >= 4));
  }
});

t('표 격자: 모든 칸이 한 번씩만 채워짐 (병합 포함)', () => {
  const { xml } = H.sectionXML(model);
  const tbl = xml.match(/<hp:tbl [^>]*rowCnt="(\d+)" colCnt="(\d+)"/);
  const rows = +tbl[1], cols = +tbl[2];
  assert.strictEqual(rows, model.rows.length + 1);
  const seen = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (const m of xml.matchAll(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"\/><hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/>/g)) {
    const [c, r, cs, rs] = m.slice(1).map(Number);
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) seen[i][j]++;
  }
  assert.ok(seen.every((row) => row.every((v) => v === 1)), '겹치거나 빈 칸이 있음');
  assert.ok(xml.includes('textDirection="VERTICALALL"')); // 종류 칸 세로 글씨
  assert.ok(!/학생\d/.test(xml)); // 학생 이름은 파일에 들어가지 않음
});

t('HWPX 묶음: mimetype이 맨 앞·무압축, CRC32 맞음', () => {
  assert.strictEqual(H.crc32(Buffer.from('123456789')), 0xcbf43926);
  const bytes = Buffer.from(H.build(model, new Date(2026, 5, 20, 10, 0, 0)));
  assert.strictEqual(bytes.readUInt32LE(0), 0x04034b50);
  assert.strictEqual(bytes.readUInt16LE(8), 0); // 무압축
  const nameLen = bytes.readUInt16LE(26);
  assert.strictEqual(bytes.slice(30, 30 + nameLen).toString(), 'mimetype');
  assert.strictEqual(bytes.slice(30 + nameLen, 30 + nameLen + 19).toString(), 'application/hwp+zip');
  const end = bytes.length - 22;
  assert.strictEqual(bytes.readUInt32LE(end), 0x06054b50);
  const names = []; let p = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) { const n = bytes.readUInt16LE(p + 28); names.push(bytes.slice(p + 46, p + 46 + n).toString()); p += 46 + n; }
  for (const f of ['version.xml', 'Contents/header.xml', 'Contents/section0.xml', 'Contents/content.hpf', 'META-INF/container.xml']) assert.ok(names.includes(f), f);
  assert.ok(!bytes.toString('utf8').includes('학생1-1'));
});

console.log(`\n${pass} passed`);
