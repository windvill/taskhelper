// 상차 체크: 박스 바코드 → 주문 찾기 → 박스 단위 상차 기록. DOM 없이 순수 함수라 node로 테스트한다.
// 박스마다 바코드가 다르고, 어느 주문인지는 운송장번호(끝 4자리)로 연결된다.
import { boxes, loaded } from './plan.js';

export const digits = s => String(s ?? '').replace(/\D/g, '');

// 예정 한 건의 운송장번호들 (쉼표·슬래시·공백으로 여러 개). 숫자만 남긴다.
export const waybills = p => String(p.w || '').split(/[,/\s]+/).map(digits).filter(x => x.length >= 4);

// 바코드(또는 손으로 넣은 숫자)로 주문 찾기.
//  1) 바코드 안에 운송장번호 전체가 들어 있음 (가장 확실)
//  2) 바코드 끝 4자리 = 운송장 끝 4자리
//  3) 숫자 4자리만 넣었으면 그 4자리로
// 결과: { hits: [plan...], how: 'full'|'last4'|'' }  — hits가 2개 이상이면 사람이 고른다.
export function matchCode(code, plans) {
  const c = digits(code);
  if (c.length < 4) return { hits: [], how: '' };
  const live = plans.filter(p => p.st !== 'done' && p.st !== 'skip');
  const full = live.filter(p => waybills(p).some(w => w.length >= 8 && (c.includes(w) || (c.length >= 8 && w.includes(c)))));
  if (full.length) return { hits: full, how: 'full' };
  const t = c.slice(-4);
  const l4 = live.filter(p => waybills(p).some(w => w.endsWith(t)));
  return { hits: l4, how: l4.length ? 'last4' : '' };
}

// 스캔한 박스 하나를 상차로 기록. 같은 코드를 두 번 찍으면 'dup'.
// 박스 수보다 많이 찍히면 박스 수를 늘린다(grew) — 목록의 박스 수가 틀린 경우.
// code가 없으면(손으로 4자리 넣음) 코드 없이 한 상자 올린다. 이미 다 실었으면 'full'.
export function scanBox(p, code) {
  const lc = Array.isArray(p.lc) ? p.lc.slice() : [];
  const raw = String(code ?? '').trim();
  if (raw && lc.includes(raw)) return { res: 'dup', lb: loaded(p), bxn: boxes(p) };
  const n = loaded(p);
  if (!raw && n >= boxes(p)) return { res: 'full', lb: n, bxn: boxes(p) };
  let grew = false;
  if (n + 1 > boxes(p)) { p.bxn = n + 1; grew = true; }
  if (raw) { lc.push(raw); p.lc = lc; }
  p.lb = n + 1;
  p.ld = p.lb >= boxes(p) ? 1 : 0;
  return { res: grew ? 'grew' : 'ok', lb: p.lb, bxn: boxes(p) };
}

// 그날 아직 덜 실은 건 (스캔 화면 아래 "남은 것" 목록)
export const notLoaded = plans => plans.filter(p => p.st !== 'done' && p.st !== 'skip' && loaded(p) < boxes(p));
