// 가짜 데이터로 기록장 사진 옮기기 검사. 실행: node tests/photopack.test.mjs
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { load, importPreview, applyImport } = await import('../js/store.js');
const { splitPack, packToPhotos, protoTime, b64ToBytes, PACK_KEY } = await import('../js/photopack.js');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// 1x1 JPEG 대신 아무 바이트 (앱은 내용을 안 봄)
const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const b64 = Buffer.from(bytes).toString('base64');
const pack = {
  t: 1, rok: true, rates: { lift: 10000 }, presets: [{ n: '테스트 서랍장', p: 16500 }],
  items: [{ id: 3001, d: '2026-12-12', c: '가*', p: '테스트 서랍장', q: 1, fee: 16500, s: false }],
  plans: [
    { id: 4001, d: '2026-12-12', c: '가*', w: '10330000001234', st: 'done', rid: 3001,
      ph: [{ id: 'aaa', u: '/_blob/aaa', t: '2026-12-12 06:53:09', k: 'load' }, { id: 'bbb', u: '/_blob/bbb', t: '2026-12-12 06:53:09', k: 'load' }, { id: 'ccc', u: '/_blob/ccc', t: '2026-12-12 07:10:00' }] },
  ],
  [PACK_KEY]: [
    { pid: 4001, id: 'aaa', t: '2026-12-12 06:53:09', k: 'load', mime: 'image/jpeg', b64 },
    { pid: 4001, id: 'bbb', t: '2026-12-12 06:53:09', k: 'load', mime: 'image/jpeg', b64: 'data:image/jpeg;base64,' + b64 },
    { pid: 4001, id: 'ccc', t: '2026-12-12 07:10:00', mime: 'image/png', b64 },
    { pid: 9999, id: 'ddd', t: '2026-12-12 08:00:00', k: 'site', b64 },      // 없는 건
    { pid: 4001, id: 'eee', t: '2026-12-12 08:00:00', k: 'site', b64: '' },  // 본문 없음
  ],
};

// 떼어 내기: 원본 안 바뀜, 데이터엔 fdPhotos 없음
const { data, photos } = splitPack(pack);
assert(photos.length === 5 && !(PACK_KEY in data) && PACK_KEY in pack, '사진 묶음 떼어 냄 (원본 그대로)');
assert(splitPack({ items: [] }).photos.length === 0, '사진 없는 파일은 그대로');

// 가져오기 미리보기: 앱 데이터에 fdPhotos가 안 섞임
const D = load();
const pv = importPreview(D, JSON.stringify(pack));
assert(pv.photos.length === 5 && pv.proto, '미리보기에 사진 5장, 기록장 형식');
applyImport(D, pv, { settings: true });
assert(!(PACK_KEY in D) && D.plans.length === 1 && D.plans[0].id === '4001', '앱 데이터에 사진 본문 안 들어감, 예정 id 문자열');

// 시각
const t = protoTime('2026-12-12 06:53:09'), d = new Date(t);
assert(d.getFullYear() === 2026 && d.getMonth() === 11 && d.getDate() === 12 && d.getHours() === 6 && d.getMinutes() === 53 && d.getSeconds() === 9, '기록장 시각 → 현지 시각 ms');
assert(Number.isNaN(protoTime('어제')), '모르는 시각은 NaN');

// 사진 목록
const r = packToPhotos(pv.photos, D.plans);
assert(r.list.length === 3 && r.noPlan === 1 && r.bad === 1 && r.dup === 0, `3장 넣음 · 건 없음 1 · 못 읽음 1: ${r.list.length}/${r.noPlan}/${r.bad}`);
assert(r.list.every(p => p.pid === '4001' && p.id.startsWith('kr-') && p.gps === null), '그 건(문자열 id)에 연결, id kr-');
assert(r.list[2].kind === 'site' && r.list[0].kind === 'load', '종류 없으면 배송지');
assert(r.list[2].mime === 'image/png' && r.list[0].mime === 'image/jpeg', 'mime 유지');
assert(r.list[1].b64 === b64, 'data: 앞부분 떼어 냄');
const names = r.list.map(p => p.name);
assert(new Set(names).size === 3 && names[0].endsWith('_load_1234.jpg') && names[1].endsWith('_load_1234_2.jpg'), '파일 이름 겹치지 않음: ' + names.join(', '));
assert(!names.some(n => /가/.test(n)), '파일 이름에 고객 이름 없음');

// 두 번째 가져오기: 이미 있는 사진 건너뜀
const again = packToPhotos(pv.photos, D.plans, new Set(r.list.map(p => p.id)));
assert(again.list.length === 0 && again.dup === 3, '다시 가져와도 겹치지 않음');

// 본문 되돌리기
const back = b64ToBytes(r.list[0].b64);
assert(back.length === bytes.length && back.every((v, i) => v === bytes[i]), 'base64 → 바이트 그대로');
