import { load, save, uid, importPreview, applyImport, exportJSON } from './store.js';
import { calc } from './rates.js';
import { groupKey, boxes, loaded, sortByTime, daySummary, toggleCs, monthCal, SHEET_HEAD, sheetRows } from './plan.js';
import { matchCode, scanBox, notLoaded } from './load.js';
import { startScanner, beep } from './scanner.js';
import { KINDS, kindLabel, fmtTime, fmtGps, gpsOk, photoName, defaultKind, photoSummary } from './photo.js';
import { putPhoto, delPhoto, photosOf, photoCounts, storageInfo, askPersist, allPhotos } from './photodb.js';
import { packToPhotos, b64ToBytes } from './photopack.js';
import { blobWithExif } from './exif.js';
import { parseListText } from './listtext.js';
import { readPhotos } from './ocrlocal.js';
import { startCamera, watchGps, stampImage, stampFile } from './camera.js';
import { cloud, initCloud, syncSoon, syncNow, login, signup, logout, fetchPhotoBlob, photoDeleted, cloudLabel } from './cloud.js';
import { readTable, readDelimited } from './xlsx.js';
import { parseRows, mainMonth, reconcile, issueText, kindName } from './settle.js';
import { feeBook, feeFor, liftRate, presetDiffs, fillable } from './ratebook.js';
import { stopsOf, leftStops, chunks, naverRouteHref, naverOneHref, NAVER_MAX } from './route.js';
import { NAV_APPS, DEFAULT_SMS, phones, fmtPhone, telHref, smsHref, fillSms, navHref, isAndroid } from './contact.js';

const D = load();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (Math.round(n) || 0).toLocaleString('ko-KR') + '원';
const ymd = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const addDays = (s, k) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + k); return ymd(d); };
const today = () => ymd(new Date());
const WD = '일월화수목금토';
const dlabel = s => { const [y, m, d] = s.split('-').map(Number); const t = today(); return `${s === t ? '오늘 ' : s === addDays(t, 1) ? '내일 ' : ''}${m}월 ${d}일 (${WD[new Date(y, m - 1, d).getDay()]})`; };

const S = {
  view: localStorage.getItem('fd-view') || 'plan',
  ym: localStorage.getItem('fd-ym') || today().slice(0, 7),
  pd: localStorage.getItem('fd-pd') || today(),
  found: null,
  cd: null,
  review: null,
  pc: {},      // 건별 사진 수 (IndexedDB에서 읽어 둠)
  pall: 0,     // 앱 안 사진 전체 수
};

function commit() {
  save(D); syncSoon();
  localStorage.setItem('fd-view', S.view);
  localStorage.setItem('fd-ym', S.ym);
  localStorage.setItem('fd-pd', S.pd);
  render();
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1800);
}

// ---------- 헤더 (월 합계) ----------
// 정산서에서 읽은 제품별 설치비 (최근 정산서 > 이전 정산서 > 자주 하는 제품)
const book = () => feeBook(D.stl, D.items);

function monthItems(ym = S.ym) { return D.items.filter(i => (i.d || '').startsWith(ym)); }
function sums(list) {
  const s = { n: 0, fee: 0, la: 0, da: 0, aa: 0, total: 0, days: new Set(), lifts: 0, byFloor: {} };
  for (const it of list) {
    const c = calc(it, D.rates);
    s.n++; s.fee += c.fee; s.la += c.la; s.da += c.da; s.aa += c.aa; s.total += c.total; s.days.add(it.d);
    if (c.la > 0) { s.lifts++; s.byFloor[it.fl] = (s.byFloor[it.fl] || 0) + 1; }
  }
  return s;
}
function renderHead() {
  const [y, m] = S.ym.split('-');
  $('#mLabel').textContent = `${y}년 ${+m}월`;
  const s = sums(monthItems());
  $('#mTotal').textContent = won(s.total);
  const cl = cloudLabel();
  $('#mSub').textContent = `${s.n}건 · 근무 ${s.days.size}일 · 양중 ${s.lifts}건${cl ? '  ' + cl : ''}`;
}

// ---------- 배송 예정 ----------
const CS = [['ok', '통화완료'], ['no', '전화안됨'], ['msg', '문자남김'], ['pre', '배송전 전화'], ['emp', '빈집']];

function plansOf(d) {
  const list = D.plans.filter(p => p.d === d).sort((a, b) => (a.o ?? 0) - (b.o ?? 0) || String(a.id).localeCompare(String(b.id)));
  const groups = [];
  const map = new Map();
  for (const p of list) {
    const k = groupKey(p);
    if (!map.has(k)) { const g = { k, items: [] }; map.set(k, g); groups.push(g); }
    map.get(k).items.push(p);
  }
  return groups;
}

function renumber(d) {
  let o = 0;
  for (const g of plansOf(d)) for (const p of g.items) p.o = o++;
}

function renderPlan() {
  document.querySelectorAll('.datebar button').forEach(b => b.classList.toggle('on', addDays(today(), +b.dataset.dd) === S.pd));
  $('#pDate').value = S.pd;
  const isTomorrow = S.pd === addDays(today(), 1);
  const groups = plansOf(S.pd);
  const dayItems = D.plans.filter(p => p.d === S.pd);
  const sm = daySummary(dayItems);

  let h = `<div class="day"><span>${dlabel(S.pd)}${sm.n ? ` · ${sm.homes < sm.n ? sm.homes + '곳 ' : ''}${sm.n}건 중 ${sm.done} 완료` : ''}</span><span class="sp"></span>${sm.n ? '<button class="btn sm" data-act="map">🗺 지도</button>' : ''}${sm.n > 1 ? '<button class="btn sm" data-act="tsort">시간순</button>' : ''}</div>`;
  if (sm.n) h += `<div class="sumline">${[sm.skip ? `미배송 ${sm.skip}` : '', sm.noCall ? `<b class="red">전화안됨 ${sm.noCall}</b>` : '', sm.boxIn ? `상차 ${sm.boxIn}/${sm.boxAll}` : ''].filter(Boolean).join(' · ')}</div><div class="prog"><i style="width:${sm.pct}%"></i></div>`;
  if (sm.n && sm.done + sm.skip < sm.n) h += `<div class="row"><button class="btn main scanbtn" data-act="scan">📷 상차 바코드 스캔${sm.boxAll ? ` · ${sm.boxIn}/${sm.boxAll}` : ''}</button></div>`;
  if (!groups.length) h += `<div class="empty">이 날짜에 배송 예정이 없어요</div>`;
  groups.forEach((g, gi) => {
    const f = g.items[0];
    const allDone = g.items.every(p => p.st !== 'todo' && p.st);
    const cs = (f.cs || '').split(' ').filter(Boolean);
    const warn = cs.includes('no') && !allDone;
    h += `<div class="card ${allDone ? 'done' : ''} ${warn ? 'warn' : ''} ${g.items.some(p => p.id === S.found) ? 'found' : ''}" data-g="${esc(g.k)}">
      <div class="ch"><span class="num">${gi + 1}</span>
        <div class="sp"><div class="name">${esc(f.c) || '(이름 없음)'} ${f.fl ? `<span class="tag">${esc(f.fl)}층</span>` : ''}</div>
        <div class="addr">${esc(f.a)}</div></div>
        <button class="btn sm mv" data-act="up" aria-label="위로">▲</button><button class="btn sm mv" data-act="down" aria-label="아래로">▼</button>
      </div>${contactRow(g)}`;
    if (isTomorrow) {
      h += `<div class="row"><input class="f" style="margin:0;flex:1;padding:6px 10px;min-height:48px;font-size:16px;border:1px solid var(--line);border-radius:10px" data-act="time" inputmode="text" placeholder="배송 시간 (예: 9:30-10:30)" value="${esc(f.t)}"></div>
      <div class="chips">${CS.map(([k, l]) => `<button class="chip ${cs.includes(k) ? 'on' : ''}" data-act="cs" data-k="${k}">${l}</button>`).join('')}</div>`;
    } else if (f.t || cs.length) {
      h += `<div class="chips">${f.t ? `<span class="tag">${esc(f.t)}</span>` : ''}${cs.map(k => `<span class="tag ${k === 'no' || k === 'emp' ? 'no' : 'ok'}">${CS.find(c => c[0] === k)?.[1] || k}</span>`).join('')}</div>`;
    }
    if (f.m) h += `<div class="addr" style="margin-top:6px">📝 ${esc(f.m)}</div>`;
    for (const p of g.items) {
      const bxn = boxes(p), lb = loaded(p), rec = p.st === 'done' && p.rid && D.items.find(i => i.id === p.rid);
      h += `<div class="prod" data-id="${p.id}">
        <div class="ch"><div class="sp"><b>${esc(p.p) || '(제품명 없음)'}</b> ×${p.q || 1}
          <div class="meta">운송장 ${esc(p.w) || '-'}${p.on ? ` · 주문 ${esc(p.on)}` : ''}${p.pics?.length && !S.pc[p.id] ? ` · 기록장 사진 ${p.pics.length}장(앱에 아직 없음)` : ''}</div>
          ${p.on ? '' : '<button class="need" data-act="edit">+ 주문번호 입력</button>'}</div>
          ${D.prefs.photoBtn === 1 ? `<button class="btn sm pbtn ${S.pc[p.id] ? 'has' : ''}" data-act="photo" aria-label="사진">📷${S.pc[p.id] ? ' ' + S.pc[p.id] : ''}</button>` : ''}<button class="btn sm" data-act="edit">수정</button></div>
        ${p.st === 'done' || p.st === 'skip' ? '' : `<div class="chips">${Array.from({ length: bxn }, (_, i) => `<button class="chip ${i < lb ? 'ok' : ''}" data-act="box" data-i="${i}">박스 ${i + 1}/${bxn} · ${i < lb ? '상차 ✓' : '상차 전'}</button>`).join('')}</div>`}
        <div class="fin">${p.st === 'done'
          ? `<button class="btn sm done-rec" data-act="rec">✓ 완료 · ${won(rec ? calc(rec, D.rates).total : 0)}${liftTag(p)}</button><span class="sp"></span><button class="btn sm" data-act="undo">되돌리기</button>`
          : p.st === 'skip'
            ? `<span class="tag no">미배송</span><span class="sp"></span><button class="btn sm" data-act="undo">되돌리기</button>`
            : `<button class="btn ok" data-act="done">✓ 배송 완료</button><button class="btn" data-act="skip">미배송</button>`}</div>
      </div>`;
    }
    h += `</div>`;
  });
  $('#planList').innerHTML = h;
  renderReview();
  if (S.found) setTimeout(() => document.querySelector('.card.found')?.scrollIntoView({ block: 'center' }), 50);
}

function planAction(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const card = b.closest('.card'); const g = plansOf(S.pd).find(x => x.k === card?.dataset.g);
  const prodEl = b.closest('.prod'); const p = prodEl && D.plans.find(x => x.id === prodEl.dataset.id);
  const act = b.dataset.act;
  if (act === 'time') return;
  if (act === 'scan') return openScan();
  if (act === 'map') return openMap();
  if (act === 'photo') return openPhoto(p);
  if (!g && act !== 'tsort') return;
  if (act === 'up' || act === 'down') {
    const gs = plansOf(S.pd); const i = gs.indexOf(g); const j = act === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= gs.length) return;
    [gs[i], gs[j]] = [gs[j], gs[i]];
    let o = 0; for (const x of gs) for (const q of x.items) q.o = o++;
  } else if (act === 'cs') {
    const k = b.dataset.k;
    const v = toggleCs(g.items[0].cs, k);
    for (const q of g.items) q.cs = v;
  } else if (act === 'box') {
    const i = +b.dataset.i; p.lb = loaded(p) > i ? i : i + 1; p.ld = p.lb >= boxes(p) ? 1 : 0;
    if (Array.isArray(p.lc)) p.lc = p.lc.slice(0, p.lb);
  } else if (act === 'done') {
    return askLift(p, lift => finish(p, lift));
  } else if (act === 'skip') {
    p.st = 'skip';
  } else if (act === 'undo') {
    if (p.rid) D.items = D.items.filter(i => i.id !== p.rid);
    p.st = 'todo'; p.rid = null; delete p.ev;
  } else if (act === 'edit') {
    return editPlan(p);
  } else if (act === 'tsort') {
    sortByTime(D.plans.filter(x => x.d === S.pd)); toast('시간순으로 정렬했어요');
  } else if (act === 'rec') {
    const it = D.items.find(i => i.id === p.rid);
    return it ? editItem(it) : undefined;
  } else if (act === 'addph') {
    return editPlan(g.items[0]);
  }
  commit();
}

