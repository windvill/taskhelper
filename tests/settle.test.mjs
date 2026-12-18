// 정산 대조 검사 — 가짜 정산서(.xlsx를 테스트 안에서 만듦)와 가짜 기록. 실행: node tests/settle.test.mjs
import { deflateRawSync } from 'node:zlib';
import { readTable, readDelimited, numStr, sheetXml } from '../js/xlsx.js';
import { parseRows, reconcile, toDate, toAmt, kindOf, mainMonth, issueText } from '../js/settle.js';
import { calc } from '../js/rates.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// --- 아주 작은 zip 만들기 (deflate + stored 섞어서)
function zip(files) {
  const enc = new TextEncoder(), loc = [], cen = [];
  let off = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const raw = enc.encode(text), method = i % 2 ? 0 : 8, data = method === 8 ? deflateRawSync(raw) : raw, nb = enc.encode(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(method, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    loc.push(h, nb, data); cen.push(c, nb); off += 30 + nb.length + data.length;
  });
  const cd = Buffer.concat(cen), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cen.length / 2, 8); e.writeUInt16LE(cen.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...loc, cd, e]);
}
const HEAD = ['Date', 'loginid', '구분', 'Ordernumber', 'Invoicenumber', '상품명', '단가코드', '비용'];
// 모두 가짜 번호
const ROWS = [
  [46000, 'test1', '설치', '10000000001', '500000000001', '가짜 소파 3인', 'S3', 30200],     // 맞음
  [46000, 'test1', '양중', '10000000001', '500000000001', '가짜 소파 3인', 'LF', 20000],     // 맞음 (4층)
  ['2025-12-02', 'test2', '설치', '10000000002', '500000000002', '가짜 침대', 'B1', 23400],  // 양중 누락 (내 기록 5층)
  ['2025.12.03', 'test2', '설치', '10000000003', '500000000003', '가짜 식탁', 'T1', 18000],  // 단가 차이 (내 20000)
  ['20251204', 'test1', '설치', '10000000009', '500000000009', '가짜 의자', 'C1', 9000],     // 정산서에만
  ['2025-12-05', 'test1', '설치', '', '500000001234', '가짜 책장', 'K1', 15000],             // 끝 4자리로 맞음
  ['2025-12-05', 'test1', '내림', '', '500000001234', '가짜 책장', 'DN', 7000],              // 내림 맞음
  ['2025-11-28', 'test1', '설치', '10000000007', '', '가짜 서랍', 'D1', 12000],              // 지난달 기록
  ['2025-12-31', 'test1', '패널티', '', '', '지연', '', -5000],                               // 주문 없는 차감
  ['', '', '', '', '', '', '합계', 129600],                                                  // 합계 줄 (빼야 함)
];
let ss = [];
const si = s => { let i = ss.indexOf(s); if (i < 0) { ss.push(s); i = ss.length - 1; } return i; };
const col = i => String.fromCharCode(65 + i);
const xmlRow = (r, n) => `<row r="${n}">${r.map((v, i) => v === '' ? '' : typeof v === 'number'
  ? `<c r="${col(i)}${n}"><v>${v}</v></c>` : `<c r="${col(i)}${n}" t="s"><v>${si(v)}</v></c>`).join('')}</row>`;
