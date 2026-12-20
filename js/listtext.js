// 사전배송목록 글자 붙여넣기 → 배송 예정. API 없이(무료) 갤럭시 "글자 추출"·구글 렌즈 "텍스트 복사"로 복사한 글을 나눈다.
// 실제 목록이 어떤 모양으로 복사되는지 아직 모르므로, 칸 이름(주소: …)이 있으면 그걸 쓰고
// 없으면 글자 모양(전화번호·운송장·층·시간·주소·가려진 이름)으로 추측한다. 넣기 전에 확인 화면에서 고친다.
// DOM 없이 순수 함수라 node로 테스트한다.

const LABELS = [
  ['c', /^(고객\s*명|고객|수령인|받는\s*분|성명|이름)$/],
  ['a', /^(주소|배송지|배송\s*주소|받는\s*주소)$/],
  ['ph', /^(연락처|전화|전화번호|휴대폰|핸드폰|안심번호|tel)$/i],
  ['p', /^(상품\s*명|제품\s*명|상품|제품|품명|품목)$/],
  ['q', /^(수량|qty)$/i],
  ['w', /^(운송장\s*(번호)?|송장\s*(번호)?|invoice)$/i],
  ['on', /^(주문\s*번호|order)$/i],
  ['t', /^(배송\s*시간|시간|도착\s*예정|예정\s*시간)$/],
  ['fl', /^(층|층수)$/],
  ['m', /^(비고|특이\s*사항|요청\s*사항|메모|배송\s*메모)$/],
];

const RE = {
  ph: /(?:\+?82[-\s]?)?0(?:1[016789]|50\d|[2-6]\d|70)[-\s.]?\d{3,4}[-\s.]?\d{4}/g,
  w: /\d(?:[\d-]| (?=\d))[\d -]{8,20}\d/g,
  t: /(오전|오후)?\s*\d{1,2}\s*(?::\s*\d{2}|시(?:\s*\d{1,2}\s*분?)?)\s*(?:[-~]\s*(오전|오후)?\s*\d{1,2}\s*(?::\s*\d{2}|시(?:\s*\d{1,2}\s*분?)?)?|이후|이전|까지)?/,
  fl: /(\d{1,2})\s*층/,
  q: /(?:[x×*]\s*(\d{1,3})\b|(\d{1,3})\s*(?:개|ea|EA|세트|SET|박스|BOX))/,
  addr: /(?:[가-힣]+(?:특별시|광역시|특별자치시|시|도))?\s*[가-힣]+(?:시|군|구)\s+[가-힣0-9]+(?:로|길|동|읍|면|리)(?=\s|\d|$)/,
  addr2: /\d+\s*동\s*\d+\s*호|아파트|빌라|오피스텔|번지/,
  name: /^[가-힣*＊○]{2,5}(?:\s*(?:님|고객님))?$/,
  memo: /요청|주의|부재|경비실|문\s*앞|연락\s*후|전화\s*후|사다리|엘리베이터|엘베|계단|분리|회수|철거|수거/,
  seq: /^\s*(?:no\.?\s*)?\d{1,3}\s*(?:[.)]|번째|번|건)?\s*$/i,
};

const digits = s => String(s).replace(/\D/g, '');
const isWaybill = s => { const d = digits(s); return d.length >= 10 && d.length <= 16 && !/^0(1[016789]|50)/.test(d); };

// "주소: 서울…" / "주소 서울…" → ['a', '서울…']
function labeled(line) {
  const m = /^\s*([가-힣A-Za-z ]{1,8}?)\s*[:：]\s*(.*)$/.exec(line);
  if (!m) return null;
  for (const [k, re] of LABELS) if (re.test(m[1].trim())) return [k, m[2].trim()];
  return null;
}

// 한 줄이 무엇인지: 'w' | 'ph' | 'a' | 'c' | 't' | 'm' | 'p' | 'seq' | ''
export function kindOfLine(line) {
  const s = line.trim();
  if (!s) return '';
  if (RE.seq.test(s)) return 'seq';
  const L = labeled(s); if (L) return L[0];
  const noPh = s.replace(RE.ph, ' ').trim();
  if (noPh.length < s.length && !/[가-힣]{2}/.test(noPh)) return 'ph';
  const ws = (s.match(RE.w) || []).filter(isWaybill);
  if (ws.length && s.replace(RE.w, '').replace(/[\s,/·|]/g, '').length <= 4) return 'w';
  if (RE.addr.test(s) || (RE.addr2.test(s) && /\d/.test(s))) return 'a';
  if (RE.name.test(s) && (/[*＊○]/.test(s) || s.length <= 4)) return 'c';
  if (RE.t.test(s) && s.replace(RE.t, '').replace(/[\s()~-]/g, '').length <= 3) return 't';
  if (RE.memo.test(s)) return 'm';
  if (/[가-힣A-Za-z]/.test(s)) return 'p';
  return '';
}