function planTime(e) {
  const inp = e.target.closest('[data-act="time"]'); if (!inp) return;
  const g = plansOf(S.pd).find(x => x.k === inp.closest('.card').dataset.g);
  for (const q of g.items) q.t = inp.value.trim();
  save(D); syncSoon();
}

// 배송 완료: 엘리베이터 유무는 현장에서야 알기 때문에 완료 누를 때 묻는다. 한 번 누르면 끝나게.
function finish(p, { lq, fl }) {
  p.st = 'done'; p.ev = lq ? 0 : 1;
  if (fl !== '' && fl != null) p.fl = fl;
  const it = { id: uid(), d: p.d, t: p.t, c: p.c, a: p.a, p: p.p, q: p.q || 1, w: p.w, on: p.on, m: p.m, ph: p.ph, fl: p.fl ?? '', lq, fee: 0 };
  const g = feeFor(p.p, it.q, book(), D.presets);
  it.fee = g.fee ?? 0;
  D.items.push(it); p.rid = it.id;
  const la = calc(it, D.rates).la;
  toast([
    '배송 기록에 추가',
    it.fee ? '설치비 ' + won(it.fee) + (g.src === 'stl' ? ` (${+g.ym.slice(5)}월 정산서)` : '') : '설치비를 입력하세요',
    la ? `양중 ${it.fl}층 ${won(la)}` : '',
  ].filter(Boolean).join(' · '));
  commit();
}

function liftTag(p) {
  const it = p.rid && D.items.find(i => i.id === p.rid);
  if (!it) return '';
  const la = calc(it, D.rates).la;
  return la ? ` · 양중 ${it.fl}층` : p.ev ? ' · 엘베 있음' : '';
}

function askLift(p, done) {
  const f = $('#dlgForm'), dlg = $('#dlg');
  const known = +p.fl || 0;
  const floors = [3, 4, 5, 6, 7, 8, 9, 10];
  const fee = n => won(calc({ lq: 1, fl: n }, D.rates).la);
  f.innerHTML = `<div class="lift"><h3>배송 완료 — ${esc(p.c) || ''} ${esc(p.p) || ''}</h3>
    <p class="q">엘리베이터가 있었나요?</p>
    <button class="btn ok yes" value="ev">엘리베이터 있음 (양중 없음)</button>
    <div class="lbl">엘리베이터 없음 → 몇 층?</div>
    <div class="floors">${floors.map(n => `<button class="btn ${n === known ? 'on' : ''}" value="fl${n}">${n}층<small>${fee(n)}</small></button>`).join('')}</div>
    <div class="step"><button class="btn" type="button" data-st="-1" aria-label="한 층 내리기">−</button>
      <input id="liftFl" type="number" inputmode="numeric" min="1" max="60" value="${known || ''}" placeholder="층"><button class="btn" type="button" data-st="1" aria-label="한 층 올리기">+</button>
      <button class="btn main" value="flx" style="white-space:nowrap">이 층</button></div>
    <p class="addr">1~2층은 양중비가 없어요. 양중은 (층−2)×${won(D.rates.lift)}, 수량과 무관.</p>
  </div><div class="row"><button class="btn" value="cancel" style="flex:1">취소</button></div>`;
  const inp = $('#liftFl');
  // 엔터가 첫 버튼(엘베 있음)으로 가지 않게
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); dlg.close('flx'); } };
  f.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { inp.value = Math.max(1, (+inp.value || known || 2) + +b.dataset.st); });
  dlg.onclose = () => {
    const v = dlg.returnValue;
    if (v === 'ev') done({ lq: 0, fl: p.fl ?? '' });
    else if (v.startsWith('fl') && v !== 'flx') done({ lq: 1, fl: +v.slice(2) });
    else if (v === 'flx') {
      const n = +inp.value;
      if (!n) { toast('층을 넣어 주세요'); return askLift(p, done); }
      done({ lq: 1, fl: n });
    }
  };
  dlg.returnValue = ''; dlg.showModal();
}

// ---------- 상차 스캔 ----------
// 그날 목록에서 박스 바코드로 주문을 찾아 한 상자씩 상차 체크. 여러 건이 겹치면 고르게 하고,
// 바코드가 안 읽히면 운송장 끝 4자리를 손으로 넣는다.
function openScan() {
  const dlg = $('#scanDlg');
  const day = () => D.plans.filter(p => p.d === S.pd);
  const label = p => `${esc(p.c) || '(이름 없음)'} · ${esc(p.p) || ''}`;
  const last4 = p => esc(String(p.w || '').replace(/\D/g, '').slice(-4));
  let cam = null, torchOn = false, pending = null;
  dlg.innerHTML = `<div class="scan">
    <div class="sh"><b>상차 스캔 · ${dlabel(S.pd)}</b><span class="sp"></span><span id="scCount"></span></div>
    <div class="cam"><video id="scVid" playsinline muted></video><i class="aim"></i><div id="scCamMsg" class="cmsg">카메라 켜는 중…</div></div>
    <div id="scRes" class="sres">박스 바코드를 가운데 줄에 맞추세요</div>
    <div id="scRaw" class="raw"></div>
    <div id="scPick"></div>
    <div class="row man"><input id="scNum" type="text" inputmode="numeric" maxlength="20" placeholder="운송장 끝 4자리"><button class="btn" id="scGo">상차</button></div>
    <div id="scLeft"></div>
    <div class="row foot"><button class="btn" id="scTorch" hidden>🔦 불</button><button class="btn main" id="scClose" style="flex:1">닫기</button></div>
  </div>`;
  const show = (msg, kind = '') => { const r = $('#scRes'); r.className = 'sres ' + kind; r.innerHTML = msg; };
  const refresh = () => {
    const sm = daySummary(day());
    $('#scCount').textContent = `상차 ${sm.boxIn}/${sm.boxAll}`;
    const left = notLoaded(day());
    $('#scLeft').innerHTML = left.length
      ? `<div class="lbl2">아직 덜 실은 것 ${left.length}건</div>` + left.map(p => `<div class="lrow"><span class="sp">${label(p)}</span><span class="tag">${loaded(p)}/${boxes(p)}</span><span class="tag">…${last4(p)}</span></div>`).join('')
      : `<div class="empty">✓ 오늘 것 다 실었어요</div>`;
  };
  const apply = (p, code) => {
    const r = scanBox(p, code);
    const where = p.d !== S.pd ? ` <span class="tag no">${dlabel(p.d)} 건</span>` : '';
    if (r.res === 'dup') { beep(false); show(`이미 찍은 박스예요 — ${label(p)} (${r.lb}/${r.bxn})`, 'warn'); return; }
    if (r.res === 'full') { beep(false); show(`이미 다 실었어요 — ${label(p)} (${r.lb}/${r.bxn})`, 'warn'); return; }
    beep(true);
    show(`✓ ${label(p)}${where}<br><b>박스 ${r.lb}/${r.bxn}</b>${r.res === 'grew' ? ' · 박스 수를 ' + r.bxn + '개로 늘렸어요' : ''}${r.lb >= r.bxn ? ' · 상차 완료' : ''}`, 'good');
    commit(); refresh();
  };
  const raws = [];
  const handle = (code, manual) => {
    pending = null; $('#scPick').innerHTML = '';
    // 바코드 안에 실제로 뭐가 들어 있는지 보이게 (라벨마다 운송장·주문번호가 어디 있는지 확인용). 최근 3개.
    if (!manual) { raws.unshift(code); raws.length = Math.min(raws.length, 3); $('#scRaw').innerHTML = '읽은 값: ' + raws.map(r => `<b>${esc(r)}</b>`).join(' · '); }
    let { hits } = matchCode(code, day());
    let other = false;
    if (!hits.length) { hits = matchCode(code, D.plans.filter(p => p.d !== S.pd)).hits; other = hits.length > 0; }
    const keep = manual ? '' : code;
    if (!hits.length) { beep(false); show(`못 찾았어요: <b>${esc(code)}</b><br>운송장 끝 4자리를 아래에 넣어 주세요`, 'bad'); return; }
    if (hits.length === 1 && !other) return apply(hits[0], keep);
    beep(false);
    pending = { hits, code: keep };
    show(other ? `오늘 목록엔 없어요. 다른 날짜 건이에요 — 맞으면 누르세요` : `겹치는 주문이 ${hits.length}건 — 이 박스 주인을 누르세요`, 'warn');
    $('#scPick').innerHTML = `<div class="chips col">${hits.map((p, i) => `<button class="btn" data-pick="${i}">${label(p)} · …${last4(p)}${p.d !== S.pd ? ` · ${dlabel(p.d)}` : ''} (${loaded(p)}/${boxes(p)})</button>`).join('')}<button class="btn" data-pick="-1">아님 (취소)</button></div>`;
  };
  dlg.onclick = e => {
    const b = e.target.closest('[data-pick]');
    if (b && pending) {
      const i = +b.dataset.pick, pd = pending; pending = null; $('#scPick').innerHTML = '';
      if (i >= 0) apply(pd.hits[i], pd.code); else show('취소했어요');
    }
  };
  $('#scGo').onclick = () => { const v = $('#scNum').value.trim(); if (v.replace(/\D/g, '').length < 4) return toast('4자리 이상 넣어 주세요'); $('#scNum').value = ''; $('#scNum').blur(); handle(v, true); };
  $('#scNum').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#scGo').click(); } };
  $('#scClose').onclick = () => dlg.close();
  $('#scTorch').onclick = () => { torchOn = !torchOn; cam?.torch?.(torchOn); $('#scTorch').classList.toggle('on', torchOn); };
  const onHide = () => { if (document.hidden) dlg.close(); };
  document.addEventListener('visibilitychange', onHide);
  dlg.onclose = () => { cam?.stop(); cam = null; document.removeEventListener('visibilitychange', onHide); dlg.innerHTML = ''; };
  refresh();
  dlg.showModal();
  startScanner($('#scVid'), code => { if (dlg.open) handle(code, false); })
    .then(c => {
      if (!dlg.open) return c.stop();
      cam = c; $('#scCamMsg').hidden = true;
      if (c.torch) $('#scTorch').hidden = false;
    })
    .catch(e => {
      const m = e && e.name === 'NotAllowedError' ? '카메라 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 권한 → 카메라 허용' : (e?.message || '카메라를 못 켰어요');
      $('#scCamMsg').textContent = m + ' — 아래에 운송장 끝 4자리를 넣어도 돼요';
    });
}

// ---------- 지도 (오늘 배송지 · 내 위치 · 네이버지도 길안내) ----------
// 지도 그림은 키 없는 OpenStreetMap(Leaflet), 길안내는 네이버지도 앱. 주소→좌표는 /api/geo(카카오).
const GEO_KEY = 'fd-geo';
const geoCache = () => { try { return JSON.parse(localStorage.getItem(GEO_KEY) || '{}'); } catch { return {}; } };
async function geocode(q) {
  if (!q) return null;
  const c = geoCache();
  if (c[q] !== undefined) return c[q];
  try {
    const j = await fetch('/api/geo?q=' + encodeURIComponent(q)).then(r => r.json());
    const v = j.ok ? [j.lat, j.lng] : 0;
    if (j.ok || !j.error) { c[q] = v; localStorage.setItem(GEO_KEY, JSON.stringify(c)); }
    return v;
  } catch { return null; }
}
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return leafletP ||= new Promise((ok, no) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
    js.onload = () => ok(window.L); js.onerror = () => { leafletP = null; no(new Error('지도를 못 불러왔어요 (인터넷 확인)')); };
    document.head.appendChild(js);
  });
}

