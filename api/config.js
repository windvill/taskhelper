// 앱이 클라우드(Supabase)에 붙을 주소와 공개 키를 알려 준다.
// 값은 Vercel 프로젝트 설정 > Environment Variables 의 SUPABASE_URL, SUPABASE_ANON_KEY. (저장소에 넣지 않음)
// 공개 키(publishable/anon)는 원래 앱에 공개되는 값이고, 데이터는 RLS로 본인만 읽는다.
// secret / service_role 키는 절대 여기 넣지 않는다.
export default function handler(req, res) {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_ANON_KEY || '').trim();
  res.setHeader('Cache-Control', 'no-store');
  if (!url || !key) return res.status(200).json({ ok: false });
  if (/service_role|sb_secret_/.test(key) || roleOf(key) === 'service_role') {
    return res.status(200).json({ ok: false, error: 'SUPABASE_ANON_KEY 에 비밀 키가 들어 있어요. 공개(publishable/anon) 키로 바꿔 주세요.' });
  }
  return res.status(200).json({ ok: true, url, key });
}

// 예전 형식 키(JWT)면 안에 적힌 role 확인
function roleOf(k) {
  try { return JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role; } catch { return ''; }
}