// 차례로 늘어나는 번호 줄 위치 (1, 2, 3 … 또는 3, 4, 5 …)
function seqStarts(lines, kinds) {
  const st = new Set(); let last = null;
  lines.forEach((s, i) => {
    if (kinds[i] !== 'seq') return;
    const n = parseInt(s, 10);
    if (last === null || n === last + 1) { st.add(i); last = n; }
  });
  return st;
}

const blank = () => ({ c: '', a: '', ph: '', p: '', q: 1, fl: '', w: '', on: '', t: '', m: '' });
const add = (o, k, v) => { v = String(v).trim(); if (!v) return; o[k] = o[k] ? (k === 'a' || k === 'm' || k === 'p' ? `${o[k]} ${v}` : `${o[k]}, ${v}`) : v; };

// 한 건의 줄들 → 배송 예정 한 건
function fill(lines) {
  const o = blank();
  for (const raw of lines) {
    const s = raw.trim(); if (!s) continue;
    const L = labeled(s);
    if (L) {
      const [k, v] = L;
      if (k === 'q') o.q = +digits(v) || 1;
      else if (k === 'fl') o.fl = +digits(v) || '';
      else if (k === 'w') add(o, 'w', /\?/.test(v) ? v.replace(/\s+/g, '') : (v.match(RE.w) || [v]).map(digits).join(', ')); // ? = 안 보인 글자, 확인 화면에서 고치게 그대로 둠
      else if (k === 'ph') add(o, 'ph', (v.match(RE.ph) || [v]).join(', '));
      else add(o, k, v);
      continue;
    }
    const k = kindOfLine(s);
    if (k === 'seq') { const n = parseInt(s, 10); if (o.p && o.q === 1 && n > 0 && n < 100) o.q = n; continue; } // 표의 수량 칸
    if (!k) continue;
    if (k === 'w') { add(o, 'w', s.match(RE.w).filter(isWaybill).map(digits).join(', ')); continue; }
    if (k === 'ph') { add(o, 'ph', s.match(RE.ph).join(', ')); continue; }
    // 한 줄에 여러 가지가 섞여 있으면 떼어 낸다 (전화·운송장·시간)
    let rest = s;
    for (const m of rest.match(RE.ph) || []) { add(o, 'ph', m); rest = rest.replace(m, ' '); }
    for (const m of (rest.match(RE.w) || []).filter(isWaybill)) { add(o, 'w', digits(m)); rest = rest.replace(m, ' '); }
    rest = rest.replace(/\s+/g, ' ').trim();
    rest = rest.replace(/\s*(?:고객님|님)$/, '');
    // 맨 앞에 가려진 이름(한*영)이 붙어 있으면 떼어 낸다
    const nm = /^([가-힣]{1,3}[*＊○][가-힣*＊○]{0,3})(?:\s*(?:고객님|님))?\s+(.+)$/.exec(rest);
    if (nm && !o.c) { o.c = nm[1]; rest = nm[2]; }
    const kk = rest === s ? k : kindOfLine(rest);
    if (kk === 'a') { add(o, 'a', rest); const f = RE.fl.exec(rest); if (f && !o.fl) o.fl = +f[1]; }
    else if (kk === 'c') { if (!o.c) o.c = rest.replace(/\s*(고객님|님)$/, ''); else add(o, 'm', rest); }
    else if (kk === 't') { if (!o.t) o.t = rest; }
    else if (kk === 'm') add(o, 'm', rest);
    else if (kk === 'p') {
      const q = RE.q.exec(rest);
      if (q) { o.q = +(q[1] || q[2]) || 1; rest = rest.replace(q[0], '').trim(); }
      if (!o.p) o.p = rest; else add(o, 'm', rest);
    }
  }
  if (!o.fl) { const f = RE.fl.exec(o.m) || RE.fl.exec(o.a); if (f) o.fl = +f[1]; }
  return o;
}