async function openMap() {
  const dlg = $('#scanDlg');
  const android = isAndroid();
  const stops = stopsOf(plansOf(S.pd));
  let map = null, me = null, meMark = null, line = null, stopGps = () => {}, sel = null, fitted = false;
  dlg.innerHTML = `<div class="scan mapv">
    <div class="sh"><b>🗺 ${esc(dlabel(S.pd))}</b><span class="sp"></span><span class="addr" id="mpInfo">주소 찾는 중…</span></div>
    <div id="mpMap" class="mpmap"></div>
    <div id="mpSel" class="mpsel"></div>
    <div id="mpAll"></div>
    <div class="row foot"><button class="btn" id="mpMe">📍 내 위치</button><button class="btn main" id="mpClose" style="flex:1">닫기</button></div>
  </div>`;
  dlg.showModal();
  dlg.onclose = () => { stopGps(); map?.remove(); dlg.innerHTML = ''; dlg.onclick = null; };
  $('#mpClose').onclick = () => dlg.close();

  const next = () => leftStops(stops)[0];
  const icon = s => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15],
    html: `<div class="pin ${s.done ? 'done' : s === next() ? 'next' : ''}">${s.n}</div>` });
  const drawSel = () => {
    const s = sel || next();
    const el = $('#mpSel'); if (!el) return;
    if (!s) { el.innerHTML = `<div class="addr">${stops.every(x => x.done) ? '오늘 배송 다 끝났어요 👍' : '지도에 찍을 수 있는 주소가 없어요'}</div>`; return; }
    const prods = s.items.map(p => `${esc(p.p) || '(제품)'} ×${p.q || 1}`).join(', ');
    el.innerHTML = `<div class="card ${s.done ? 'done' : ''}"><div class="ch"><span class="num">${s.n}</span><div class="sp">
        <div class="name">${esc(s.c) || '(이름 없음)'} ${s.t ? `<span class="tag">${esc(s.t)}</span>` : ''}${s.done ? ' <span class="tag ok">완료</span>' : s === next() ? ' <span class="tag no">다음</span>' : ''}</div>
        <div class="addr">${esc(s.a)}</div><div class="addr">${prods}</div></div></div>
      ${s.lat != null ? `<a class="btn main" style="display:block;text-align:center;margin-top:8px;color:#fff" href="${esc(naverOneHref(s, android))}">🧭 여기로 길안내 (네이버지도)</a>` : '<div class="addr red">이 주소는 지도에서 못 찾았어요</div>'}</div>`;
  };
  const drawAll = () => {
    const left = leftStops(stops), el = $('#mpAll'); if (!el) return;
    if (!left.length) { el.innerHTML = ''; return; }
    const parts = chunks(left);
    el.innerHTML = `<div class="row">${parts.map((c, i) => `<a class="btn act" style="flex:1;text-align:center" href="${esc(naverRouteHref(c, android))}">🚗 ${parts.length > 1 ? `${c[0].n}~${c[c.length - 1].n}번` : `남은 ${left.length}곳`} 한 번에</a>`).join('')}</div>
      ${parts.length > 1 ? `<div class="addr">네이버지도는 한 번에 ${NAVER_MAX}곳까지라 나눠 열어요. 앞 묶음 끝나면 다음 버튼.</div>` : ''}`;
  };
  // 동선: 내 위치 → 남은 곳 순서대로 점선
  const drawLine = () => {
    if (!map) return;
    // 다 끝난 날이면 그날 순서 전체를 회색으로
    const left = leftStops(stops), all = !left.length;
    const pts = (all ? stops.filter(s => s.lat != null) : left).map(s => [s.lat, s.lng]);
    if (me && !all) pts.unshift([me.lat, me.lng]);
    line?.remove(); line = pts.length > 1 ? L.polyline(pts, { color: all ? '#888' : '#d93b30', weight: 4, opacity: .7, dashArray: '8 8' }).addTo(map) : null;
  };
  const fit = () => {
    const pts = stops.filter(s => s.lat != null).map(s => [s.lat, s.lng]);
    if (me) pts.push([me.lat, me.lng]);
    if (pts.length === 1) map.setView(pts[0], 15);
    else if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
  };

  try {
    const L = await loadLeaflet();
    if (!dlg.open) return;
    map = L.map('mpMap', { zoomControl: false }).setView([37.55, 127.0], 10);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  } catch (e) { $('#mpMap').innerHTML = `<div class="addr red" style="padding:20px">${esc(e.message)}</div>`; }

  drawSel();
  // 주소 → 좌표 (한 번 찾은 건 폰에 기억)
  let found = 0;
  for (const s of stops) {
    const v = await geocode(s.q);
    if (!dlg.open) return;
    if (v) { s.lat = v[0]; s.lng = v[1]; found++; }
    if (map && s.lat != null) {
      s.mk = L.marker([s.lat, s.lng], { icon: icon(s) }).addTo(map).on('click', () => { sel = s; drawSel(); });
    }
  }
  $('#mpInfo').textContent = `${found}/${stops.length}곳 표시${found < stops.length ? ' · 일부 주소 못 찾음' : ''}`;
  if (map) { fit(); fitted = true; stops.forEach(s => s.mk?.setIcon(icon(s))); drawLine(); }
  drawSel(); drawAll();

  stopGps = watchGps(g => {
    if (!gpsOk(g) || !map) return;
    me = g;
    if (!meMark) meMark = L.circleMarker([g.lat, g.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2a7de1', fillOpacity: 1 }).addTo(map);
    else meMark.setLatLng([g.lat, g.lng]);
    if (fitted) drawLine();
  }, () => {});
  $('#mpMe').onclick = () => { if (me && map) map.setView([me.lat, me.lng], 16); else toast('내 위치 찾는 중…'); };
}

// ---------- 사진 · GPS ----------
// 앱 안에서 후방 카메라로 찍고, 시간·GPS·주소를 사진 아래에 넣어 이 건에 연결한다. (타임마크 대신)
// 사진은 휴대폰 IndexedDB에 저장, 설정에 따라 찍을 때 휴대폰 Download(갤러리)에도 저장.
async function refreshCounts() {
  try { const c = await photoCounts(); S.pc = c.by; S.pall = c.all; render(); } catch { /* 사진 DB를 못 열면 버튼 숫자만 안 나옴 */ }
}

// 두 좌표 사이 거리(m, 대략)
const distM = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371000; };

function openPhoto(p) {
  if (!p) return;
  const dlg = $('#scanDlg');
  let here = '', hereAt = null, geoFail = 0, cam = null, torchOn = false, gps = null, gpsMsg = '위치 찾는 중…', stopGps = () => {}, busy = false, picking = false, list = [], viewing = null, sel = null; // sel: 골라서 보내기 중이면 고른 사진 id Set
  let kind = defaultKind(p, loaded(p) >= boxes(p));
  dlg.innerHTML = `<div class="scan shoot">
    <div class="sh"><b>사진 · ${esc(p.c) || '(이름 없음)'}</b><span class="sp"></span><span class="addr">${esc(p.p) || ''}</span></div>
    <div class="seg">${KINDS.map(([k, l]) => `<button class="btn" data-kind="${k}">${l}</button>`).join('')}</div>
    <div class="cam"><video id="phVid" playsinline muted></video><span id="phGps" class="gps"></span><div id="phCamMsg" class="cmsg">카메라 켜는 중…</div><i id="phFlash" class="flash"></i></div>
    <div class="row shut"><button class="btn" id="phTorch" hidden aria-label="손전등">🔦</button><button class="btn main" id="phShot">● 찍기</button><label class="btn" aria-label="기본 카메라로 찍기">📁<input id="phFile" type="file" accept="image/*" capture="environment" hidden></label></div>
    <div id="phThumbs" class="thumbs"></div>
    <div id="phView" class="pview" hidden></div>
    <div class="row foot"><button class="btn main" id="phClose" style="flex:1">닫기</button></div>
  </div>`;
  const setKind = k => { kind = k; dlg.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', b.dataset.kind === k)); };
  const showGps = () => {
    const el = $('#phGps'); if (!el) return;
    const ok = gpsOk(gps);
    el.className = 'gps ' + (ok ? 'ok' : 'no');
    el.textContent = ok ? `📍 ±${Math.round(gps.acc)}m${here ? ' · ' + here : ''}` : '📍 ' + gpsMsg;
  };
  // 찍은 곳 주소: 좌표가 30m 넘게 바뀌었을 때만 다시 묻는다 (상차·배송지 사진 모두에 넣음)
  let asking = false;
  const lookup = async () => {
    if (asking || !gpsOk(gps)) return;
    if (hereAt && distM(hereAt, gps) < 30) return;
    asking = true;
    const at = { lat: gps.lat, lng: gps.lng };
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 7000);
      const j = await fetch(`/api/geo?lat=${at.lat.toFixed(6)}&lng=${at.lng.toFixed(6)}`, { signal: ctl.signal }).then(r => r.json()).finally(() => clearTimeout(tm));
      if (j.ok && j.addr) { here = j.addr; hereAt = at; geoFail = 0; showGps(); } else geoFail = Date.now();
    } catch { geoFail = Date.now(); /* 신호 없음 — 다음 위치 때 다시 */ }
    asking = false;
  };
  const urls = [];
  const thumb = ph => { if (!ph.blob) return ''; const u = URL.createObjectURL(ph.blob); urls.push(u); return u; };
  const drawThumbs = () => {
    const s = photoSummary(list);
    $('#phThumbs').innerHTML = list.length
      ? `<div class="lbl2">${sel ? `보낼 사진을 누르세요 · ${sel.size}장 고름` : `이 건 사진 ${s.n}장 · 상차 ${s.load} · 배송지 ${s.site}`}</div><div class="chips scroll">${list.map(ph => `<button class="th${sel?.has(ph.id) ? ' pick' : ''}" data-view="${ph.id}">${ph.blob ? `<img src="${thumb(ph)}" alt="">` : '<i class="wait">☁</i>'}<span>${kindLabel(ph.kind)}</span>${sel ? `<b class="ck">${sel.has(ph.id) ? '✓' : ''}</b>` : ''}</button>`).join('')}</div>`
        + (sel
          ? `<div class="row"><button class="btn main" data-ms="send" ${sel.size ? '' : 'disabled'}>${sel.size}장 한 번에 보내기</button><button class="btn" data-ms="all">${sel.size === list.length ? '모두 빼기' : '모두 고르기'}</button><button class="btn" data-ms="off">취소</button></div>`
          : list.length > 1 ? `<div class="row"><button class="btn" data-ms="sendall">📤 ${list.length}장 모두 보내기</button><button class="btn" data-ms="on">골라서 보내기</button></div>` : '')
      : `<div class="lbl2">아직 사진이 없어요. 사진 아래에 시간·주소·GPS가 들어가요.</div>`;
  };
  const after = async ph => {
    await putPhoto(ph);
    list.push(ph); drawThumbs();
    S.pc[p.id] = (S.pc[p.id] || 0) + 1; S.pall = (S.pall || 0) + 1;
    if (D.prefs.photoSave !== 0) saveBlob(ph.name, ph.blob);
    syncSoon(3000);
    if ((S.pall || 0) <= 1) askPersist();
    beep(true);
    const f = $('#phFlash'); if (f) { f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
    toast(`${kindLabel(ph.kind)} 사진 저장${gpsOk(gps) ? '' : ' (GPS 없이)'}`);
  };
  // 찍은 곳 주소가 준비될 때까지 잠깐(최대 6초) 기다린다. 주소 서버가 방금 실패했으면(신호 없음) 안 기다림.
  const hereReady = () => gpsOk(gps) && here && hereAt && distM(hereAt, gps) < 30;
  const waitHere = async () => {
    if (hereReady()) return;
    toast('위치·주소 찾는 중… 잠깐만요');
    const end = Date.now() + 6000;
    while (Date.now() < end && !hereReady()) {
      if (gpsOk(gps) && geoFail && Date.now() - geoFail < 10000) break;
      lookup();
      await new Promise(r => setTimeout(r, 250));
    }
  };
  const make = async getBlob => {
    if (busy) return; busy = true;
    try {
      const t = Date.now();
      await waitHere();
      const g = gpsOk(gps) ? { lat: gps.lat, lng: gps.lng, acc: gps.acc } : null;
      const shot = { t, kind, gps: g, here: hereReady() ? here : '', a: kind === 'load' ? (D.prefs.loadAddr || '') : '', p: p.p, w: p.w };
      const blob = await getBlob(shot);
      const n = list.filter(x => Math.floor(x.t / 1000) === Math.floor(t / 1000)).length;
      await after({ id: uid(), pid: p.id, kind, t, gps: g, name: photoName(shot, n), blob });
    } catch (e) { beep(false); toast('사진 저장 실패: ' + (e?.message || e)); }
    busy = false;
  };
  const view = id => {
    const ph = list.find(x => x.id === id); const v = $('#phView');
    if (!ph) { viewing = null; v.hidden = true; v.innerHTML = ''; return; }
    if (!ph.blob) return toast('다른 폰 사진 받는 중… 잠시 후 다시 눌러 주세요');
    viewing = ph;
    v.hidden = false;
    v.innerHTML = `<img src="${thumb(ph)}" alt="">
      <div class="addr">${kindLabel(ph.kind)} · ${fmtTime(ph.t)}${ph.gps ? ' · ' + fmtGps(ph.gps) : ' · GPS 없음'}</div>
      <div class="row"><button class="btn" data-pv="save">갤러리 저장</button><button class="btn" data-pv="share">보내기</button><button class="btn warn" data-pv="del">삭제</button></div>
      <div class="row"><button class="btn main" data-pv="close">사진 닫기</button></div>`;
  };
  // 여러 장 한 번에 보내기 (카톡 등). 다른 폰 사진 중 아직 못 받은 건 빼고 보낸다.
  // 예전에 찍어 EXIF(찍은 시각·GPS)가 없는 사진은 보낼 때 넣는다
  const exifed = ph => blobWithExif(ph.blob, { t: ph.t, gps: ph.gps }).catch(() => ph.blob);
  const shareMany = async phs => {
    const ok = phs.filter(x => x.blob).sort((a, b) => a.t - b.t);
    if (!ok.length) return toast('보낼 사진이 아직 안 받아졌어요');
    const blobs = await Promise.all(ok.map(exifed));
    const files = ok.map((x, i) => new File([blobs[i]], x.name, { type: 'image/jpeg', lastModified: x.t }));
    const skip = phs.length - ok.length;
    if (navigator.canShare?.({ files })) {
      if (skip) toast(`다른 폰 사진 ${skip}장은 아직 못 받아서 빼고 보내요`);
      return navigator.share({ files }).then(() => { if (sel) { sel = null; drawThumbs(); } }).catch(() => {});
    }
    ok.forEach((x, i) => saveBlob(x.name, blobs[i]));
    toast(`보내기가 안 되는 브라우저라 ${ok.length}장 저장했어요`);
  };
  dlg.onclick = async e => {
    const k = e.target.closest('[data-kind]'); if (k) return setKind(k.dataset.kind);
    const ms = e.target.closest('[data-ms]');
    if (ms) {
      const a = ms.dataset.ms;
      if (a === 'sendall') return shareMany(list);
      if (a === 'on') { sel = new Set(); view(null); }
      if (a === 'off') sel = null;
      if (a === 'all') sel = sel.size === list.length ? new Set() : new Set(list.map(x => x.id));
      if (a === 'send') return shareMany(list.filter(x => sel.has(x.id)));
      return drawThumbs();
    }
    const th = e.target.closest('[data-view]');
    if (th && sel) { const id = th.dataset.view; sel.has(id) ? sel.delete(id) : sel.add(id); return drawThumbs(); }
    if (th) return view(th.dataset.view);
    const pv = e.target.closest('[data-pv]'); if (!pv || !viewing) return;
    const ph = viewing, a = pv.dataset.pv;
    if (a === 'close') return view(null);
    if (a === 'save') { saveBlob(ph.name, await exifed(ph)); return toast('Download 폴더(갤러리)에 저장'); }
    if (a === 'share') return shareMany([ph]);
    if (a === 'del') {
      if (!pv.dataset.arm) { pv.dataset.arm = 1; pv.textContent = '한 번 더 누르면 삭제'; return; }
      await delPhoto(ph.id).catch(() => {});
      photoDeleted(ph.id);
      list = list.filter(x => x.id !== ph.id);
      S.pc[p.id] = Math.max(0, (S.pc[p.id] || 1) - 1); S.pall = Math.max(0, (S.pall || 1) - 1);
      view(null); drawThumbs(); toast('지웠어요 (갤러리에 저장된 건 그대로)');
    }
  };
  $('#phShot').onclick = () => {
    const v = $('#phVid');
    if (!cam || !v.videoWidth) return toast('카메라가 아직 안 켜졌어요 — 📁 버튼으로 찍어도 돼요');
    // 누른 순간의 화면을 먼저 잡아 두고(주소 기다리는 동안 화면이 바뀌어도 괜찮게), 글자는 나중에 넣는다
    createImageBitmap(v).then(bmp => make(shot => stampImage(bmp, bmp.width, bmp.height, shot).finally(() => bmp.close?.())))
      .catch(e => toast('사진 저장 실패: ' + (e?.message || e)));
  };
  $('#phFile').onclick = () => { picking = true; }; // 기본 카메라가 열리면 앱이 숨겨지는데, 그때 창을 닫지 않게
  $('#phFile').onchange = e => { picking = false; const f = e.target.files[0]; e.target.value = ''; if (f) make(shot => stampFile(f, shot)); };
  $('#phTorch').onclick = () => { torchOn = !torchOn; cam?.torch?.(torchOn); $('#phTorch').classList.toggle('on', torchOn); };
  $('#phClose').onclick = () => dlg.close();
  const onHide = () => {
    if (!document.hidden) { setTimeout(() => { picking = false; }, 1500); return; }
    if (!busy && !picking) dlg.close();
  };
  document.addEventListener('visibilitychange', onHide);
  dlg.onclose = () => {
    cam?.stop(); cam = null; stopGps();
    document.removeEventListener('visibilitychange', onHide);
    urls.forEach(u => URL.revokeObjectURL(u));
    dlg.innerHTML = ''; dlg.onclick = null;
    render();
  };
  setKind(kind); showGps();
  dlg.showModal();
  stopGps = watchGps(g => { gps = g; showGps(); lookup(); }, m => { gpsMsg = m; showGps(); });
  photosOf(p.id).then(async l => {
    list = l; drawThumbs();
    // 다른 폰에서 찍은 사진은 파일을 그때 받는다
    for (const ph of l.filter(x => !x.blob)) {
      try { const full = await fetchPhotoBlob(ph); if (!dlg.open) return; list = list.map(x => (x.id === full.id ? full : x)); drawThumbs(); }
      catch { /* 오프라인이면 다음에 */ }
    }
  }).catch(() => drawThumbs());
  drawThumbs();
  startCamera($('#phVid'))
    .then(c => {
      if (!dlg.open) return c.stop();
      cam = c; $('#phCamMsg').hidden = true;
      if (c.torch) $('#phTorch').hidden = false;
    })
    .catch(e => {
      const m = e && e.name === 'NotAllowedError' ? '카메라 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 권한 → 카메라 허용' : (e?.message || '카메라를 못 켰어요');
      $('#phCamMsg').textContent = m + ' — 📁 버튼으로 기본 카메라를 써도 돼요';
    });
}