const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>12월 정산서 &amp; 가짜</t></is></c></row>${[HEAD, ...ROWS].map((r, i) => xmlRow(r, i + 3)).join('')}</sheetData></worksheet>`;
const sst = `<sst>${ss.map(s => `<si><t>${s.replace(/&/g, '&amp;')}</t></si>`).join('')}</sst>`;
const file = zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="정산" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': sheet,
  'xl/sharedStrings.xml': sst,
});

const tables = await readTable('x.xlsx', file);
ok(tables.length === 1 && tables[0][0][0] === '12월 정산서 & 가짜' && tables[0][2][0] === 'Date', 'xlsx 읽기: 제목줄·머리줄');
ok(numStr('5.00000000001E+11') === '500000000001', '지수 표기 운송장 복원');
ok(sheetXml('<row r="1"><c r="C1"><v>7</v></c></row>')[0].join('|') === '||7', '빈 칸 건너뛴 열 위치');
ok(toDate(46000) === '2025-12-09' && toDate('2025.12.3') === '2025-12-03' && toDate('20251204') === '2025-12-04', '날짜 형식들');
ok(toAmt('30,200원') === 30200 && toAmt('(5,000)') === -5000 && toAmt('abc') === null, '금액 형식들');
ok(kindOf({ k: '설치', p: '조립식 선반' }) === 'fee' && kindOf({ k: '양중비' }) === 'lift' && kindOf({ code: '내림서비스' }) === 'down' && kindOf({ k: '패널티' }) === 'etc', '줄 종류');

const P = parseRows(tables);
ok(P && P.rows.length === 9, '정산 줄 9개 (합계 줄 뺌): ' + P?.rows.length);
ok(mainMonth(P.rows) === '2025-12', '정산 달');

const R = { lift: 10000, sofa: 5000, bed: 20000, mat: 7000, asm: 0 };
const items = [
  { id: 'a', d: '2025-12-09', p: '가짜 소파 3인', on: '10000000001', w: '5000-0000-0001', fee: 30200, fl: 4, lq: 1 },
  { id: 'b', d: '2025-12-02', p: '가짜 침대', on: '10000000002', w: '500000000002', fee: 23400, fl: 5, lq: 1 },
  { id: 'c', d: '2025-12-03', p: '가짜 식탁', on: '10000000003', fee: 20000 },
  { id: 'd', d: '2025-12-05', p: '가짜 책장', w: '1234', fee: 15000, mq: 1 },
  { id: 'e', d: '2025-12-06', p: '가짜 협탁', on: '10000000004', fee: 11000 },  // 정산서에 없음
];
const all = [...items, { id: 'z', d: '2025-11-28', p: '가짜 서랍', on: '10000000007', fee: 12000 }];
const res = reconcile(items, all, P.rows, it => calc(it, R));
ok(res.ok.length === 2 && res.ok.map(g => g.items[0].id).sort().join() === 'a,d', '맞는 건: a(양중 포함), d(끝 4자리+내림)');
ok(res.missing.length === 1 && res.missing[0].items[0].id === 'e', '정산서에 없는 건: e');
const b = res.diff.find(g => g.items[0].id === 'b'), c = res.diff.find(g => g.items[0].id === 'c');
ok(b && b.issues.length === 1 && b.issues[0].k === 'lift' && b.issues[0].gone && b.issues[0].mine === 30000, '양중 누락: b 5층 30,000');
ok(c && c.issues[0].k === 'fee' && c.issues[0].mine === 20000 && c.issues[0].co === 18000, '단가 차이: c');
ok(res.extras.length === 1 && res.extras[0].key === '10000000009', '정산서에만: 의자');
ok(res.other.length === 1 && res.other[0].items[0].id === 'z', '지난달 기록과 맞음');
ok(res.loose.length === 1 && res.loose[0].amt === -5000 && res.tot.etc === -5000, '주문 없는 차감 줄');
ok(res.tot.total === 129600 && res.tot.byLid.test1 === 88200 && res.tot.byLid.test2 === 41400, '정산서 합계·계정별: ' + JSON.stringify(res.tot.byLid));
ok(res.count.lift === 1 && res.count.price === 1 && res.count.down === 0, '건수 요약 ' + JSON.stringify(res.count));
const txt = issueText('2025-12', res, n => n + '원');
ok(txt.includes('10000000004') && txt.includes('양중 30000원 없음') && txt.includes('설치비 정산 18000원') && !txt.includes('가*'), '문의 글:\n' + txt);

// 한 주문에 제품 2개 → 합쳐서 비교
const two = [{ id: 'm1', d: '2025-12-10', p: 'A', on: '10000000020', fee: 10000 }, { id: 'm2', d: '2025-12-10', p: 'B', on: '10000000020', fee: 5000 }];
const r2 = reconcile(two, two, [{ d: '2025-12-10', on: '10000000020', w: '', k: '설치', amt: 15000 }], it => calc(it, R));
ok(r2.ok.length === 1 && r2.ok[0].items.length === 2, '한 주문 여러 제품 합쳐 비교');

// CSV(EUC-KR 아님 UTF-8, 따옴표 안 쉼표) · 붙여넣기(탭)
const csv = '\uFEFFDate,loginid,구분,Ordernumber,Invoicenumber,상품명,단가코드,비용\n2025-12-01,t,설치,1,500000000001,"소파, 3인",S,"30,200"\n';
const P2 = parseRows([readDelimited(csv)]);
ok(P2.rows.length === 1 && P2.rows[0].p === '소파, 3인' && P2.rows[0].amt === 30200, 'CSV 따옴표');
const P3 = parseRows([readDelimited('Date\t구분\tInvoicenumber\t비용\n2025-12-01\t설치\t500000000001\t30200')]);
ok(P3.rows.length === 1 && P3.rows[0].w === '500000000001', '엑셀 복사(탭) 붙여넣기');
const euc = new Uint8Array([0xb1, 0xb8, 0xba, 0xd0, 0x2c, 0xba, 0xf1, 0xbf, 0xeb]); // "구분,비용" EUC-KR
ok((await readTable('a.csv', euc))[0][0].join() === '구분,비용', 'EUC-KR CSV');
let err = ''; try { await readTable('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])); } catch (e) { err = e.message; }
ok(err.includes('.xlsx'), '옛 .xls 안내');
