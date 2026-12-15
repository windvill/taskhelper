// 정산 기준. 회사 단가는 수시로 바뀌고 "최근 정산서 > 이전 정산서 > 품목별 단가표" 순으로 따른다.
// 여기 값은 기본값일 뿐이고, 실제 값은 앱의 [설정] 탭에서 고친다.

export const DEFAULT_RATES = {
  lift: 10000, // 양중비: 엘리베이터 없을 때만, (층 - 2) × 층당 금액. 수량과 무관.
  sofa: 5000,  // 내림: 소파(160cm 미만)
  bed: 20000,  // 내림: 침대 프레임
  mat: 7000,   // 내림: 매트리스·욕실장
  asm: 0,      // 조립 프로모션: 제품마다 달라서 기본 0
};

// 소파는 인원수·스툴 유무에 따라 설치비가 다르다.
export const DEFAULT_PRESETS = [
  { n: '소파 1인', fee: 16500 },
  { n: '소파 2인', fee: 24500 },
  { n: '소파 2인+스툴', fee: 30200 },
  { n: '소파 3인', fee: 30200 },
  { n: '소파 3인+스툴', fee: 35300 },
  { n: '소파 4인', fee: 41000 },
  { n: '소파 4인+스툴', fee: 43900 },
  { n: '리클라이너 1인', fee: 16500 },
  { n: '리클라이너 3인', fee: 30200 },
  { n: '리클라이너 4인', fee: 43900 },
  { n: '소파베드 2인', fee: 21600 },
  { n: '소파베드 3인', fee: 30200 },
];

const n = v => Number(v) || 0;

// 배송 기록 한 건의 금액 계산
export function calc(it, R) {
  // la·da가 숫자로 저장돼 있으면 그 금액을 쓴다 (기록장에서 옮겨 온, 예전 단가로 받은 건).
  // 앱에서 기록을 고쳐 저장하면 지워지고 지금 단가로 다시 계산된다.
  const fixed = v => typeof v === 'number' && Number.isFinite(v);
  const la = fixed(it.la) ? it.la : it.lq ? Math.max(0, n(it.fl) - 2) * n(R.lift) : 0;
  const da = fixed(it.da) ? it.da : n(it.sq) * n(R.sofa) + n(it.bq) * n(R.bed) + n(it.mq) * n(R.mat);
  const aa = it.aa != null && it.aa !== '' ? n(it.aa) : n(it.aq) * n(R.asm);
  const fee = n(it.fee);
  return { fee, la, da, aa, total: fee + la + da + aa };
}

// 제품명으로 설치비 추정 (가장 긴 이름이 맞는 프리셋 우선)
export function guessFee(name, presets) {
  const s = (name || '').replace(/\s/g, '');
  let best = null;
  for (const p of presets) {
    const k = p.n.replace(/\s/g, '');
    if (k && s.includes(k) && (!best || k.length > best.n.replace(/\s/g, '').length)) best = p;
  }
  return best ? best.fee : null;
}