// 현장 바로가기 줄: 전화 · 문자 · 길찾기 (큰 버튼, 한 손)
function contactRow(g) {
  const f = g.items[0];
  const ph = phones(g.items.map(p => p.ph).find(Boolean));
  const nav = D.prefs.nav || 'kakao';
  const navUrl = navHref(nav, f.a, isAndroid());
  const navLabel = NAV_APPS.find(x => x.k === nav)?.label || '길찾기';
  let h = '<div class="acts">';
  if (ph.length) {
    const body = fillSms(D.prefs.sms || DEFAULT_SMS, f);
    h += `<a class="btn act call" href="${telHref(ph[0])}" title="${fmtPhone(ph[0])}">📞 전화</a>`;
    h += `<a class="btn act" href="${esc(smsHref(ph[0], body))}">💬 문자</a>`;
  } else {
    h += `<button class="btn act mute" data-act="addph" style="grid-column:span 2">📞 번호 넣기</button>`;
  }
  h += navUrl
    ? `<a class="btn act" href="${esc(navUrl)}"${isAndroid() ? '' : ' target="_blank" rel="noopener"'}>🧭 ${esc(navLabel)}</a>`
    : `<button class="btn act mute" disabled>🧭 주소 없음</button>`;
  h += '</div>';
  if (ph.length > 1) h += `<div class="chips">${ph.slice(1).map(d => `<a class="chip" href="${telHref(d)}">📞 ${fmtPhone(d)}</a>`).join('')}</div>`;
  return h;
}

// 검색: 주문·운송장번호(끝 4자리 포함), 이름, 제품, 주소. 예정과 (예정 없이 적은) 배송 기록 둘 다.
function search(q) {
  q = q.trim(); if (!q) { $('#qres').innerHTML = ''; return; }
  const digits = q.replace(/\D/g, '');
  if (/^\d+$/.test(q) && digits.length < 4) { $('#qres').innerHTML = '<div class="empty">숫자는 4자리 이상 넣어 주세요</div>'; return; }
  const hit = x => {
    const nums = [x.w, x.on, x.ph].join(',').split(/[,\s/]+/).map(v => v.replace(/\D/g, '')).filter(Boolean);
    if (digits.length >= 4 && nums.some(n => n.endsWith(digits) || n.includes(digits))) return true;
    return !/^\d+$/.test(q) && [x.c, x.p, x.a].some(v => String(v || '').includes(q));
  };
  const linked = new Set(D.plans.map(p => p.rid).filter(Boolean));
  const res = [
    ...D.plans.filter(hit).map(x => ({ x, t: 'p' })),
    ...D.items.filter(i => !linked.has(i.id) && hit(i)).map(x => ({ x, t: 'r' })),
  ].sort((a, b) => b.x.d.localeCompare(a.x.d)).slice(0, 30);
  $('#qres').innerHTML = res.length
    ? `<div class="sumline">${res.length}건 찾았어요</div>` + res.map(({ x, t }) => `<div class="card" ${t === 'p' ? `data-jump="${x.id}"` : `data-item="${x.id}"`}><b>${esc(x.c) || '(이름 없음)'}</b> · ${esc(x.p)} <span class="tag ${t === 'r' || x.st === 'done' ? 'ok' : x.st === 'skip' ? 'no' : ''}">${t === 'r' ? '기록' : x.st === 'done' ? '완료' : x.st === 'skip' ? '미배송' : '예정'}</span><div class="addr">${x.d} · 운송장 ${esc(x.w) || '-'} · 주문 ${esc(x.on) || '-'}</div></div>`).join('')
    : `<div class="empty">찾는 건이 없어요</div>`;
}

// ---------- 사진 → OCR → 검토 ----------
// 사전배송목록 사진 → 휴대폰 안에서 글자 읽기(무료) → 건별로 나누기 → 확인 화면.
// (Claude API로 읽는 api/ocr.js는 키가 없어 지금은 안 씀)
let ocrBusy = false;
async function ocr(files) {
  if (ocrBusy) return toast('아직 읽는 중이에요');
  ocrBusy = true;
  const box = $('#review');
  box.innerHTML = `<div class="rv card"><b>사진 ${files.length}장 글자 읽는 중</b><p class="addr" id="ocrMsg">준비 중…</p><div class="prog"><i id="ocrBar" style="width:5%"></i></div></div>`;
  try {
    const text = await readPhotos(files, m => {
      const el = $('#ocrMsg'); if (el) el.textContent = m;
      const pc = /(\d+)%/.exec(m); const bar = $('#ocrBar'); if (pc && bar) bar.style.width = Math.max(5, +pc[1]) + '%';
    });
    const rows = parseListText(text);
    if (!rows.length) { toast('사진에서 건을 못 찾았어요 — 글자를 고쳐서 다시 나눠 보세요'); ocrBusy = false; return pasteBox(text); }
    S.review = rows.map(x => ({ ...x, id: uid(), d: S.pd, st: 'todo', keep: true }));
    S.reviewSrc = 'ocr'; S.reviewText = text; renderReview();
  } catch (e) {
    box.innerHTML = '';
    toast('사진 읽기 실패: ' + (e?.message || e));
  }
  ocrBusy = false;
}

// Claude 채팅에 목록 사진과 같이 보낼 부탁 글. 답이 이 칸 이름 그대로 오면 parseListText가 그대로 나눈다.
const LIST_ASK = `첨부한 사전배송목록 사진을 읽어서, 건마다 아래 칸 이름 그대로 한 줄씩 적어 줘.
건 사이엔 빈 줄 하나. 설명·표·굵은 글씨·번호 없이 글만.

고객명:
주소:
연락처:
상품명: (한 건에 여러 개면 / 로 이어서)
수량:
운송장번호: (여러 개면 쉼표로)
주문번호:
배송시간:
비고:

사진에 없는 칸은 비워 둬. 운송장번호·연락처 숫자는 사진과 한 자리씩 다시 맞춰 보고, 안 보이는 글자는 추측하지 말고 ?로 적어 줘.`;

