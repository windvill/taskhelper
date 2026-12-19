// 사진 EXIF(찍은 시각·GPS) 넣기 검사. 실행: node tests/exif.test.mjs [입력.jpg 출력.jpg]
import { readFileSync, writeFileSync } from 'node:fs';
import { withExif, hasExif, exifSegment, exifDate } from '../js/exif.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// 가장 작은 JPEG 모양 (SOI + JFIF APP0 + 가짜 SOS + EOI) — 바이트 구조만 검사
const jfif = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
const fake = new Uint8Array([0xff, 0xd8, ...jfif, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
const t = new Date(2026, 11, 19, 14, 32, 5).getTime();
const meta = { t, gps: { lat: 37.41234, lng: 127.25678, acc: 12 }, w: 64, h: 48 };
ok(!hasExif(fake), '처음엔 EXIF 없음');
const out = withExif(fake, meta);
ok(hasExif(out) && out[0] === 0xff && out[1] === 0xd8 && out[2] === 0xff && out[3] === 0xe1, 'SOI 바로 뒤에 EXIF');
ok(!String.fromCharCode(...out).includes('JFIF'), 'JFIF 머리 뺌');
ok(out.at(-1) === 0xd9 && out.at(-2) === 0xff, '그림 데이터 그대로');
ok(withExif(out, meta) === out, '두 번 넣지 않음');
ok(exifDate(t) === '2026:12:19 14:32:05', '날짜 형식');
const seg = exifSegment({ ...meta, gps: null });
ok(seg.length < exifSegment(meta).length && !String.fromCharCode(...seg).includes('N\0'), 'GPS 없으면 GPS 칸 없음');

const dm = withExif(fake, { ...meta, make: 'samsung', model: 'SM-TEST1' });
const txt = String.fromCharCode(...dm);
ok(txt.includes('samsung') && txt.includes('SM-TEST1') && !txt.includes('taskhelper'), '제조사·모델 넣고 프로그램 이름은 안 넣음');
// 예전 버전(taskhelper 들어간 EXIF) 사진은 새 EXIF로 바꿈
const oldSeg = [0xff, 0xe1, 0, 26, 0x45, 0x78, 0x69, 0x66, 0, 0, ...[...'MM*  taskhelper   '].map(c => c.charCodeAt(0)), 0, 0, 0, 0];
const oldJpg = new Uint8Array([0xff, 0xd8, ...oldSeg, 0xff, 0xda, 0, 2, 1, 0xff, 0xd9]);
const re = withExif(oldJpg, { ...meta, make: 'samsung', model: 'SM-TEST1' });
ok(re !== oldJpg && !String.fromCharCode(...re).includes('taskhelper') && String.fromCharCode(...re).includes('SM-TEST1') && re.at(-1) === 0xd9, '예전 EXIF 바꿔 넣기');

// 실제 JPEG로 만들어 두면 다른 프로그램(PIL)으로 읽어 확인
const [, , inp, outp] = process.argv;
if (inp && outp) writeFileSync(outp, withExif(new Uint8Array(readFileSync(inp)), { ...meta, make: 'samsung', model: 'SM-TEST1' }));
