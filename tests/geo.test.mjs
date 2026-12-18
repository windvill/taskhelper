// GPS 좌표 → 주소 글자 만들기 (OpenStreetMap 응답)
import { osmText } from '../api/geo.js';
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('✗', m); } else console.log('✓', m); };

ok(osmText({ address: { province: '경기도', city: '가짜시', borough: '가짜구', quarter: '테스트동', road: '물류로', house_number: '9' }, name: '가짜물류' }) === '경기도 가짜시 가짜구 테스트동 물류로 9 (가짜물류)', '주소 순서·건물 이름');
ok(osmText({ address: { city: '서울특별시', city_district: '가짜구', road: '테스트로' }, name: '테스트로' }) === '서울특별시 가짜구 테스트로', '도로 이름과 같은 name은 안 붙임');
ok(osmText({ display_name: '9, 물류로, 가짜구, 가짜시, 12345, 대한민국' }) === '가짜시 가짜구 물류로 9', 'address 없으면 display_name 뒤집기');
ok(osmText({ address: { city: '가짜시', road: '물류로' }, name: 'coffee shop' }) === '가짜시 물류로', '영어 가게 이름은 안 붙임');
ok(osmText({}) === '' && osmText(null) === '', '빈 응답');
if (fail) process.exit(1);