// 사전배송목록 글자 붙여넣기 (무료): 갤러리 사진 → 글자 추출(T 버튼)·구글 렌즈 텍스트 복사 → 여기 붙여넣기
function pasteBox(text = '') {
  S.review = null;
  $('#review').innerHTML = `<div class="rv card"><b>사전배송목록 글자 붙여넣기</b>
    <p class="addr">갤러리에서 목록 사진을 열고 <b>T(글자 추출)</b> 버튼 → 전체 선택 → <b>공유 → 배송정산</b>을 고르면 바로 여기로 와요 (또는 복사 후 붙여넣기). 여러 장이면 이어서 붙여넣어도 돼요. 넣기 전에 확인 화면이 나와요.</p>
    <p class="addr"><b>Claude 채팅으로 읽을 때:</b> [부탁 글 복사] → Claude 채팅에 붙여넣고 목록 사진 첨부 → 받은 답을 복사(또는 공유 → 배송정산)해서 여기에.</p>
    <textarea id="plTxt" class="cpout" rows="8" placeholder="여기를 길게 눌러 붙여넣기"></textarea>
    <div class="row"><button class="btn main" id="plGo">나눠 보기</button><button class="btn" id="plClip">복사한 글 가져오기</button></div>
    <div class="row"><button class="btn" id="plAsk">Claude 부탁 글 복사</button><button class="btn" id="plNo">닫기</button></div></div>`;
  const go = () => {
    const rows = parseListText($('#plTxt').value);
    if (!rows.length) return toast('나눌 수 있는 건을 못 찾았어요');
    S.review = rows.map(x => ({ ...x, id: uid(), d: S.pd, st: 'todo', keep: true }));
    S.reviewSrc = 'text'; renderReview(); scrollTo(0, $('#review').offsetTop - 10);
  };
  $('#plGo').onclick = go;
  $('#plClip').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (!t.trim()) return toast('복사한 글이 없어요'); $('#plTxt').value = t; go(); }
    catch { toast('칸을 길게 눌러 붙여넣기 해 주세요'); $('#plTxt').focus(); }
  };
  $('#plAsk').onclick = async () => {
    try { await navigator.clipboard.writeText(LIST_ASK); toast('복사했어요 — Claude 채팅에 붙여넣고 목록 사진을 첨부하세요'); }
    catch { $('#plTxt').value = LIST_ASK; $('#plTxt').select(); toast('칸의 글을 길게 눌러 복사해 주세요'); }
  };
  $('#plNo').onclick = () => { $('#review').innerHTML = ''; };
  if (text) { $('#plTxt').value = text; go(); } else $('#plTxt').focus();
}

// 다른 앱(갤럭시 글자 추출 등)에서 "공유 → 배송정산"으로 글을 보내면 바로 나눠 보기.
// 낮 12시 넘어서 받으면 내일 목록으로 본다 (사전배송목록은 전날 받음).
function openShared() {
  const q = new URLSearchParams(location.search);
  if (q.get('share') !== 'list') return;
  const text = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
  history.replaceState(null, '', location.pathname);
  if (!text.trim()) return;
  S.view = 'plan'; S.pd = new Date().getHours() >= 12 ? addDays(today(), 1) : today(); S.found = null;
  commit(); pasteBox(text);
}

function renderReview() {
  const R = S.review;
  if (!R) { $('#review').innerHTML = ''; return; }
  const miss = x => [!x.c && '이름', !x.a && '주소', !x.w && '운송장'].filter(Boolean);
  $('#review').innerHTML = `<div class="rv"><b>${S.reviewSrc === 'text' ? '붙여넣은 글' : '사진'}에서 ${R.length}건 나눔</b> — 맞는지 보고 넣기 (틀린 건 넣은 뒤 [수정])
    ${S.reviewSrc === 'ocr' ? `<div class="card warnbox">휴대폰이 사진 글자를 읽은 거라 틀릴 수 있어요. <b>운송장 숫자</b>는 사진과 한 번 비교해 주세요. <button type="button" class="btn sm" id="rvText">읽은 글 보기·고치기</button></div>` : ''}
    ${R.map((x, i) => `<div class="card ${miss(x).length ? 'warn' : ''}"><label class="check"><input type="checkbox" data-rv="${i}" ${x.keep ? 'checked' : ''}>
      <b>${esc(x.c) || '(이름?)'}</b> · ${esc(x.p) || '(제품?)'} ×${x.q || 1}${x.fl ? ` · ${esc(x.fl)}층` : ''}</label>
      <div class="addr">${esc(x.a) || '(주소?)'}</div>
      <div class="addr">${x.t ? `🕘 ${esc(x.t)} · ` : ''}${x.ph ? `📞 ${esc(x.ph)} · ` : ''}운송장 ${esc(x.w) || '-'}${x.m ? ` · 📝 ${esc(x.m)}` : ''}</div>
      ${miss(x).length ? `<div class="addr red">못 찾음: ${miss(x).join(', ')}</div>` : ''}</div>`).join('')}
    <div class="row"><button class="btn main" id="rvOk">${S.pd} 배송 예정에 넣기</button><button class="btn" id="rvNo">취소</button></div></div>`;
  $('#rvOk').onclick = () => {
    const base = D.plans.filter(p => p.d === S.pd).length;
    const have = new Set(D.plans.map(p => p.w).filter(Boolean));
    let n = 0;
    S.review.filter(x => x.keep).forEach((x, i) => {
      if (x.w && have.has(x.w)) return;
      const { keep, ...p } = x; p.o = base + i; D.plans.push(p); n++;
    });
    S.review = null; S.reviewSrc = null; toast(n + '건 추가'); commit();
  };
  $('#rvNo').onclick = () => { S.review = null; renderReview(); };
  const rt = $('#rvText'); if (rt) rt.onclick = () => { const t = S.reviewText || ''; pasteBox(); $('#plTxt').value = t; };
  document.querySelectorAll('[data-rv]').forEach(c => c.onchange = () => { R[+c.dataset.rv].keep = c.checked; });
}

// ---------- 공통 편집창 ----------
function openDialog(title, fields, obj, onSave, extra = '') {
  const f = $('#dlgForm');
  f.oninput = null;
  f.innerHTML = `<h3 tabindex="-1" autofocus>${title}</h3>` + fields.map(row => `<div class="${row.length === 3 ? 'grid3' : row.length === 2 ? 'grid2' : ''}">${row.map(([k, l, t = 'text']) =>
    t === 'check'
      ? `<label class="check"><input type="checkbox" name="${k}" ${obj[k] ? 'checked' : ''}> ${l}</label>`
      : `<label class="f"><span>${l}</span><input name="${k}" type="${t}" value="${esc(obj[k] ?? '')}" ${t === 'number' ? 'inputmode="numeric"' : ''}></label>`
  ).join('')}</div>`).join('') + extra + `<div class="row"><button class="btn main" value="save">저장</button><button class="btn" value="cancel">닫기</button></div>`;
  const dlg = $('#dlg');
  dlg.onclose = () => {
    if (dlg.returnValue === 'del') return;
    if (dlg.returnValue !== 'save') return;
    const fd = new FormData(f);
    for (const row of fields) for (const [k, , t] of row) {
      if (t === 'check') obj[k] = fd.get(k) ? 1 : 0;
      else if (t === 'number') obj[k] = fd.get(k) === '' ? '' : Number(fd.get(k));
      else obj[k] = String(fd.get(k) ?? '').trim();
    }
    onSave(obj);
  };
  dlg.returnValue = ''; dlg.showModal();
}

const PLAN_FIELDS = [
  [['d', '배송일', 'date'], ['t', '배송 시간']],
  [['c', '고객 이름'], ['fl', '층', 'number']],
  [['ph', '전화번호 (여러 개면 쉼표)', 'tel']],
  [['a', '주소']],
  [['p', '제품명'], ['q', '수량', 'number']],
  [['w', '운송장번호 (여러 개면 쉼표)'], ['on', '주문번호']],
  [['bxn', '박스(부속) 수', 'number']],
  [['m', '특이사항']],
];

function editPlan(p) {
  const isNew = !p;
  p = p || { id: uid(), d: S.pd, q: 1, st: 'todo', o: D.plans.filter(x => x.d === S.pd).length };
  openDialog(isNew ? '배송 예정 추가' : '배송 예정 수정', PLAN_FIELDS, { ...p }, v => {
    Object.assign(p, v);
    if (isNew) D.plans.push(p);
    renumber(p.d); commit();
  }, isNew ? '' : `<button class="btn warn" value="del" id="delBtn" style="width:100%">삭제</button>`);
  const del = $('#delBtn');
  if (del) del.onclick = e => {
    if (del.dataset.arm) { D.plans = D.plans.filter(x => x.id !== p.id); commit(); }
    else { e.preventDefault(); del.dataset.arm = 1; del.textContent = '한 번 더 누르면 삭제'; }
  };
}

// ---------- 배송 기록 ----------
const ITEM_FIELDS = [
  [['d', '배송일', 'date'], ['t', '시간']],
  [['c', '고객 이름'], ['a', '주소']],
  [['p', '제품명'], ['q', '수량', 'number']],
  [['w', '운송장번호'], ['on', '주문번호']],
  [['fee', '설치용역비', 'number'], ['fl', '층', 'number']],
  [['lq', '엘리베이터 없음 (양중 적용)', 'check']],
  [['sq', '소파 내림', 'number'], ['bq', '침대 내림', 'number'], ['mq', '매트리스 내림', 'number']],
  [['aq', '조립 수량', 'number'], ['aa', '조립 금액(직접)', 'number']],
  [['m', '메모']],
];

function editItem(it) {
  const isNew = !it;
  it = it || { id: uid(), d: S.ym === today().slice(0, 7) ? today() : S.ym + '-01', q: 1, fee: 0, lq: 0 };
  const chips = `<div class="lbl2">자주 하는 제품 (누르면 제품명·설치비 채움)</div><div class="chips scroll">${D.presets.map((p, k) => `<button type="button" class="chip" data-pre="${k}">${esc(p.n)} · ${won(p.fee)}</button>`).join('')}</div>
    <div class="ftot">이 건 합계 <b id="fTot">${won(calc(it, D.rates).total)}</b></div>`;
  openDialog(isNew ? '배송 기록 추가' : '배송 기록 수정', ITEM_FIELDS, { ...it }, v => {
    if (!v.fee && v.p) v.fee = feeFor(v.p, v.q, book(), D.presets).fee ?? 0;
    // 기록장에서 옮겨 온 고정 금액(la·da)은 층·양중·내림 수량을 바꿨을 때만 지우고 지금 단가로 다시 계산
    if (['lq', 'fl'].some(k => String(v[k] ?? '') !== String(it[k] ?? ''))) delete it.la;
    if (['sq', 'bq', 'mq'].some(k => String(v[k] ?? '') !== String(it[k] ?? ''))) delete it.da;
    Object.assign(it, v);
    if (isNew) D.items.push(it);
    const pl = D.plans.find(x => x.rid === it.id);
    if (pl) { pl.w = it.w; pl.on = it.on; if (it.a) pl.a = it.a; }
    S.ym = it.d.slice(0, 7);
    commit();
  }, chips + (isNew ? '' : `<button class="btn warn" value="del" id="delBtn" style="width:100%">삭제</button>`));
  const f = $('#dlgForm');
  const live = () => {
    const fd = new FormData(f), x = { ...it };
    for (const k of ['fee', 'fl', 'sq', 'bq', 'mq', 'aq', 'aa', 'q']) x[k] = fd.get(k) === '' ? '' : Number(fd.get(k));
    x.lq = fd.get('lq') ? 1 : 0;
    if (String(x.lq) !== String(it.lq ?? 0) || String(x.fl) !== String(it.fl ?? '')) delete x.la;
    if (['sq', 'bq', 'mq'].some(k => String(x[k]) !== String(it[k] ?? ''))) delete x.da;
    $('#fTot').textContent = won(calc(x, D.rates).total);
  };
  f.oninput = live;
  f.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => {
    const p = D.presets[+b.dataset.pre];
    f.elements.p.value = p.n;
    f.elements.fee.value = p.fee * Math.max(1, +f.elements.q.value || 1);
    live();
  });
  const del = $('#delBtn');
  if (del) del.onclick = e => {
    if (del.dataset.arm) {
      D.items = D.items.filter(x => x.id !== it.id);
      const pl = D.plans.find(x => x.rid === it.id);
      if (pl) { pl.st = 'todo'; pl.rid = null; delete pl.ev; }
      commit();
    } else { e.preventDefault(); del.dataset.arm = 1; del.textContent = '한 번 더 누르면 삭제'; }
  };
}

function renderRec() {
  const list = monthItems().sort((a, b) => b.d.localeCompare(a.d) || (a.t || '').localeCompare(b.t || ''));
  if (!list.length) { $('#recList').innerHTML = `<div class="empty">이 달 배송 기록이 없어요</div>`; return; }
  const byDay = {};
  for (const it of list) (byDay[it.d] ||= []).push(it);
  $('#recList').innerHTML = Object.entries(byDay).map(([d, arr]) =>
    `<div class="day"><span>${d}</span><span>${won(arr.reduce((s, x) => s + calc(x, D.rates).total, 0))}</span></div>` +
    arr.map(it => {
      const c = calc(it, D.rates);
      return `<div class="card" data-item="${it.id}"><div class="ch"><div class="sp"><b>${esc(it.c)}</b> · ${esc(it.p)} ×${it.q || 1}
        <div class="addr">${esc(it.a)}</div>
        <div>${c.la ? `<span class="tag">양중 ${it.fl}층 ${won(c.la)}</span>` : ''}${c.da ? `<span class="tag">내림 ${won(c.da)}</span>` : ''}${c.aa ? `<span class="tag">조립 ${won(c.aa)}</span>` : ''}${!c.fee ? '<span class="tag no">설치비 없음</span>' : ''}${it.m ? `<span class="tag">${esc(it.m)}</span>` : ''}</div></div>
        <span class="amt">${won(c.total)}</span></div></div>`;
    }).join('')).join('');
}

