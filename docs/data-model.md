# 데이터 모델 (프로토타입 기준)

## plans (배송 예정)
| 필드 | 설명 |
|---|---|
| id | 고유 id |
| d | 배송일 YYYY-MM-DD |
| o | 그날 순서 |
| t | 배송 시간 (예: 9:30-10:30) |
| c / a | 고객 이름 / 주소 |
| ph | 고객 전화번호 (여러 개면 쉼표·슬래시) |
| p / q | 제품명 / 수량 |
| fl | 층수 |
| w / on | 운송장번호(여러 개면 쉼표) / 주문번호 |
| m | 특이사항·비고 |
| cs | 연락 상태 (ok, no, msg, pre, emp — 공백 구분) |
| st | todo / done / skip |
| rid | 완료 시 연결된 배송 기록 id |
| pics | 기록장에서 옮겨 온 사진 목록 (id, u, t, k=load/site). 기록장의 `ph`가 사진이라 앱에선 이름을 바꿈 |
| ev | 배송 완료 때 "엘리베이터 있음"을 골랐으면 1 (없음이면 0, 양중은 기록의 lq·fl) |
| bxn / lb / lc / ld | 박스 수 / 상차된 박스 수 / 스캔한 박스 바코드 목록(중복 확인용, 손 입력 상차는 코드 없음) / 상차 완료 여부 |

## photos (사진 — IndexedDB `fd-photos`, localStorage 아님)
| 필드 | 설명 |
|---|---|
| id | 고유 id |
| pid | 배송 예정 id (plans.id) |
| kind | load(상차) / site(배송지) |
| t | 찍은 시각 (ms) |
| gps | { lat, lng, acc(m) } 또는 null (2분 넘었거나 오차 300m 넘으면 안 씀) |
| name | 갤러리 저장 이름 (20261217_143205_site_1234.jpg) |
| blob | 도장(시간·종류·주소·GPS·제품·운송장 끝 4자리) 들어간 JPEG, 긴 변 1600px |

- JSON 내보내기에는 안 들어감. 6단계에서 Supabase Storage로 올린다.
- prefs.photoSave: 0이면 찍을 때 Download(갤러리)에 저장 안 함 (기본은 저장)

## items (배송 기록 = 정산 단위)
| 필드 | 설명 |
|---|---|
| id, d, t, c, a, p, q, w, on, m | plans와 같음 |
| fee | 설치용역비 |
| fl, lq, la | 층수, 양중 적용(엘베 없음=1), 양중비 — la·da는 보통 비워 두고 지금 단가로 계산. 기록장에서 예전 단가로 받은 건만 금액이 들어 있고, 층·수량을 고치면 지워짐 |
| sq, bq, mq, da | 쇼파·침대·매트리스 내림 수량, 내림비 |
| aq, aa | 조립 프로모션 수량, 금액 |

## stl (회사 정산서 — 정산 대조용)
- `{ 'YYYY-MM': { name, at, rows } }`. 이 휴대폰에만 저장(클라우드 동기화 안 함 — 다른 폰에선 파일을 다시 넣으면 됨). 파일을 넣으면 줄 날짜가 가장 많은 달에 저장, 그 달 `co`(회사 정산 금액)도 합계로 채움
- rows: `{ d, lid(loginid), k(구분), on(주문번호 숫자만), w(운송장 숫자만), p(상품명), code(단가코드), amt(비용) }`
- 줄 종류(구분·단가코드로): 설치비 / 양중 / 내림 / 조립 / 기타(차감·패널티 — 대조에서 뺌)
- 대조 단위는 주문(같은 주문번호 기록끼리 합침). 운송장 전체 → 주문번호 → 손으로 적은 운송장 끝 4자리(같은 날 하나만) 순으로 맞춤

## prefs (현장 설정)
- nav: 길찾기 앱 (kakao / tmap / naver), sms: 문자 기본 내용 ({이름} {날짜} {시간} {제품} {주소})

## rates · presets
- rates: lift(층당), sofa, bed, mat, asm
- presets: 자주 하는 제품 이름 + 설치용역비

## 정산 기준 (회사 기준, 수시 변경)
- 최근 정산서 > 이전 정산서 > 품목별 단가표
- 정산서 단가는 따로 저장하지 않고 `stl`에서 그때그때 계산 (`js/ratebook.js`): 제품명(띄어쓰기·괄호 무시)별 1개 설치비. 배송 완료 때 설치비 = 정산서 금액 × 수량, 없으면 presets

## 클라우드 (Supabase, `docs/supabase.sql`)
- `recs` 표 한 줄 = 예정 1건(kind=plan) / 기록 1건(item) / 사진 정보 1장(photo) / 설정 묶음(meta: rates·presets·co·prefs·stl). data에 앱 객체 그대로(jsonb), deleted=지움 표시, updated_at은 서버 시계
- 사진 파일: 비공개 버킷 `photos/<user id>/<사진 id>.jpg`
- RLS: 로그인한 본인 줄·파일만. 휴대폰에는 마지막으로 맞춘 모습(`fd-sync-<user id>`)을 두고 달라진 것만 올린다
- 사진(IndexedDB) 추가 칸: up=1 올림 끝, blob=null 이면 다른 폰 사진(볼 때 받음)

