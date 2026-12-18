// 정산서 파일 읽기 — 라이브러리 없이 .xlsx(zip 안 XML) · .csv · 엑셀에서 복사한 글(탭 구분)을 표(2차원 배열)로.
// .xlsx 압축 풀기는 브라우저 기본 DecompressionStream('deflate-raw') (갤럭시 크롬 80+, Node 18+).

const td = new TextDecoder();

// zip 안 파일 목록 { 이름: () => Promise<Uint8Array> }
export function unzip(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip 아님');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const files = {};
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = td.decode(u.subarray(p + 46, p + 46 + nl));
    files[name] = async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      const data = u.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8) throw new Error('지원 안 하는 압축');
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(s).arrayBuffer());
    };
    p += 46 + nl + xl + cl;
  }
  return files;
}

const ent = s => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, k) =>
  ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[k.toLowerCase()] ??
    String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : +k.slice(1))));
// <t>들 이어 붙이기 (서식 들어간 글자는 <r><t>로 쪼개져 있음, 발음 표시 <rPh>는 뺌)
const texts = x => [...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => ent(m[1])).join('');

// 큰 숫자(운송장 12~13자리)가 1.23E+12 꼴로 저장돼도 숫자 그대로
export function numStr(s) {
  if (!/e/i.test(s)) return s;
  const x = Number(s);
  return Number.isFinite(x) && Math.abs(x) >= 1 ? x.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 6 }) : s;
}

const colNo = ref => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };

export function sheetXml(xml, shared = []) {
  const rows = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = [];
    let ci = 0;
    for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = cm[1], body = cm[2] || '';
      const ref = /\br="([A-Z]+\d*)"/.exec(at);
      if (ref) ci = colNo(ref[1]);
      const t = (/\bt="(\w+)"/.exec(at) || [])[1];
      const vv = /<v>([\s\S]*?)<\/v>/.exec(body);
      let val = '';
      if (t === 's') val = shared[+vv?.[1]] ?? '';
      else if (t === 'inlineStr') val = texts(body);
      else if (vv) val = t === 'str' || t === 'e' ? ent(vv[1]) : t === 'b' ? vv[1] : numStr(vv[1]);
      r[ci++] = val;
    }
    const rn = /\br="(\d+)"/.exec(rm[1]);
    if (rn) rows[+rn[1] - 1] = r; else rows.push(r);
  }
  return Array.from(rows, r => Array.from(r || [], c => c ?? ''));
}

export async function readXlsx(buf) {
  const z = unzip(buf);
  const get = async k => (z[k] ? td.decode(await z[k]()) : '');
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  // 시트 순서는 workbook.xml → rels 로 파일 찾기 (없으면 sheet1.xml부터)
  const wb = await get('xl/workbook.xml');
  const rels = await get('xl/_rels/workbook.xml.rels');
  const target = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1], tg = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && tg) target[id] = tg.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  let paths = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const id = /r:id="([^"]+)"/.exec(m[0])?.[1];
    return target[id] ? 'xl/' + target[id] : null;
  }).filter(Boolean);
  if (!paths.length) paths = Object.keys(z).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
  const sheets = [];
  for (const p of paths) sheets.push(sheetXml(await get(p), shared));
  return sheets;
}

// CSV 또는 탭 구분(엑셀에서 복사) — 따옴표 안 쉼표·줄바꿈 처리
export function readDelimited(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/\t/g) || []).length >= (first.match(/,/g) || []).length && first.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// 한국어 엑셀이 저장한 CSV는 EUC-KR(CP949)일 때가 많다
export function decodeText(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); }
  catch { return new TextDecoder('euc-kr').decode(u); }
}

// 파일 하나 → 시트 목록(표들). .xls(옛 형식)는 못 읽음
export async function readTable(name, buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0x50 && u[1] === 0x4b) return readXlsx(u);
  if (u[0] === 0xd0 && u[1] === 0xcf) throw new Error('옛 엑셀(.xls) 형식이에요. 엑셀에서 .xlsx로 다시 저장하거나, 표를 복사해 붙여넣어 주세요.');
  return [readDelimited(decodeText(u))];
}