// ---------- 월 정산 ----------
function renderSet() {
  const s = sums(monthItems());
  const co = D.co[S.ym];
  const miss = monthItems().filter(i => !+i.fee).length;
  const fill = miss ? fillable(monthItems(), book()) : [];
  const qty = monthItems().reduce((a, i) => a + (+i.q || 1), 0);
  const floors = Object.entries(s.byFloor).sort((a, b) => a[0] - b[0]).map(([f, n]) => `${f}층 ${n}건`).join(', ');
  $('#setBox').innerHTML = `<table class="s">
    <tr><td>배송 건수</td><td>${s.n}건 · 제품 ${qty}개</td></tr>
    <tr><td>근무 일수</td><td>${s.days.size}일</td></tr>
    <tr><td>설치용역비</td><td>${won(s.fee)}</td></tr>
    <tr><td>양중비 (${s.lifts}건${floors ? ' · ' + floors : ''})</td><td>${won(s.la)}</td></tr>
    <tr><td>내림서비스</td><td>${won(s.da)}</td></tr>
    <tr><td>조립 프로모션</td><td>${won(s.aa)}</td></tr>
    <tr class="tot"><td>합계</td><td>${won(s.total)}</td></tr>
  </table>
  ${miss ? `<div class="card warnbox">설치용역비가 비어 있는 기록이 <b>${miss}건</b> 있어요. 기록 탭에서 눌러 금액을 넣으면 합계에 들어가요.${fill.length ? `<button class="btn sm" id="fillFee" style="margin-top:8px">정산서 금액으로 ${fill.length}건 채우기</button>` : ''}</div>` : ''}
  <label class="f"><span>회사 정산서 금액 (받으면 입력)</span><input id="coAmt" type="number" inputmode="numeric" value="${co ?? ''}"></label>
  ${co ? `<div class="card">차이: <b>${won(co - s.total)}</b> ${co - s.total === 0 ? '— 일치' : co > s.total ? '— 회사가 더 많음' : '— 내 기록이 더 많음 (누락 확인)'}</div>` : ''}
  <div class="row"><button class="btn" id="cpSum">요약 복사</button><button class="btn" id="cpSheet">엑셀 붙여넣기용 복사</button><button class="btn" id="dlCsv">CSV 저장</button></div>
  <textarea id="cpOut" class="cpout" rows="6" readonly hidden></textarea>
  <h3>회사 정산서 대조</h3>
  <div id="stlBox">${stlHtml()}</div>`;
  stlBind();
  const ff = $('#fillFee');
  if (ff) ff.onclick = () => { for (const x of fill) x.it.fee = x.fee; commit(); toast(`설치비 ${fill.length}건 채움 (정산서 금액)`); };
  $('#coAmt').onchange = e => { const v = e.target.value; v === '' ? delete D.co[S.ym] : D.co[S.ym] = +v; commit(); };
  $('#cpSum').onclick = () => {
    const t = `${S.ym} 정산\n건수 ${s.n}건 · 근무 ${s.days.size}일\n설치비 ${won(s.fee)}\n양중비 ${won(s.la)} (${s.lifts}건)\n내림 ${won(s.da)}\n조립 ${won(s.aa)}\n합계 ${won(s.total)}`;
    copyText(t);
  };
  $('#cpSheet').onclick = () => {
    const L = monthItems().sort((a, b) => a.d.localeCompare(b.d) || String(a.t || '').localeCompare(String(b.t || '')));
    copyText([SHEET_HEAD.join('\t'), ...sheetRows(L, i => calc(i, D.rates))].join('\n'));
  };
  $('#dlCsv').onclick = () => {
    const head = ['날짜', '시간', '이름', '주소', '제품', '수량', '운송장', '주문번호', '설치비', '층', '양중비', '내림비', '조립', '합계', '메모'];
    const rows = monthItems().sort((a, b) => a.d.localeCompare(b.d)).map(it => {
      const c = calc(it, D.rates);
      return [it.d, it.t, it.c, it.a, it.p, it.q, it.w, it.on, c.fee, it.fl, c.la, c.da, c.aa, c.total, it.m];
    });
    const csv = '﻿' + [head, ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    download(`정산_${S.ym}.csv`, csv, 'text/csv');
  };
}

// ---------- 정산 대조 ----------
// 회사 정산서(엑셀)를 넣으면 이 달 기록과 주문번호·운송장으로 맞춰 빠진 건·양중/내림 누락·단가 차이를 보여 준다.
function stlRes() {
  const st = (D.stl || {})[S.ym];
  return st ? reconcile(monthItems(), D.items, st.rows, i => calc(i, D.rates)) : null;
}
function stlHtml() {
  const st = (D.stl || {})[S.ym];
  const pick = `<div class="row"><label class="btn main">정산서 파일 넣기<input id="stlFile" type="file" accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden></label><button class="btn" id="stlPasteBtn">붙여넣기</button></div>
    <div id="stlPaste" hidden><textarea id="stlTxt" class="cpout" rows="5" placeholder="엑셀에서 머리줄(Date, 구분, Ordernumber, Invoicenumber, 비용…)까지 같이 복사해 붙여넣기"></textarea><button class="btn main" id="stlGo" style="width:100%">대조하기</button></div>`;
  if (!st) return `<p class="addr">매달 받는 정산서 엑셀(.xlsx)을 넣으면 내 기록과 주문번호·운송장으로 맞춰 봐요. 휴대폰 안에서만 읽고 어디에도 안 올려요.</p>${pick}`;
  const r = stlRes(), cn = r.count;
  const nm = it => `<b>${esc(it.c || '(이름 없음)')}</b> · ${esc(it.p || '')}`;
  const gcard = (g, body, cls = 'warn') => `<div class="card ${cls}" data-item="${g.items[0].id}"><div class="ch"><div class="sp">${g.items[0].d?.slice(5) || ''} ${g.items.map(nm).join('<br>')}<div class="addr">${body}</div></div></div></div>`;
  const flo = v => D.rates.lift ? ` (${v / D.rates.lift + 2}층분)` : '';
  const iss = (g, i) => {
    const what = kindName(i.k);
    if (i.gone) return `<span class="tag no">${what} ${won(i.mine)} 빠짐</span>`;
    const d = i.co - i.mine;
    return `<span class="tag ${d < 0 ? 'no' : ''}">${what} 회사 ${won(i.co)}${i.k === 'lift' ? flo(i.co) : ''} / 내 ${won(i.mine)}${i.k === 'lift' ? flo(i.mine) : ''} (${d > 0 ? '+' : ''}${won(d)})</span>`
      + (i.k === 'fee' && g.items.length === 1 && i.co > 0 ? `<button type="button" class="btn sm" data-fixfee="${g.items[0].id}" data-v="${i.co}">내 설치비를 ${won(i.co)}으로</button>` : '');
  };
  const rowsTxt = x => x.rows.map(q => `${q.k || kindName('fee')} ${won(q.amt)}`).join(' · ');
  const lids = Object.entries(r.tot.byLid).map(([k, v]) => `${esc(k)} ${won(v)}`).join(' · ');
  const gap = r.tot.total - r.sumMine;
  let h = `<div class="card"><div class="addr">${esc(st.name)} · ${st.rows.length}줄 · ${new Date(st.at).toLocaleDateString('ko-KR')} 넣음</div>
    <table class="s"><tr><td>정산서 합계</td><td>${won(r.tot.total)}</td></tr>${lids ? `<tr><td>계정별</td><td>${lids}</td></tr>` : ''}
    <tr><td>내 기록 합계</td><td>${won(r.sumMine)}</td></tr><tr class="tot"><td>차이</td><td>${gap === 0 ? '일치' : (gap > 0 ? '+' : '') + won(gap)}</td></tr></table>
    <div class="chips">${[['맞음', cn.ok, 'ok'], ['정산서에 없음', cn.missing], ['양중', cn.lift], ['내림', cn.down], ['단가', cn.price], ['정산서에만', cn.extra]].map(([l, n, c]) => `<span class="tag ${n ? c || 'no' : ''}">${l} ${n}</span>`).join('')}</div></div>`;
  if (r.missing.length) h += `<div class="day"><span>정산서에 없는 내 배송</span><span>${r.missing.length}건 · ${won(r.missing.reduce((a, g) => a + g.mine.total, 0))}</span></div>`
    + r.missing.map(g => gcard(g, `주문 ${esc(g.items[0].on || '-')} · 운송장 ${esc(g.items[0].w || '-')} · 내 금액 ${won(g.mine.total)}`)).join('');
  if (r.diff.length) h += `<div class="day"><span>금액이 다른 건 (양중·내림·단가)</span><span>${r.diff.length}건</span></div>`
    + r.diff.map(g => gcard(g, g.issues.map(i => iss(g, i)).join(' '))).join('');
  if (r.extras.length) h += `<div class="day"><span>정산서에만 있는 건 (내 기록 없음)</span><span>${r.extras.length}건</span></div>`
    + r.extras.map((x, k) => `<div class="card"><div class="ch"><div class="sp">${x.rows[0].d?.slice(5) || ''} ${esc(x.rows[0].p || '')}<div class="addr">${x.rows[0].on ? '주문 ' + x.rows[0].on : ''} ${x.rows[0].w ? '운송장 …' + x.rows[0].w.slice(-4) : ''} · ${rowsTxt(x)}</div></div><button type="button" class="btn sm" data-addx="${k}">기록 추가</button></div></div>`).join('');
  if (r.other.length) h += `<div class="day"><span>다른 달 기록과 맞은 건</span><span>${r.other.length}건</span></div>`
    + r.other.map(g => gcard(g, `내 기록 날짜 ${g.items[0].d} · 정산 ${won(g.co.total)}`, '')).join('');
  if (r.loose.length) h += `<div class="day"><span>주문번호 없는 줄 (차감·보너스 등)</span><span>${won(r.loose.reduce((a, q) => a + q.amt, 0))}</span></div>`
    + `<div class="card">${r.loose.map(q => `${esc(q.d)} ${esc(q.k)} ${esc(q.p)} <b>${won(q.amt)}</b>`).join('<br>')}</div>`;
  if (r.ok.length) h += `<details class="card"><summary>맞는 건 ${r.ok.length}건 보기</summary>${r.ok.map(g => gcard(g, won(g.co.total), 'cr0')).join('')}</details>`;
  h += `<div class="row"><button class="btn" id="stlCopy">회사 문의용 글 복사</button><button class="btn warn" id="stlDel">정산서 지우기</button></div>
    <p class="addr">다른 파일로 바꾸려면 새로 넣으면 돼요.</p>${pick}`;
  return h;
}
async function stlLoad(name, getTables) {
  try {
    const P = parseRows(await getTables());
    if (!P || !P.rows.length) return toast('비용·주문번호(또는 운송장) 칸이 있는 표를 못 찾았어요');
    const ym = mainMonth(P.rows) || S.ym;
    (D.stl ||= {})[ym] = { name, at: Date.now(), rows: P.rows };
    D.co[ym] = P.rows.reduce((a, q) => a + q.amt, 0);
    S.ym = ym; commit();
    toast(`${+ym.slice(5)}월 정산서 ${P.rows.length}줄 대조`);
  } catch (e) { console.error(e); toast(e.message?.includes('.xls') ? e.message : '파일을 읽지 못했어요'); }
}
function stlBind() {
  const f = $('#stlFile');
  if (f) f.onchange = e => { const x = e.target.files[0]; e.target.value = ''; if (x) stlLoad(x.name, async () => readTable(x.name, await x.arrayBuffer())); };
  const pb = $('#stlPasteBtn'); if (pb) pb.onclick = () => { $('#stlPaste').hidden = false; $('#stlTxt').focus(); };
  const go = $('#stlGo'); if (go) go.onclick = () => { const t = $('#stlTxt').value; if (t.trim()) stlLoad('붙여넣기', async () => [readDelimited(t)]); };
  const cp = $('#stlCopy'); if (cp) cp.onclick = () => copyText(issueText(S.ym, stlRes(), won));
  const del = $('#stlDel');
  if (del) del.onclick = () => {
    if (!del.dataset.arm) { del.dataset.arm = 1; del.textContent = '한 번 더 누르면 지움 (내 기록은 그대로)'; return; }
    delete D.stl[S.ym]; commit(); toast('정산서를 지웠어요');
  };
  $('#stlBox').onclick = e => {
    const fx = e.target.closest('[data-fixfee]');
    if (fx) { const it = D.items.find(i => i.id === fx.dataset.fixfee); if (it) { it.fee = +fx.dataset.v; commit(); toast('설치비를 고쳤어요'); } return; }
    const ax = e.target.closest('[data-addx]');
    if (ax) {
      const x = stlRes().extras[+ax.dataset.addx]; if (!x) return;
      const q = x.rows[0], fl = x.co.lift && D.rates.lift ? x.co.lift / D.rates.lift + 2 : '';
      const it = { id: uid(), d: q.d || S.ym + '-01', p: q.p, q: 1, on: q.on, w: q.w, fee: x.co.fee, lq: x.co.lift ? 1 : 0, fl, aa: x.co.asm || '', m: '정산서에서 추가' };
      D.items.push(it); commit(); editItem(it); toast('기록 추가 — 이름·주소를 채워 주세요');
      return;
    }
    const c = e.target.closest('[data-item]');
    if (c && !e.target.closest('summary')) editItem(D.items.find(i => i.id === c.dataset.item));
  };
}

// 복사가 막히면(권한·http) 글상자에 띄워서 길게 눌러 복사하게
async function copyText(t) {
  const o = $('#cpOut');
  try { await navigator.clipboard.writeText(t); if (o) o.hidden = true; toast('복사했어요'); }
  catch { if (o) { o.hidden = false; o.value = t; o.focus(); o.select(); } toast('아래 글을 길게 눌러 복사하세요'); }
}

function download(name, text, type) {
  saveBlob(name, new Blob([text], { type }));
}
function saveBlob(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- 클라우드 ----------
function renderCloud() {
  const box = $('#cloudBox'); if (!box) return;
  const st = cloud.state;
  if (st === 'off') { box.innerHTML = '<p class="addr">확인 중…</p>'; return; }
  if (st === 'nocfg') {
    box.innerHTML = `<p class="addr">아직 연결 안 됨 — 데이터는 이 휴대폰에만 있어요.${cloud.err ? '<br>' + esc(cloud.err) : ''}</p>`;
    return;
  }
  if (st === 'out') {
    box.innerHTML = `<p class="addr">두 휴대폰에서 <b>같은 이메일</b>로 로그인하면 데이터·사진이 같이 보여요. 처음 한 번만 [가입].</p>
      <label class="f"><span>이메일</span><input id="clEmail" type="email" autocomplete="username" inputmode="email"></label>
      <label class="f"><span>비밀번호 (6자 이상)</span><input id="clPw" type="password" autocomplete="current-password"></label>
      <div class="row"><button class="btn main" id="clIn">로그인</button><button class="btn" id="clUp">처음이면 가입</button></div>
      <p class="addr" id="clMsg"></p>`;
    const go = async fn => {
      const em = $('#clEmail').value, pw = $('#clPw').value, msg = $('#clMsg');
      if (!em || !pw) { msg.textContent = '이메일과 비밀번호를 넣어 주세요'; return; }
      msg.textContent = '잠시만요…';
      try {
        const r = await fn(em, pw);
        msg.textContent = r === 'confirm' ? '메일함에서 확인 링크를 누른 뒤 [로그인]을 눌러 주세요' : '';
      } catch (e) { msg.textContent = e.message; }
    };
    $('#clIn').onclick = () => go(login);
    $('#clUp').onclick = () => go(signup);
    return;
  }
  const t = cloud.lastAt ? new Date(cloud.lastAt).toTimeString().slice(0, 5) : '';
  box.innerHTML = `<div class="card"><b>${esc(cloudLabel())}</b>${t ? ` · ${t}` : ''}<div class="addr">${esc(cloud.email)}로 로그인됨. 저장할 때마다 자동으로 올리고, 20초마다 다른 폰 것을 받아요. 신호가 없으면 폰에 저장해 두었다가 나중에 올려요.</div>${cloud.err ? `<div class="addr red">${esc(cloud.err)}</div>` : ''}</div>
    <div class="row"><button class="btn" id="clSync">지금 동기화</button><button class="btn" id="clOut">로그아웃</button></div>`;
  $('#clSync').onclick = () => syncNow();
  $('#clOut').onclick = e => {
    const b = e.target;
    if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = '한 번 더 누르면 로그아웃'; return; }
    logout(); // 이 폰 데이터는 그대로 남는다
  };
}

// ---------- 정산서에서 읽은 단가 (단가표 자동 갱신) ----------
// 배송 완료·기록 저장 때 설치비는 정산서 금액(같은 제품명)이 먼저 들어가고, 없으면 자주 하는 제품.
// 양중 층당 금액은 지난 기록 합계까지 바뀌므로 자동으로 안 바꾸고 버튼으로 바꾼다.
function bookHtml() {
  const yms = Object.keys(D.stl || {}).filter(k => D.stl[k]?.rows?.length).sort();
  if (!yms.length) return `<p class="addr">[정산] 탭에 회사 정산서를 넣으면 제품별 설치비를 거기서 읽어 와요. 배송 완료 때 같은 제품이면 그 금액이 먼저 들어가요 (최근 정산서 > 이전 정산서 > 위 자주 하는 제품).</p>`;
  const B = book(), L = liftRate(D.stl, D.items), pd = presetDiffs(D.presets, B);
  const mo = ym => +ym.slice(5) + '월';
  let h = `<p class="addr">정산서 ${yms.map(mo).join('·')} · 제품 ${B.size}개. 배송 완료 때 같은 제품명이면 최근 정산서 금액이 먼저 들어가요.</p>`;
  if (L && L.lift !== +D.rates.lift) h += `<div class="card warnbox">${mo(L.ym)} 정산서 양중은 층당 <b>${won(L.lift)}</b> (${L.n}건${L.odd ? `, 다른 금액 ${L.odd}건` : ''}) — 지금 설정 ${won(D.rates.lift)}
    <div class="addr">바꾸면 금액이 고정 안 된 지난 기록 합계도 새 금액으로 다시 계산돼요.</div><button class="btn sm" id="bkLift" data-v="${L.lift}">양중 층당 ${won(L.lift)}으로 바꾸기</button></div>`;
  else if (L) h += `<p class="addr">양중 층당 ${won(L.lift)} — ${mo(L.ym)} 정산서와 같음 ✓</p>`;
  if (pd.length) h += `<div class="card warnbox">자주 하는 제품 중 정산서와 금액이 다른 것 ${pd.length}개<div class="addr">${pd.map(x => `${esc(x.n)} ${won(x.fee)} → ${won(x.to)} (${mo(x.ym)})`).join('<br>')}</div><button class="btn sm" id="bkPre">정산서 금액으로 바꾸기</button></div>`;
  const list = [...B.values()].sort((a, b) => b.ym.localeCompare(a.ym) || b.cnt - a.cnt);
  const changed = list.filter(x => x.prev != null && x.prev !== x.fee).length;
  if (list.length) h += `<details class="card"><summary>제품별 설치비 ${list.length}개 보기${changed ? ` · 지난 정산서와 달라진 것 ${changed}개` : ''}</summary>
    <table class="s">${list.map(x => `<tr><td>${esc(x.n)}<div class="addr">${mo(x.ym)} ${x.cnt}건${x.prev != null && x.prev !== x.fee ? ` · <span class="red">${mo(x.prevYm)} ${won(x.prev)}</span>` : ''}</div></td><td>${won(x.fee)}</td></tr>`).join('')}</table></details>`;
  return h;
}
function bookBind() {
  const lb = $('#bkLift');
  if (lb) lb.onclick = () => { D.rates.lift = +lb.dataset.v; commit(); toast('양중 층당 ' + won(D.rates.lift)); };
  const pb = $('#bkPre');
  if (pb) pb.onclick = () => { const pd = presetDiffs(D.presets, book()); for (const x of pd) D.presets[x.i].fee = x.to; commit(); toast(`자주 하는 제품 ${pd.length}개 고침`); };
}

// ---------- 단가 설정 ----------
function renderRate() {
  const R = D.rates;
  $('#rateBox').innerHTML = `<p class="addr">단가는 수시로 바뀌어요. 최근 정산서 기준으로 고쳐 주세요.</p>
    <div class="grid2">
      <label class="f"><span>양중비 (층당, 엘베 없을 때)</span><input data-r="lift" type="number" value="${R.lift}"></label>
      <label class="f"><span>소파 내림</span><input data-r="sofa" type="number" value="${R.sofa}"></label>
      <label class="f"><span>침대 프레임 내림</span><input data-r="bed" type="number" value="${R.bed}"></label>
      <label class="f"><span>매트리스·욕실장 내림</span><input data-r="mat" type="number" value="${R.mat}"></label>
      <label class="f"><span>조립 프로모션 (기본)</span><input data-r="asm" type="number" value="${R.asm}"></label>
    </div>
    <h3>제품별 설치비</h3>
    ${D.presets.map((p, i) => `<div class="row"><input class="search" style="margin:0;flex:2" data-pn="${i}" value="${esc(p.n)}"><input class="search" style="margin:0;flex:1" data-pf="${i}" type="number" value="${p.fee}"><button class="btn sm warn" data-pd="${i}">삭제</button></div>`).join('')}
    <button class="btn" id="addPreset">제품 추가</button>
    <h3>정산서에서 읽은 단가</h3>
    <div id="bookBox">${bookHtml()}</div>
    <h3>현장 바로가기</h3>
    <label class="f"><span>길찾기 앱</span><select id="navApp">${NAV_APPS.map(a => `<option value="${a.k}" ${(D.prefs.nav || 'kakao') === a.k ? 'selected' : ''}>${a.label}</option>`).join('')}</select></label>
    <label class="f"><span>문자 기본 내용 — {이름} {날짜} {시간} {제품} {주소} 는 자동으로 바뀌어요</span><textarea id="smsTpl" rows="3">${esc(D.prefs.sms || DEFAULT_SMS)}</textarea></label>
    <div class="row"><button class="btn sm" id="smsReset">문자 기본값으로</button></div>
    <h3>클라우드 (두 폰 같이 쓰기)</h3>
    <div id="cloudBox"></div>
    <h3>사진</h3>
    <label class="check"><input type="checkbox" id="phBtn" ${D.prefs.photoBtn === 1 ? 'checked' : ''}> 배송 카드에 📷 사진 버튼 보이기 (쿠팡이 앱 사진을 안 받아서 기본은 숨김 · 찍어 둔 사진은 켜면 다시 보여요)</label>
    <label class="f"><span>상차지 주소 — 상차 사진엔 GPS로 찾은 주소가 자동으로 들어가요. 주소를 못 찾을 때(신호 없음)만 이걸 써요</span><input id="loadAddr" class="search" style="margin:0" placeholder="예: ○○시 ○○구 ○○로 12 (○○물류)" value="${esc(D.prefs.loadAddr || '')}"></label>
    <label class="check"><input type="checkbox" id="phSave" ${D.prefs.photoSave === 0 ? '' : 'checked'}> 찍을 때 휴대폰(갤러리 › Download)에도 바로 저장</label>
    <p class="addr" id="phInfo">사진 저장 공간 확인 중…</p>
    <h3>데이터</h3>
    <p class="addr">휴대폰에만 저장돼요. 가끔 내보내기로 백업해 두세요. 예전 기록장(아티팩트)에서 내보낸 JSON도 가져올 수 있어요.</p>
    <div class="row"><button class="btn" id="exp">내보내기 (JSON)</button><label class="btn">가져오기<input id="imp" type="file" accept="application/json,.json" hidden></label></div>`;
  document.querySelectorAll('[data-r]').forEach(i => i.onchange = () => { R[i.dataset.r] = +i.value || 0; commit(); });
  document.querySelectorAll('[data-pn]').forEach(i => i.onchange = () => { D.presets[+i.dataset.pn].n = i.value.trim(); commit(); });
  document.querySelectorAll('[data-pf]').forEach(i => i.onchange = () => { D.presets[+i.dataset.pf].fee = +i.value || 0; commit(); });
  document.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => { D.presets.splice(+b.dataset.pd, 1); commit(); });
  $('#navApp').onchange = e => { D.prefs.nav = e.target.value; commit(); toast('길찾기: ' + e.target.selectedOptions[0].text); };
  $('#smsTpl').onchange = e => { D.prefs.sms = e.target.value.trim(); commit(); toast('문자 내용 저장'); };
  renderCloud();
  // 칠 때마다 바로 저장 (다시 그리지 않음 — 화면이 바뀌어도 글자가 안 날아가게). 칸에서 나가면 한 번 알림.
  $('#loadAddr').oninput = e => { const v = e.target.value.trim(); if (v) D.prefs.loadAddr = v; else delete D.prefs.loadAddr; save(D); syncSoon(3000); };
  $('#loadAddr').onchange = e => toast(e.target.value.trim() ? '상차지 주소 저장' : '상차지 주소 지움');
  $('#phBtn').onchange = e => { D.prefs.photoBtn = e.target.checked ? 1 : 0; commit(); toast(e.target.checked ? '사진 버튼 보임' : '사진 버튼 숨김'); };
  $('#phSave').onchange = e => { D.prefs.photoSave = e.target.checked ? 1 : 0; commit(); };
  storageInfo().then(si => {
    const el = $('#phInfo'); if (!el) return;
    const mb = n => (n / 1048576).toFixed(n < 1048576 * 10 ? 1 : 0) + 'MB';
    el.textContent = `앱 안 사진 ${S.pall}장 · 쓰는 공간 ${mb(si.used)}${si.quota ? ' / 한도 ' + mb(si.quota) : ''}${si.persisted ? ' · 자동 삭제 안 됨' : ''}. 사진은 이 휴대폰에만 있어요 (JSON 내보내기에 안 들어감).`;
  });
  $('#smsReset').onclick = () => { delete D.prefs.sms; commit(); };
  bookBind();
  $('#addPreset').onclick = () => { D.presets.push({ n: '새 제품', fee: 0 }); commit(); };
  $('#exp').onclick = () => download(`배송정산_백업_${today()}.json`, exportJSON(D), 'application/json');
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let pv;
    try { pv = importPreview(D, await f.text()); }
    catch { return toast('JSON 파일을 읽지 못했어요'); }
    askImport(pv, f.name);
  };
}

