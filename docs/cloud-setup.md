# 클라우드 연결 작업 (PC의 Claude Code에서 실행)

클라우드 작업 공간에서는 supabase.co·vercel.com 접속이 막혀 있어 이 단계만 PC에서 한다.
앱 코드는 이미 완료됨(`js/cloud.js`, `js/sync.js`, `api/config.js`). 여기서는 **연결 설정만** 한다.
기준은 [project-brief.md](project-brief.md). 모든 안내·보고는 한국어, 휴대폰에서 읽기 좋게 짧게.

## 지켜야 할 것
- 저장소는 **공개**다. DB 비밀번호, service_role / secret 키, 액세스 토큰은 **절대 커밋·출력하지 않는다**. `.env*`, `supabase/.temp/`, `.vercel/` 는 커밋 금지(.gitignore 확인).
- 앱에 넣는 키는 **공개 키**(publishable `sb_publishable_…` 또는 anon)만. secret / service_role 은 어디에도 넣지 않는다.
- **돈이 드는 선택은 하지 않는다.** Supabase는 Free 플랜, Vercel은 Hobby. 비용이 0이 아니라고 나오면 멈추고 사용자에게 묻는다.
- 로그인(브라우저 창)은 사용자가 직접 한다. 창이 뜨면 무엇을 누르면 되는지 한 줄로 안내.
- 고객 데이터 삭제·되돌릴 수 없는 일은 먼저 묻는다.

## 지금 상태 (12/18)
- Supabase 프로젝트 **taskhelper** 만들어 둠 (조직 windvill's Org, Free, 서울 ap-northeast-2, ref `vczkywqjqawsdpatdksz`). **새로 만들지 말고 이걸 쓴다.**
- 예전 프로젝트 "windvill's Project"(싱가포르, 일시정지)는 건드리지 않는다.
- `docs/supabase.sql` **적용됨** (마이그레이션 `taskhelper_recs_photos_rls`, 표·버킷·RLS 확인).
- Vercel 환경 변수 `SUPABASE_URL`·`SUPABASE_ANON_KEY`(공개 키) **들어감**, `/api/config` → ok:true.
- 이메일 확인 꺼짐, 두 폰 로그인, 새 가입 막음 — 12/18 확인. 연결 작업 끝.

## 할 일
1. 준비: Node 18+ 와 git 확인, 저장소 클론(이미 있으면 `git pull`).
2. **Supabase**
   - Supabase 커넥터(MCP)가 있으면 그걸 쓰고, 없으면 Supabase CLI(`npx supabase login`, 사용자가 브라우저에서 로그인)로 위 프로젝트에 연결.
   - [`docs/supabase.sql`](supabase.sql) 을 그 프로젝트에 실행 (표 `recs`, 버킷 `photos`, RLS). 여러 번 실행해도 안전하게 짜여 있음.
   - 인증 설정: 이메일 로그인 켜기, **이메일 확인(Confirm email) 끄기**. (Management API `PATCH /v1/projects/{ref}/config/auth` 의 `mailer_autoconfirm: true` 등, 안 되면 대시보드 위치를 안내)
   - 프로젝트 URL과 공개 키 확인.
3. **Vercel**
   - Vercel CLI(`npx vercel …`)로 로그인 → 기존 프로젝트 `taskhelper`(팀 windvill)에 연결.
   - 환경 변수 추가 (Production·Preview·Development): `SUPABASE_URL` = 프로젝트 URL, `SUPABASE_ANON_KEY` = 공개 키.
   - 다시 배포(production). 앱 주소: https://taskhelper-xi.vercel.app
4. **확인**
   - `https://taskhelper-xi.vercel.app/api/config` 가 `"ok":true` 인지.
   - 가능하면 SQL로 `recs` 표·`photos` 버킷·RLS 정책이 있는지 확인.
5. **사용자 안내** (짧게)
   - 두 폰 모두 앱 [설정] → 클라우드: 데이터 많은 폰에서 먼저 **처음이면 가입**, 다른 폰은 **로그인** (같은 이메일).
   - 두 폰 다 로그인되면 알려 달라고 하고, 그때 **새 가입 막기**(`disable_signup: true` 또는 대시보드 Authentication → Sign In / Providers → Allow new users to sign up 끄기)를 한다.
6. [roadmap.md](roadmap.md) 5단계 체크박스 갱신(비밀값 없이) → main 에 커밋·푸시.