// 글 전체 → 건 목록. 나누는 기준:
//  1) 칸 이름이 있으면 같은 칸 이름(예: 고객명)이 다시 나올 때 새 건
//  2) 없으면 운송장 줄 기준 — 첫 운송장이 주소보다 먼저 나오면 운송장이 건의 시작, 아니면 끝
//  3) 번호만 있는 줄(1, 2. 3) …)도 새 건
// 글자 인식(OCR)·표에서 복사한 글 다듬기:
//  - 표 칸 구분(| 또는 공백 3칸 이상)은 줄로 나눔
//  - "가 짜 시 테 스 트" 처럼 한 글자씩 띄어 읽힌 건 붙임
//  - "1. 9:30-10:30" 처럼 번호가 붙은 줄은 번호 줄 + 나머지로
// Claude 채팅 등에서 복사한 글의 마크다운 꾸밈 떼기: ``` 줄·--- 줄·표 구분 줄은 버리고(null),
// 머리글 #, 줄 앞 글머리표(- • · 또는 "* "), **굵게**·__굵게__·`코드` 표시는 지운다.
// 가려진 이름의 *(김*수)는 그대로 둔다 (** 두 개 또는 "* " 글머리표만 지움).
export function stripMd(line) {
  if (/^\s*(?:```|~~~)/.test(line) || /^\s*(?:[-=_*]\s*){3,}$/.test(line) || /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line)) return null;
  return line
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*(?:[-•·▪◦]|\*(?=\s))\s+/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*>\s?/, '');
}

export function cleanLines(text) {
  const out = [];
  for (let line of String(text || '').replace(/\r/g, '').split('\n')) {
    line = stripMd(line); if (line === null) continue;
    line = line.replace(/[｜¦]/g, '|').replace(/(^|\s)ㅣ(?=\s|[가-힣*])/g, '$1|'); // 글자 인식이 표 선을 'ㅣ'로 읽음
    for (let cell of line.split(/\s*\|\s*|\s{3,}/)) {
      cell = cell.trim();
      if (!cell) continue;
      // 한 글자씩 띄어진 한글 3개 이상 → 붙임
      cell = cell.replace(/(?:^|\s)((?:[가-힣]\s){2,}[가-힣])(?=\s|$)/g, m => (m[0] === ' ' ? ' ' : '') + m.replace(/\s/g, '')
        .replace(/([가-힣])(시|군|구|읍|면|리|로|길)(?=[가-힣])/g, '$1$2 ')); // 붙인 뒤 주소 낱말 사이는 다시 띄움
      const sq = /^(\d{1,3})\s*[.)]\s*(?=\S)(.+)$/.exec(cell);
      if (sq && (!/^\d/.test(sq[2]) || /^\d{1,2}\s*[:시]/.test(sq[2]))) { out.push(sq[1] + '.'); cell = sq[2].trim(); }
      out.push(cell);
    }
  }
  return out;
}

export function parseListText(text) {
  const lines = cleanLines(text);
  if (!lines.length) return [];
  const kinds = lines.map(kindOfLine);
  const lab = lines.map(labeled);
  const groups = [];
  let cur = [];
  const push = () => { if (cur.length) groups.push(cur); cur = []; };

  const firstLabel = lab.find(Boolean)?.[0];
  const labelCount = lab.filter(Boolean).length;
  if (firstLabel && labelCount >= 2 && lab.filter(x => x && x[0] === firstLabel).length >= 1) {
    // 첫 칸 이름 앞의 안내 문장("사진에서 3건 읽었어요")은 버리고, 맨 끝의 "…요." "…니다." 문장도 버린다
    const first = lab.findIndex(Boolean);
    let last = lines.length - 1;
    while (last > first && !lab[last] && /(?:요|니다)[.!]\s*$/.test(lines[last])) last--;
    lines.forEach((s, i) => { if (i < first && kinds[i] !== 'seq') return; if (i > last) return; if ((lab[i] && lab[i][0] === firstLabel && cur.some(l => labeled(l)?.[0] === firstLabel)) || kinds[i] === 'seq') push(); cur.push(s); });
    push();
  } else if (seqStarts(lines, kinds).size >= 2) {
    // 번호(1. 2. 3.)가 차례로 있으면 번호로만 나눈다 (운송장 뒤에 오는 비고도 같은 건에).
    // 차례가 아닌 숫자 줄(표의 수량 칸 등)은 건 안에 남긴다.
    const st = seqStarts(lines, kinds);
    lines.forEach((s, i) => { if (st.has(i)) push(); else cur.push(s); });
    push();
  } else {
    const fw = kinds.indexOf('w'), fa = kinds.indexOf('a');
    const wFirst = fw >= 0 && (fa < 0 || fw < fa);
    lines.forEach((s, i) => {
      const k = kinds[i];
      const hasW = k === 'w' || (s.match(RE.w) || []).some(isWaybill);
      if (k === 'seq') { push(); return; }
      if (wFirst && hasW && kinds[i - 1] !== 'w' && cur.some(l => (l.match(RE.w) || []).some(isWaybill))) push();
      cur.push(s);
      if (!wFirst && hasW) {
        // 운송장이 끝: 다음 줄도 운송장이면(박스 여러 개) 같이 붙인다
        const nx = kinds[i + 1];
        if (nx !== 'w') push();
      }
    });
    push();
  }
  // 운송장·이름·주소가 하나도 없는 조각(뒤에 붙은 비고 등)은 앞 건에 붙인다
  const merged = [];
  for (const g of groups) {
    const ks = g.map(kindOfLine);
    if (merged.length && !ks.some(k => k === 'w' || k === 'c' || k === 'a') && !g.some(l => (l.match(RE.w) || []).some(isWaybill))) merged[merged.length - 1].push(...g);
    else merged.push(g);
  }
  return merged.map(fill).filter(o => o.c || o.a || o.w || o.p);
}