// 가져오기 확인 창: 새 건 / 기록장과 다른 건(고를 때만 바꿈) / 앱에만 있는 건(그대로). 지우는 건 없음.
const FIELD = { d: '날짜', t: '시간', o: '순서', c: '이름', a: '주소', ph: '전화', p: '제품', q: '수량', fee: '설치비', fl: '층', lq: '양중', la: '양중비',
  sq: '쇼파 내림', bq: '침대 내림', mq: '매트 내림', da: '내림비', aq: '조립', aa: '조립비', w: '운송장', on: '주문번호', m: '메모', cs: '연락', st: '상태', rid: '기록 연결', pics: '사진' };
const ST = { todo: '예정', done: '완료', skip: '미배송' };
function fval(k, v) {
  if (v === undefined || v === null || v === '') return '빈칸';
  if (k === 'st') return ST[v] || v;
  if (k === 'pics') return Array.isArray(v) ? v.length + '장' : '?';
  if (['fee', 'la', 'da', 'aa'].includes(k)) return won(+v);
  if (k === 'lq') return +v ? '있음' : '없음';
  const t = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return t.length > 18 ? t.slice(0, 17) + '…' : t;
}
function askImport(pv, name) {
  const f = $('#dlgForm'), dlg = $('#dlg');
  const cnt = (list, k) => list.filter(x => x.kind === k).length;
  const fresh = !D.items.length && !D.plans.length;
  const shown = pv.changed.slice(0, 30);
  const row = c => {
    const x = c.cur;
    const fs = c.fields.map(k => `<li><b>${FIELD[k] || k}</b> ${esc(fval(k, c.cur[k]))} → ${esc(fval(k, c.x[k]))}</li>`).join('');
    return `<div class="card"><span class="addr">${c.kind === 'items' ? '기록' : '예정'} · ${esc(x.d || '')} · ${esc(x.c || '')} ${esc(x.p || '')}</span><ul class="imd">${fs}</ul></div>`;
  };
  f.innerHTML = `<div class="lift"><h3>가져오기 — ${esc(name)}</h3>
    <p>${pv.proto ? '기록장(아티팩트) 데이터' : '앱 백업'} · 지우는 건 없어요</p>
    <p><b>새로 넣을 건 ${pv.add.length}건</b> (기록 ${cnt(pv.add, 'items')} · 예정 ${cnt(pv.add, 'plans')})<br>
    이미 같은 건 ${pv.same}건 · 앱에만 있는 건 ${pv.onlyApp}건 (그대로 둠)</p>
    ${pv.changed.length ? `<p><b>앱과 내용이 다른 건 ${pv.changed.length}건</b> — 앱 값 → 가져올 파일 값</p>
      <div class="imlist">${shown.map(row).join('')}${pv.changed.length > shown.length ? `<p class="addr">… 외 ${pv.changed.length - shown.length}건</p>` : ''}</div>
      <label class="check"><input type="checkbox" id="imUpd"> 다른 ${pv.changed.length}건을 파일 내용으로 바꾸기 (앱에서 고친 게 있으면 덮어써져요)</label>` : ''}
    ${pv.photos?.length ? `<p><b>기록장 사진 ${pv.photos.length}장</b> — 그 건에 붙여 이 휴대폰에 넣어요 (이미 있는 사진은 건너뜀)${cloud.state === 'in' ? ', 클라우드에도 올라가요' : ''}</p>` : ''}
    <label class="check"><input type="checkbox" id="imSet" ${fresh ? 'checked' : ''}> 단가표·자주 하는 제품도 파일 것으로${fresh ? '' : ' (지금 앱 단가가 바뀌어요)'}</label>
  </div><div class="row"><button class="btn" value="cancel" style="flex:1">취소</button><button class="btn main" value="go" style="flex:2">가져오기</button></div>`;
  dlg.onclose = () => {
    if (dlg.returnValue !== 'go') return;
    const update = !!$('#imUpd')?.checked, settings = !!$('#imSet')?.checked;
    const r = applyImport(D, pv, { update, settings });
    commit();
    const msg = `${r.added}건 넣음${r.updated ? ` · ${r.updated}건 바꿈` : ''}`;
    if (!pv.photos?.length) return toast(msg);
    importPackPhotos(pv.photos).then(n => toast(msg + n)).catch(() => toast(msg + ' · 사진은 못 넣었어요 (저장 공간 확인)'));
  };
  dlg.returnValue = ''; dlg.showModal();
}

