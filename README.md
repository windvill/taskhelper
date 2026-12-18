# 가구 배송·설치 기사용 업무 앱 (furniture-delivery-app)

가구 배송·설치 기사가 **전날 사전배송목록 → 상차 → 배송 → 월 정산**까지 휴대폰 하나로 처리하는 앱.
지금은 Claude 아티팩트로 만든 웹 프로토타입(가구 배송 정산 기록장)으로 실제 업무에 쓰고 있고,
이 저장소는 그것을 정식 앱(PWA)으로 옮기기 위한 프로젝트다.

**앱 주소: https://taskhelper-xi.vercel.app** (main에 푸시하면 Vercel이 자동 배포)

## 왜 앱으로 옮기나

프로토타입은 Claude 페이지 안에서 돌아가서 다음이 막혀 있다.

| 문제 | 원인 | 앱에서 |
|---|---|---|
| 후방 카메라가 기본으로 안 뜸 | 카메라 직접 제어 불가 (파일 선택으로 우회) | `getUserMedia`로 후방 카메라 고정 |
| GPS 위치 못 넣음 | 위치 권한 차단 | Geolocation + 역지오코딩 |
| 바코드 실시간 스캔 불가 | 사진 찍은 뒤 판독만 가능 | 카메라 화면에 비추면 바로 인식 |
| 저장할 때마다 새로고침 | 페이지 전체를 다시 게시하는 저장 방식 | DB에 건별 저장 |
| 공개 링크 · 주소창 | 아티팩트 구조 | 로그인 · 홈 화면 앱 |

## 구조 (4개 덩어리)

```
[입력]  다른 폰으로 찍은 사전배송목록 사진 → OCR → 텍스트
        카메라(바코드·운송장) / 수기 입력
   │
   ▼
[DB]   입력 데이터 저장 · 정제 (중복 묶기, 운송장·주문번호 정규화, 단가 매칭)
   │
   ▼
[프론트엔드]  배송 예정 · 상차 체크 · 달력 · 배송 기록 · 월 정산 · 단가 설정
   │
   ▲
[백엔드]  (가능하면) 회사 배송 앱·정산 데이터 자동 수집 → DB 반영
```

자세한 내용은 [docs/architecture.md](docs/architecture.md), 기능은 [docs/features.md](docs/features.md),
데이터 구조는 [docs/data-model.md](docs/data-model.md), 단계별 계획은 [docs/roadmap.md](docs/roadmap.md).
**진행 기준(사용자 인터뷰)은 [docs/project-brief.md](docs/project-brief.md).**

## 기술 스택 (제안)

- 프론트: PWA (Vite + 바닐라 JS 또는 React), 홈 화면 설치, 오프라인 우선
- 배포: Vercel
- DB/인증/사진 저장: Supabase (Postgres + Storage + Auth) 무료 플랜으로 시작
- OCR: Claude API 비전 (사전배송목록 사진 → JSON), 바코드는 브라우저 `BarcodeDetector` + ZXing 대체
- 백엔드: Vercel Serverless Functions (OCR 프록시, 정산 엑셀 업로드 파싱)

## 개인정보 주의

고객 이름·주소·전화번호·운송장번호를 다룬다.
- 이 저장소는 함께 작업할 사람을 위해 **공개**로 둔다. 그래서 **실제 고객 데이터는 절대 커밋하지 않는다** (테스트는 가짜 이름·주소로).
- API 키는 코드에 넣지 않고 `.env` 또는 Vercel 환경 변수로만 관리 (`.env`는 `.gitignore`에 포함).

## 지금 들어 있는 것 (1단계 뼈대)

빌드 도구 없이 바로 돌아가는 PWA (HTML + JS 모듈).

| 파일 | 내용 |
|---|---|
| `index.html`, `css/app.css` | 화면: 배송 예정 · 배송 기록 · 월 정산 · 단가 설정 |
| `js/app.js` | 화면 동작 (같은 이름+주소 묶기, 순서 ▲▼, 연락 상태, 박스별 상차 체크, 완료 → 기록, 번호 끝 4자리 검색, 월 정산·CSV) |
| `js/rates.js` | 정산 계산 (양중: 엘베 없을 때만 (층-2)×층당 · 내림 · 조립), 소파 단가표 |
| `js/store.js` | 휴대폰 저장(localStorage), JSON 내보내기/가져오기 |
| `js/xlsx.js`, `js/settle.js` | 정산 대조: 회사 정산서(.xlsx·.csv·붙여넣기)를 라이브러리 없이 읽고, 주문번호·운송장으로 내 기록과 맞춰 빠진 건·양중/내림 누락·단가 차이 찾기 |
| `api/ocr.js` | Vercel 서버리스: 사전배송목록 사진 → Claude API → 배송 예정 목록 |
| `manifest.webmanifest`, `sw.js`, `icons/` | 홈 화면 설치 · 오프라인 |

## 실행 방법

- **내 컴퓨터에서 보기**: 저장소 폴더에서 `npx serve .` 후 브라우저로 열기 (사진 OCR은 Vercel에서만 동작)
- **배포 (Vercel)**: vercel.com → Add New Project → 이 저장소 선택 → 그대로 Deploy
  → Settings > Environment Variables 에 `ANTHROPIC_API_KEY` 추가 → Redeploy
- **휴대폰 설치**: 배포 주소를 크롬으로 열고 메뉴 → 홈 화면에 추가
