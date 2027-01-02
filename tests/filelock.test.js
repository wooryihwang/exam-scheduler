/* 작업 파일 잠금 테스트 (filelock.js)
 * 실행: node tests/filelock.test.js  (Node 18 이상: WebCrypto·CompressionStream 내장) */
const assert = require('assert');
const FL = require('../js/filelock.js');

// 브라우저 저장소(IndexedDB) 흉내: PC 하나 = 저장소 하나
const pc = () => { let v; return { get: async () => v, set: async (x) => { v = x; }, del: async () => { v = undefined; } }; };

let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log('PASS', name); };
const rejects = async (p, code) => { try { await p; } catch (e) { assert.strictEqual(e.locked, code, e.message); return e; } assert.fail('열리면 안 되는데 열림'); };

(async () => {
  const work = JSON.stringify({ v: 1, fileName: '체험.xlsx', rows: Array.from({ length: 300 }, (_, i) => ({ 반: `${(i % 10) + 1}반`, 번호: i, 성명: `학생${i}` })) });
  const A = pc(), B = pc();

  await t('잠그면 내용(성명)이 파일에 보이지 않고, 같은 PC에서는 그대로 열림', async () => {
    FL.setStore(A);
    const locked = await FL.seal(work);
    assert.ok(FL.isLocked(locked));
    assert.ok(!locked.includes('학생1') && !locked.includes('성명') && !locked.includes('체험'));
    const o = JSON.parse(locked);
    assert.strictEqual(o.alg, 'AES-256-GCM');
    assert.strictEqual(await FL.open(locked), work);
  });

  await t('같은 내용도 잠글 때마다 다른 파일 (iv 무작위)', async () => {
    FL.setStore(A);
    const x = await FL.seal(work), y = await FL.seal(work);
    assert.notStrictEqual(JSON.parse(x).data, JSON.parse(y).data);
  });

  await t('두 번 잠그지 않음', async () => {
    FL.setStore(A);
    const x = await FL.seal(work);
    assert.strictEqual(await FL.seal(x), x);
  });

  await t('다른 PC(다른 저장소)에서는 열리지 않음', async () => {
    FL.setStore(A); const locked = await FL.seal(work);
    FL.setStore(B);
    const e = await rejects(FL.open(locked), 'other');
    assert.ok(/다른 곳에서 잠근/.test(e.message));
    // 다른 PC가 자기 열쇠를 만든 뒤에도 마찬가지
    await FL.seal('{}');
    await rejects(FL.open(locked), 'other');
  });

  await t('고쳐진 파일은 열리지 않음 (위조 방지)', async () => {
    FL.setStore(A);
    const o = JSON.parse(await FL.seal(work));
    const d = Buffer.from(o.data, 'base64'); d[5] ^= 1; o.data = d.toString('base64');
    await rejects(FL.open(JSON.stringify(o)), 'broken');
    await rejects(FL.open('{"lock":"exam-scheduler-lock", 깨짐'), 'broken');
  });

  await t('잠금 전 예전 파일(평문)은 그대로 열림', async () => {
    FL.setStore(A);
    assert.strictEqual(await FL.open(work), work);
    assert.ok(!FL.isLocked(work));
  });

  await t('열쇠를 버리면(학생 자료 모두 지우기) 그 전 파일은 같은 PC에서도 못 염', async () => {
    const C = pc(); FL.setStore(C);
    const locked = await FL.seal(work);
    await FL.reset();
    await rejects(FL.open(locked), 'other');
    const again = await FL.seal(work);           // 새 열쇠로는 다시 잠그고 열 수 있음
    assert.strictEqual(await FL.open(again), work);
  });

  await t('열쇠를 기억할 수 없는 환경이면 잠그지 않고 그대로 (다음에 못 여는 일 방지)', async () => {
    FL.setStore({ get: async () => undefined, set: async () => {}, del: async () => {} });
    assert.strictEqual(await FL.seal(work), work);
    FL.setStore({ get: async () => { throw new Error('x'); }, set: async () => { throw new Error('x'); }, del: async () => {} });
    assert.strictEqual(await FL.seal(work), work);
  });

  await t('큰 작업 파일(약 3MB)도 잠그고 열림', async () => {
    FL.setStore(A);
    const big = JSON.stringify({ rows: Array.from({ length: 30000 }, (_, i) => ({ 학년도: '2026', 반: `${i % 12}반`, 번호: i, 성명: `이름${i}`, 과목: '독서와 작문(4)', 강의실: '1(2학년 1반)' })) });
    assert.ok(Buffer.byteLength(big) > 2e6);
    const locked = await FL.seal(big);
    assert.ok(locked.length < big.length);      // gzip 후 잠가 오히려 작아짐
    assert.strictEqual(await FL.open(locked), big);
  });

  console.log(`\n${pass} passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