// 기록장 사진 넣기 (가져오기 파일의 fdPhotos). 돌려주는 값은 알림 뒤에 붙일 글.
async function importPackPhotos(photos) {
  const have = new Set((await allPhotos()).map(p => p.id));
  const { list, noPlan, bad, dup } = packToPhotos(photos, D.plans, have);
  let n = 0;
  for (const { b64, mime, ...ph } of list) {
    await putPhoto({ ...ph, blob: new Blob([b64ToBytes(b64)], { type: mime }) });
    n++;
  }
  if (n) { askPersist(); syncSoon(1000); await refreshCounts(); }
  const skip = [dup && `이미 있음 ${dup}`, noPlan && `건 없음 ${noPlan}`, bad && `못 읽음 ${bad}`].filter(Boolean).join(' · ');
  return ` · 사진 ${n}장${skip ? ` (${skip})` : ''}${n && D.prefs.photoBtn !== 1 ? ' — 설정 › 사진 버튼 켜면 보여요' : ''}`;
}

// ---------- 달력 ----------
const short = n => n >= 10000 ? (Math.round(n / 1000) / 10) + '만' : n ? won(n) : '';
function renderCal() {
  const t = today();
  if (!S.cd || !S.cd.startsWith(S.ym)) S.cd = t.startsWith(S.ym) ? t : null;
  const M = monthCal(S.ym, D.items, D.plans, i => calc(i, D.rates).total);
  let h = '<div class="cal-h">' + [...WD].map(w => `<span>${w}</span>`).join('') + '</div><div class="cal">';
  for (let i = 0; i < M.first; i++) h += '<span class="cc e"></span>';
  for (const c of M.cells) {
    const a = c.amt ? (0.12 + 0.55 * c.amt / M.max).toFixed(2) : 0;
    h += `<button class="cc${c.k === t ? ' td' : ''}${c.k === S.cd ? ' sel' : ''}${c.wd === 0 ? ' sun' : c.wd === 6 ? ' sat' : ''}" data-cd="${c.k}" style="--a:${a}" aria-label="${c.d}일">
      <b>${c.d}</b>${c.n ? `<em>${c.n}건</em><small>${short(c.amt)}</small>` : c.todo ? `<em>예정 ${c.todo}</em>` : ''}
      <span class="dots">${c.todo ? '<i class="d2"></i>' : ''}${c.skip ? '<i class="d3"></i>' : ''}</span></button>`;
  }
  h += '</div><div class="cal-lg"><span><i class="d1"></i>완료 (진할수록 금액 큼)</span><span><i class="d2"></i>예정 남음</span><span><i class="d3"></i>미배송</span></div>';
  if (S.cd) {
    const R = D.items.filter(i => i.d === S.cd);
    const P = D.plans.filter(p => p.d === S.cd && p.st !== 'done').sort((a, b) => (a.o ?? 0) - (b.o ?? 0));
    h += `<div class="day"><span>${dlabel(S.cd)}</span><span>완료 ${R.length}건 · ${won(R.reduce((a, i) => a + calc(i, D.rates).total, 0))}${P.length ? ` · 남은 ${P.length}` : ''}</span></div>`;
    h += R.map(i => `<div class="card cr" data-item="${i.id}"><i class="dot d1"></i><span class="sp"><b>${esc(i.c)}</b> ${esc(i.p)}</span><span class="amt">${+i.fee ? won(calc(i, D.rates).total) : '<span class="tag no">설치비 없음</span>'}</span></div>`).join('');
    h += P.map(p => `<div class="card cr" data-goplan="${p.id}"><i class="dot ${p.st === 'skip' ? 'd3' : 'd2'}"></i><span class="sp"><b>${esc(p.c)}</b> ${esc(p.p)}</span><span class="amt">${p.st === 'skip' ? '미배송' : '예정'}</span></div>`).join('');
    if (!R.length && !P.length) h += '<div class="empty">이 날은 기록이 없어요</div>';
    h += `<button class="btn" data-goday="${S.cd}" style="width:100%">이 날 배송 예정 화면으로</button>`;
  }
  $('#calBox').innerHTML = h;
}
function calAction(e) {
  const c = e.target.closest('[data-cd]'); if (c) { S.cd = c.dataset.cd; return renderCal(); }
  const r = e.target.closest('[data-item]'); if (r) return editItem(D.items.find(i => i.id === r.dataset.item));
  const p = e.target.closest('[data-goplan]');
  const g = e.target.closest('[data-goday]');
  if (p || g) {
    const x = p && D.plans.find(q => q.id === p.dataset.goplan);
    S.pd = x ? x.d : g.dataset.goday; S.found = x ? x.id : null; S.view = 'plan'; commit(); scrollTo(0, 0);
  }
}

// ---------- 화면 ----------
function render() {
  renderHead();
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
  for (const v of ['plan', 'cal', 'rec', 'set', 'rate']) $('#v-' + v).hidden = v !== S.view;
  ({ plan: renderPlan, cal: renderCal, rec: renderRec, set: renderSet, rate: renderRate })[S.view]();
}

document.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) { S.view = b.dataset.v; commit(); } };
$('#mPrev').onclick = () => { const d = new Date(S.ym + '-01T00:00'); d.setMonth(d.getMonth() - 1); S.ym = ymd(d).slice(0, 7); commit(); };
$('#mNext').onclick = () => { const d = new Date(S.ym + '-01T00:00'); d.setMonth(d.getMonth() + 1); S.ym = ymd(d).slice(0, 7); commit(); };
document.querySelector('.datebar').onclick = e => { const b = e.target.closest('[data-dd]'); if (b) { S.pd = addDays(today(), +b.dataset.dd); S.found = null; commit(); } };
$('#pDate').onchange = e => { S.pd = e.target.value || today(); S.found = null; commit(); };
$('#planList').onclick = planAction;
$('#calBox').onclick = calAction;
$('#planList').onchange = planTime;
$('#addPlan').onclick = () => editPlan(null);
$('#pasteList').onclick = () => pasteBox();
$('#addItem').onclick = () => editItem(null);
$('#recList').onclick = e => { const c = e.target.closest('[data-item]'); if (c) editItem(D.items.find(i => i.id === c.dataset.item)); };
$('#q').oninput = e => search(e.target.value);
$('#qres').onclick = e => {
  const r = e.target.closest('[data-item]'); if (r) return editItem(D.items.find(i => i.id === r.dataset.item));
  const c = e.target.closest('[data-jump]'); if (!c) return;
  const p = D.plans.find(x => x.id === c.dataset.jump);
  S.pd = p.d; S.found = p.id; $('#q').value = ''; $('#qres').innerHTML = ''; commit();
};
$('#ocrFile').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) ocr(fs); };

render();
refreshCounts();
openShared();
initCloud(D, {
  onStatus: () => { renderHead(); if (S.view === 'rate') renderCloud(); },
  onChange: n => { save(D); render(); toast(`다른 폰에서 ${n}건 받음`); },
  onPhotos: () => refreshCounts(),
});
