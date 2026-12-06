// data.js → calendar.ics (아이폰 캘린더 구독용)
// 사용법: node tools/build-calendar.js [출력폴더]
// GitHub Actions가 data.js가 바뀔 때마다 자동으로 실행해요.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;

function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  return ctx.window;
}
const W = load('data.js');
let HOL = {};
try { HOL = load('holidays.js').HOLIDAYS || {}; } catch (_) {}

const SHIFTS = W.SHIFTS || {}, TIMES = W.TIMES || {}, TEAM = W.TEAM || {}, NAMES = W.NAMES || {};
const PERSON = W.PERSON || '';
const VALID = ['M', 'M1', 'H', 'OFF'];
const pad = n => String(n).padStart(2, '0');

// ---- 검사: 틀린 데이터면 빌드 실패 (잘못된 캘린더가 배포되지 않게) ----
const errors = [];
for (const k of Object.keys(SHIFTS)) {
  const m = /^(\d{4})-(\d{2})$/.exec(k);
  if (!m) { errors.push(`"${k}" 형식 오류`); continue; }
  const days = new Date(+m[1], +m[2], 0).getDate();
  const sh = SHIFTS[k].shifts || [];
  if (sh.length !== days) errors.push(`${k}: 근무 ${sh.length}개 (${days}개여야 함)`);
  sh.forEach((c, i) => { if (c && !VALID.includes(String(c).toUpperCase())) errors.push(`${k} ${i + 1}일: 알 수 없는 코드 "${c}"`); });
}
if (errors.length) { console.error('데이터 오류:\n - ' + errors.join('\n - ')); process.exit(1); }

// ---- iCalendar 도우미 ----
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {                        // 75바이트마다 줄 접기 (RFC 5545)
  const out = []; let cur = '', bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const ymd = (y, m, d) => `${y}${pad(m)}${pad(d)}`;
function nextDay(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d + 1)); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
const hhmm = s => { const [h, mi] = s.split(':'); return pad(+h) + pad(+mi) + '00'; };
const now = new Date();
const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

const L = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//timetable//shift calendar//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
  'X-WR-CALNAME:근무표', 'X-WR-TIMEZONE:Asia/Seoul',
  'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  'BEGIN:VTIMEZONE', 'TZID:Asia/Seoul', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:KST', 'END:STANDARD', 'END:VTIMEZONE'
];
let count = 0;
function event(uid, y, m, d, summary, desc, time) {
  L.push('BEGIN:VEVENT', `UID:${uid}@timetable`, `DTSTAMP:${stamp}`);
  if (time) {
    const [a, b] = time.split('-');
    let endDay = ymd(y, m, d);
    if (hhmm(b) <= hhmm(a)) endDay = nextDay(y, m, d);   // 밤샘 근무 대비
    L.push(`DTSTART;TZID=Asia/Seoul:${ymd(y, m, d)}T${hhmm(a)}`, `DTEND;TZID=Asia/Seoul:${endDay}T${hhmm(b)}`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${ymd(y, m, d)}`, `DTEND;VALUE=DATE:${nextDay(y, m, d)}`, 'TRANSP:TRANSPARENT');
  }
  L.push(fold('SUMMARY:' + esc(summary)));
  if (desc) L.push(fold('DESCRIPTION:' + esc(desc)));
  L.push('END:VEVENT');
  count++;
}

for (const k of Object.keys(SHIFTS).sort()) {
  const [y, m] = k.split('-').map(Number);
  const { shifts = [], oncall = [] } = SHIFTS[k];
  const team = TEAM[k] || {};
  const members = team.members || {};
  shifts.forEach((raw, i) => {
    const d = i + 1, code = String(raw || '').toUpperCase();
    if (!code) return;
    const lines = [];
    const holiday = HOL[`${y}-${pad(m)}-${pad(d)}`];
    if (holiday) lines.push(`공휴일: ${holiday}`);
    const mates = Object.keys(members).map(n => `${n} ${members[n][i] || '-'}`);
    if (mates.length) lines.push('같이 근무: ' + mates.join(' · '));
    const ocI = (team.oncall || [])[i];
    if (ocI) { const n = NAMES[ocI] || ocI; lines.push('콜당직: ' + (n === PERSON ? '나' : n)); }
    const t = code !== 'OFF' && /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(TIMES[code] || '') ? TIMES[code] : null;
    event(`${k}-${pad(d)}-shift`, y, m, d, code, lines.join('\n'), t);
  });
  oncall.map(Number).filter(Boolean).forEach(d => event(`${k}-${pad(d)}-oncall`, y, m, d, 'On Call', '콜당직', null));
}
L.push('END:VCALENDAR');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'calendar.ics'), L.join('\r\n') + '\r\n');
console.log(`calendar.ics 생성: 일정 ${count}개 → ${path.join(OUT_DIR, 'calendar.ics')}`);
