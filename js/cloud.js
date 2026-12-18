// 클라우드 동기화 (Supabase). 휴대폰 2대가 같은 계정으로 로그인하면 같은 데이터를 본다.
// 오프라인 먼저: 데이터는 늘 휴대폰에 먼저 저장되고, 신호가 있을 때 올리고 받는다.
// 설정값(주소·공개 키)은 /api/config (Vercel 환경 변수)에서 받는다. 저장소에는 없다.
import { diff, markPushed, applyRows, lastStamp } from './sync.js';
import { allPhotos, putPhoto, getPhoto, delPhoto } from './photodb.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
const CFG_KEY = 'fd-cloud-cfg';
const DELS_KEY = 'fd-photo-dels';

export const cloud = {
  state: 'off',   // off(준비 중) | nocfg(설정 안 됨) | out(로그인 전) | in(로그인됨)
  email: '',
  busy: false,
  lastAt: 0,      // 마지막으로 성공한 동기화 (휴대폰 시각 ms)
  err: '',
  offline: typeof navigator !== 'undefined' && navigator.onLine === false,
};

let sb = null, uid = '', D = null, hooks = {}, timer = 0, poll = 0, again = false;

function loadLib() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = LIB; s.async = true;
    s.onload = () => (window.supabase?.createClient ? ok(window.supabase) : no(new Error('클라우드 도구 없음')));
    s.onerror = () => no(new Error('클라우드 도구를 못 불러왔어요 (인터넷 확인)'));
    document.head.appendChild(s);
  });
}

async function getConfig() {
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    const j = await r.json();
    if (j.ok) { localStorage.setItem(CFG_KEY, JSON.stringify({ url: j.url, key: j.key })); return j; }
    if (j.error) cloud.err = j.error;
    localStorage.removeItem(CFG_KEY);
    return null;
  } catch {
    // 오프라인이면 지난번 값으로
    try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch { return null; }
  }
}

const status = () => hooks.onStatus?.();
const stKey = () => 'fd-sync-' + uid;
function loadSt() {
  try { return { snap: {}, last: '', first: true, ...JSON.parse(localStorage.getItem(stKey()) || '{}') }; }
  catch { return { snap: {}, last: '', first: true }; }
}
const saveSt = st => { try { localStorage.setItem(stKey(), JSON.stringify(st)); } catch (e) { console.error(e); } };

// 앱 시작 때 한 번. data: 앱 데이터 객체, onChange(): 받은 게 있어 다시 그려야 할 때, onStatus(): 상태 글자 갱신
export async function initCloud(data, h) {
  D = data; hooks = h || {};
  const cfg = await getConfig();
  if (!cfg) { cloud.state = 'nocfg'; status(); return; }
  try {
    const lib = await loadLib();
    sb = lib.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fd-cloud-auth' } });
  } catch (e) { cloud.state = 'nocfg'; cloud.err = e.message; status(); return; }
  sb.auth.onAuthStateChange((_ev, session) => setUser(session?.user || null));
  const { data: s } = await sb.auth.getSession();
  setUser(s?.session?.user || null);
  addEventListener('online', () => { cloud.offline = false; status(); syncSoon(0); });
  addEventListener('offline', () => { cloud.offline = true; status(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon(0); });
}

function setUser(u) {
  const was = uid;
  uid = u?.id || '';
  cloud.email = u?.email || '';
  cloud.state = uid ? 'in' : (sb ? 'out' : 'nocfg');
  clearInterval(poll);
  if (uid) {
    poll = setInterval(() => { if (!document.hidden) syncSoon(0); }, 20000);
    if (uid !== was) syncSoon(0);
  }
  status();
}

export async function login(email, pw) {
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
  if (error) throw new Error(korErr(error.message));
}
export async function signup(email, pw) {
  const { data, error } = await sb.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: location.origin } });
  if (error) throw new Error(korErr(error.message));
  return data.session ? 'in' : 'confirm'; // confirm: 메일 확인 링크를 눌러야 함
}
export async function logout() {
  await sb?.auth.signOut();
  setUser(null);
}

function korErr(m) {
  if (/Invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 틀려요';
  if (/Email not confirmed/i.test(m)) return '메일함에서 확인 링크를 먼저 눌러 주세요';
  if (/already registered|already been registered/i.test(m)) return '이미 가입된 이메일이에요. 로그인을 눌러 주세요';
  if (/Password should be at least/i.test(m)) return '비밀번호는 6자 이상으로 해 주세요';
  if (/Signups not allowed/i.test(m)) return '새 가입이 막혀 있어요 (Supabase 설정)';
  if (/fetch|network/i.test(m)) return '인터넷 연결을 확인해 주세요';
  return m;
}

// 앱에서 저장할 때마다 부른다 (잠깐 모았다가 한 번에)
export function syncSoon(ms = 1500) {
  if (cloud.state !== 'in') return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

export async function syncNow() {
  if (cloud.state !== 'in' || !uid) return;
  if (cloud.busy) { again = true; return; }
  cloud.busy = true; cloud.err = ''; status();
  try {
    const st = loadSt();
    let changed = 0;
    if (st.first) {
      // 이 휴대폰 첫 동기화: 서버에 있는 걸 먼저 받는다 (서버가 이김)
      const rows = await pullSince('');
      const r = applyRows(D, rows, st.snap, { first: true });
      changed += r.changed + await applyPhotos(r.photos);
      st.last = lastStamp(rows, st.last);
      st.first = false;
      saveSt(st);
    }
    // 올리기
    const { ups, dels } = diff(D, st.snap);
    const rows = [
      ...ups.map(r => ({ user_id: uid, kind: r.kind, id: r.id, data: r.data, deleted: false })),
      ...dels.map(r => ({ user_id: uid, kind: r.kind, id: r.id, data: null, deleted: true })),
    ];
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await sb.from('recs').upsert(rows.slice(i, i + 200), { onConflict: 'user_id,kind,id' });
      if (error) throw error;
    }
    markPushed(st.snap, ups, dels);
    saveSt(st);
    await pushPhotos();
    // 받기 (5초 겹쳐서 — 같은 순간에 올라간 줄을 놓치지 않게. 같은 줄을 두 번 받아도 결과는 같다)
    const since = st.last ? new Date(Date.parse(st.last) - 5000).toISOString() : '';
    const got = await pullSince(since);
    const r = applyRows(D, got, st.snap);
    changed += r.changed + await applyPhotos(r.photos);
    st.last = lastStamp(got, st.last);
    saveSt(st);
    cloud.lastAt = Date.now();
    cloud.offline = false;
    if (changed) hooks.onChange?.(changed);
  } catch (e) {
    cloud.err = korErr(e?.message || String(e));
    if (/fetch|network|Failed/i.test(e?.message || '')) cloud.offline = true;
    console.error(e);
  } finally {
    cloud.busy = false; status();
    if (again) { again = false; syncSoon(500); }
  }
}

async function pullSince(since) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from('recs').select('kind,id,data,deleted,updated_at').order('updated_at', { ascending: true }).range(from, from + 999);
    if (since) q = q.gt('updated_at', since);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

// ---------- 사진 ----------
const path = id => `${uid}/${id}.jpg`;
const photoMeta = p => ({ id: p.id, pid: p.pid, kind: p.kind, t: p.t, gps: p.gps ?? null, name: p.name });

async function pushPhotos() {
  // 앱에서 지운 사진 → 서버에서도 지움
  let dels = [];
  try { dels = JSON.parse(localStorage.getItem(DELS_KEY) || '[]'); } catch {}
  for (const id of dels.slice()) {
    const { error } = await sb.from('recs').upsert({ user_id: uid, kind: 'photo', id, data: null, deleted: true }, { onConflict: 'user_id,kind,id' });
    if (error) throw error;
    await sb.storage.from('photos').remove([path(id)]);
    dels = dels.filter(x => x !== id);
    localStorage.setItem(DELS_KEY, JSON.stringify(dels));
  }
  // 아직 안 올린 사진 올리기
  for (const p of await allPhotos()) {
    if (p.up || !p.blob) continue;
    const up = await sb.storage.from('photos').upload(path(p.id), p.blob, { upsert: true, contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    const { error } = await sb.from('recs').upsert({ user_id: uid, kind: 'photo', id: p.id, data: photoMeta(p), deleted: false }, { onConflict: 'user_id,kind,id' });
    if (error) throw error;
    await putPhoto({ ...p, up: 1 });
  }
}

// 받은 사진 줄: 사진 정보만 먼저 넣고(개수·목록), 사진 파일은 볼 때 받는다
async function applyPhotos(rows) {
  let n = 0;
  for (const r of rows) {
    const have = await getPhoto(r.id);
    if (r.deleted) { if (have) { await delPhoto(r.id); n++; } continue; }
    if (!have && r.data) { await putPhoto({ ...r.data, up: 1, blob: null }); n++; }
  }
  if (n) hooks.onPhotos?.();
  return 0; // 사진은 배송 데이터 변경으로 치지 않음 (onPhotos가 따로 다시 그림)
}

// 다른 폰에서 찍은 사진 파일 받기 (볼 때)
export async function fetchPhotoBlob(p) {
  if (p.blob) return p;
  if (cloud.state !== 'in') throw new Error('로그인해야 다른 폰 사진을 볼 수 있어요');
  const { data, error } = await sb.storage.from('photos').download(path(p.id));
  if (error) throw error;
  const full = { ...p, blob: data, up: 1 };
  await putPhoto(full);
  return full;
}

// 앱에서 사진을 지웠을 때 (서버에서도 지우도록 줄 세워 둠)
export function photoDeleted(id) {
  let dels = [];
  try { dels = JSON.parse(localStorage.getItem(DELS_KEY) || '[]'); } catch {}
  if (!dels.includes(id)) dels.push(id);
  localStorage.setItem(DELS_KEY, JSON.stringify(dels));
  syncSoon();
}

// 상태 한 줄 (헤더·설정)
export function cloudLabel() {
  if (cloud.state === 'in') {
    if (cloud.busy) return '☁ 동기화 중…';
    if (cloud.offline) return '☁ 오프라인 (폰에 저장됨)';
    if (cloud.err) return '☁ 동기화 오류';
    return cloud.lastAt ? '☁ 동기화됨' : '☁ 연결됨';
  }
  if (cloud.state === 'out') return '☁ 로그인 전';
  return '';
}
