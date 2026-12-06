// ============================================================
//  근무표 위젯 (Scriptable)
//  위젯을 길게 눌러 "위젯 편집 → Parameter" 에 디자인 이름을 쓰면 바뀌어요.
//    작게  : 오늘(기본) · 미니달력
//    중간  : 주간(기본) · 타일 · 달력
//    크게  : 달력(기본)
//  잠금 화면 위젯도 지원해요.
// ============================================================
const SITE = "https://9gunmo-alt.github.io/timetable/";

// ---------- 데이터 ----------
async function getText(file) {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), "timetable-" + file);
  try {
    const req = new Request(SITE + file + "?t=" + Date.now());
    req.timeoutInterval = 8;
    const txt = await req.loadString();
    if (req.response && req.response.statusCode && req.response.statusCode !== 200) throw new Error("HTTP " + req.response.statusCode);
    if (!txt || !txt.includes("window.")) throw new Error("빈 응답");
    fm.writeString(path, txt);
    return { txt, cached: false };
  } catch (e) {
    if (fm.fileExists(path)) return { txt: fm.readString(path), cached: true };
    return { txt: null, cached: true };
  }
}
function run(txt) { const win = {}; if (txt) { try { new Function("window", txt)(win); } catch (e) { win.__error = true; } } return win; }
async function loadAll() {
  const [d, h] = await Promise.all([getText("data.js"), getText("holidays.js")]);
  const W = run(d.txt), H = run(h.txt);
  return { SHIFTS: W.SHIFTS || {}, TIMES: W.TIMES || {}, TEAM: W.TEAM || {}, NAMES: W.NAMES || {}, PERSON: W.PERSON || "",
           HOL: H.HOLIDAYS || {}, offline: d.cached, broken: !d.txt || !!W.__error };
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const pad = n => String(n).padStart(2, "0");
const mkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function info(D, date) {
  const k = mkey(date), i = date.getDate() - 1, S = D.SHIFTS[k], T = D.TEAM[k];
  const code = S && S.shifts ? String(S.shifts[i] || "").toUpperCase() : "";
  const oc = !!(S && (S.oncall || []).map(Number).includes(date.getDate()));
  const time = code && code !== "OFF" && /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(D.TIMES[code] || "") ? D.TIMES[code] : "";
  let ocName = "";
  if (T && T.oncall && T.oncall[i]) { const n = D.NAMES[T.oncall[i]] || T.oncall[i]; ocName = n === D.PERSON ? "나" : n; }
  const hol = D.HOL[`${k}-${pad(date.getDate())}`] || "";
  return { code, oc, time, ocName, hol, red: date.getDay() === 0 || !!hol };
}
const fmt = t => t ? t.split("-").map(x => { const [h, m] = x.split(":"); return pad(+h) + ":" + m; }).join(" – ") : "";
const startOf = t => t ? t.split("-")[0].replace(/^(\d):/, "0$1:") : "";

// ---------- 색 ----------
const DARK = (typeof Device !== "undefined" && Device.isUsingDarkAppearance) ? Device.isUsingDarkAppearance() : false;
const hex = h => new Color(h);
const P = DARK ? {
  bg: "#1c1c1e", ink: "#f4f4f5", sub: "#a1a1aa", mute: "#71717a", line: "#2c2c2e", sun: "#f87171", now: "#f4f4f5", nowInk: "#1c1c1e", sel: "#2c2c2e",
  M: ["#1d2b4a", "#8fb0f5"], M1: ["#14301f", "#7fd3a1"], H: ["#3a2a12", "#f0b866"], OFF: ["#2a2a2d", "#8e8e93"], OC: ["#3d1a18", "#ff8a80"], X: ["#23244a", "#a5b4fc"]
} : {
  bg: "#ffffff", ink: "#18181b", sub: "#71717a", mute: "#a1a1aa", line: "#f1f1f3", sun: "#dc2626", now: "#18181b", nowInk: "#ffffff", sel: "#f4f4f5",
  M: ["#eaf1fe", "#2457c5"], M1: ["#e7f5ec", "#1c7a43"], H: ["#fdf1e1", "#a5600a"], OFF: ["#f4f4f5", "#a1a1aa"], OC: ["#fde2e1", "#b42318"], X: ["#eef2ff", "#4338ca"]
};
const pal = code => P[code] || P.X;

// ---------- 그리기 도우미 ----------
function canvas(w, h) { const d = new DrawContext(); d.size = new Size(w, h); d.opaque = false; d.respectScreenScale = true; return d; }
function rr(d, x, y, w, h, r, color) { const p = new Path(); p.addRoundedRect(new Rect(x, y, w, h), r, r); d.addPath(p); d.setFillColor(hex(color)); d.fillPath(); }
function ring(d, x, y, w, h, r, color, lw) { const p = new Path(); p.addRoundedRect(new Rect(x, y, w, h), r, r); d.addPath(p); d.setStrokeColor(hex(color)); d.setLineWidth(lw); d.strokePath(); }
function dot(d, cx, cy, r, color) { d.setFillColor(hex(color)); d.fillEllipse(new Rect(cx - r, cy - r, r * 2, r * 2)); }
const FONTS = { r: s => Font.systemFont(s), m: s => Font.mediumSystemFont(s), s: s => Font.semiboldSystemFont(s), b: s => Font.boldSystemFont(s), h: s => Font.heavySystemFont(s) };
// 글자: (x,y)=상자 왼쪽 위, w·h=상자 크기 → 상자 안 세로 가운데
function tx(d, str, x, y, w, h, size, weight, color, align = "l") {
  d.setFont(FONTS[weight](size)); d.setTextColor(hex(color));
  if (align === "c") d.setTextAlignedCenter(); else if (align === "r") d.setTextAlignedRight(); else d.setTextAlignedLeft();
  const lh = size * 1.22;
  d.drawTextInRect(String(str), new Rect(x, y + (h - lh) / 2, w, lh + 2));
}
function pill(d, x, y, w, h, code, size, label) {
  const [bg, fg] = pal(code);
  rr(d, x, y, w, h, h / 2, bg);
  tx(d, label || code, x, y, w, h, size, "b", fg, "c");
}
function runs(arr) { const out = []; let i = 0; while (i < arr.length) { const v = arr[i]; if (!v) { i++; continue; } let j = i; while (j + 1 < arr.length && arr[j + 1] === v) j++; out.push([i, j, v]); i = j + 1; } return out; }

// 한 주(7칸): 날짜 원 + 이어지는 근무 바 + 콜 바 (앱과 같은 모양)
function weekRow(d, D, days, today, x, y, w, opt) {
  const cw = w / 7, gap = opt.gap ?? 3;
  days.forEach((dt, c) => {
    if (!dt) return;
    const cx = x + cw * c + cw / 2, it = info(D, dt), isNow = same(dt, today);
    if (isNow) dot(d, cx, y + opt.dateH / 2, opt.dateH / 2, P.now);
    tx(d, dt.getDate(), x + cw * c, y, cw, opt.dateH, opt.dateSize, isNow ? "b" : "m", isNow ? P.nowInk : (it.red ? P.sun : P.ink), "c");
  });
  const by = y + opt.dateH + opt.gapY;
  runs(days.map(dt => dt ? info(D, dt).code || null : null)).forEach(([a, b, c]) =>
    pill(d, x + cw * a + gap / 2, by, cw * (b - a + 1) - gap, opt.barH, c, opt.barSize));
  if (opt.ocH) runs(days.map(dt => dt && info(D, dt).oc ? "OC" : null)).forEach(([a, b]) =>
    pill(d, x + cw * a + gap / 2, by + opt.barH + opt.gapY, cw * (b - a + 1) - gap, opt.ocH, "OC", opt.ocSize, (b > a || cw > 42) ? "On Call" : "콜"));
}
function monthWeeks(date) {
  const y = date.getFullYear(), m = date.getMonth(), n = new Date(y, m + 1, 0).getDate(), s = -new Date(y, m, 1).getDay(), W = [];
  for (let w = 0; s + w * 7 < n; w++) W.push([...Array(7)].map((_, i) => { const dd = s + w * 7 + i + 1; return dd >= 1 && dd <= n ? new Date(y, m, dd) : null; }));
  return W;
}
function dowRow(d, x, y, w, size) { const cw = w / 7; DOW.forEach((s, i) => tx(d, s, x + cw * i, y, cw, size + 4, size, "s", i === 0 ? P.sun : P.mute, "c")); }

// ---------- 디자인 ----------
// [작게] 오늘 — 근무 색으로 물든 카드
function dSmallToday(D, now) {
  const S = 170, d = canvas(S, S), it = info(D, now), [bg, fg] = pal(it.code || "OFF");
  rr(d, 0, 0, S, S, 0, it.code && it.code !== "OFF" ? bg : P.bg);
  const m = 18;
  tx(d, `${now.getMonth() + 1}월 ${now.getDate()}일 ${DOW[now.getDay()]}요일`, m, 16, 130, 16, 12, "s", it.red ? P.sun : P.sub);
  if (it.oc) dot(d, S - m - 4, 24, 4, pal("OC")[1]);
  tx(d, it.code || "–", m - 2, 46, 140, 50, 44, "b", it.code ? fg : P.mute);
  tx(d, it.code === "OFF" ? (it.hol || "휴무") : (fmt(it.time) || (it.code ? "" : "근무표 없음")), m, 98, 140, 20, 15, "s", P.ink);
  if (it.ocName) tx(d, it.oc ? "오늘 콜당직" : `콜당직 ${it.ocName}`, m, S - 16 - 16, 140, 16, 11.5, "s", it.oc ? pal("OC")[1] : P.sub);
  return d.getImage();
}
// [작게] 미니 달력 — 날짜마다 근무 색 칸
function dSmallMonth(D, now) {
  const S = 170, d = canvas(S, S); rr(d, 0, 0, S, S, 0, P.bg);
  const x = 12, w = S - 24, it = info(D, now);
  tx(d, `${now.getMonth() + 1}월`, x + 3, 10, 60, 18, 14, "b", P.ink);
  if (it.code) pill(d, x + w - 30, 11, 30, 16, it.code, 9.5);
  dowRow(d, x, 32, w, 8);
  const W = monthWeeks(now), top = 47, rowH = (S - top - 9) / W.length, cw = w / 7;
  W.forEach((days, r) => days.forEach((dt, c) => {
    if (!dt) return;
    const t = info(D, dt), cx = x + cw * c + 1.5, cy = top + rowH * r + 1.5, cwi = cw - 3, chi = rowH - 3, isNow = same(dt, now);
    if (isNow) rr(d, cx, cy, cwi, chi, 6, P.now);
    else if (t.code && t.code !== "OFF") rr(d, cx, cy, cwi, chi, 6, pal(t.code)[0]);
    tx(d, dt.getDate(), cx, cy, cwi, chi, 9, isNow ? "b" : "m", isNow ? P.nowInk : (t.red ? P.sun : (t.code === "OFF" ? P.mute : P.ink)), "c");
    if (t.oc) dot(d, cx + cwi / 2, cy + chi - 2.2, 1.6, isNow ? P.nowInk : pal("OC")[1]);
  }));
  return d.getImage();
}
// [중간] 주간 — 왼쪽 오늘, 오른쪽 이번 주 바 (앱과 같은 모양)
function dMedWeek(D, now) {
  const Wd = 364, Hd = 170, d = canvas(Wd, Hd); rr(d, 0, 0, Wd, Hd, 0, P.bg);
  const it = info(D, now), [bg, fg] = pal(it.code || "OFF"), m = 18;
  tx(d, `${now.getMonth() + 1}월 ${now.getDate()}일 ${DOW[now.getDay()]}요일`, m, 16, 130, 16, 12, "s", it.red ? P.sun : P.sub);
  tx(d, it.code || "–", m - 2, 44, 120, 50, 44, "b", it.code ? fg : P.mute);
  tx(d, it.code === "OFF" ? (it.hol || "휴무") : (it.time ? fmt(it.time).replace(" – ", "–") : ""), m, 96, 120, 20, 14, "s", P.ink);
  if (it.ocName) tx(d, it.oc ? "오늘 콜당직" : `콜당직 ${it.ocName}`, m, Hd - 32, 120, 16, 11.5, "s", it.oc ? pal("OC")[1] : P.sub);
  d.setFillColor(hex(P.line)); d.fillRect(new Rect(136, 18, 1, Hd - 36));
  const x = 150, w = Wd - x - 14;
  dowRow(d, x, 30, w, 9.5);
  const ws = addDays(now, -now.getDay()), days = [...Array(7)].map((_, i) => addDays(ws, i));
  weekRow(d, D, days, now, x, 52, w, { dateH: 24, dateSize: 13, gapY: 8, barH: 26, barSize: 11, ocH: 16, ocSize: 9 });
  return d.getImage();
}
// [중간] 타일 — 앞으로 7일, 하루 한 칸
function dMedTiles(D, now) {
  const Wd = 364, Hd = 170, d = canvas(Wd, Hd); rr(d, 0, 0, Wd, Hd, 0, P.bg);
  const it = info(D, now), m = 16;
  tx(d, `${now.getMonth() + 1}월 ${now.getDate()}일 ${DOW[now.getDay()]}요일`, m + 2, 14, 200, 18, 12, "s", it.red ? P.sun : P.sub);
  if (it.ocName) tx(d, it.oc ? "오늘 콜당직" : `콜당직 ${it.ocName}`, 150, 14, Wd - 150 - m - 2, 18, 11.5, "s", it.oc ? pal("OC")[1] : P.sub, "r");
  const x = m, w = Wd - m * 2, gap = 5, cw = (w - gap * 6) / 7, y = 42, h = Hd - y - 16;
  for (let k = 0; k < 7; k++) {
    const dt = addDays(now, k), t = info(D, dt), cx = x + k * (cw + gap), work = t.code && t.code !== "OFF";
    rr(d, cx, y, cw, h, 13, work ? pal(t.code)[0] : P.sel);
    tx(d, k === 0 ? "오늘" : DOW[dt.getDay()], cx, y + 10, cw, 14, 10, "s", t.red ? P.sun : P.sub, "c");
    tx(d, dt.getDate(), cx, y + 26, cw, 18, 14, "s", t.red ? P.sun : P.ink, "c");
    tx(d, t.code || "–", cx, y + 54, cw, 22, t.code === "OFF" ? 11 : 16, "b", work ? pal(t.code)[1] : P.mute, "c");
    if (t.oc) dot(d, cx + cw / 2, y + h - 12, 3, pal("OC")[1]);
  }
  return d.getImage();
}
// [중간] 달력 — 이번 달 전체, 날짜 + 근무 색 줄
function dMedMonth(D, now) {
  const Wd = 364, Hd = 170, d = canvas(Wd, Hd); rr(d, 0, 0, Wd, Hd, 0, P.bg);
  const it = info(D, now), [bg, fg] = pal(it.code || "OFF"), m = 18;
  tx(d, `${now.getMonth() + 1}월`, m, 14, 90, 24, 20, "b", P.ink);
  tx(d, `${now.getDate()}일 ${DOW[now.getDay()]}요일`, m, 40, 100, 16, 11.5, "s", it.red ? P.sun : P.sub);
  tx(d, it.code || "–", m - 1, 66, 100, 40, 32, "b", it.code ? fg : P.mute);
  tx(d, it.code === "OFF" ? (it.hol || "휴무") : (it.time ? fmt(it.time).replace(" – ", "–") : ""), m, 106, 100, 18, 12.5, "s", P.ink);
  if (it.ocName) tx(d, it.oc ? "오늘 콜당직" : `콜당직 ${it.ocName}`, m, Hd - 32, 100, 16, 11, "s", it.oc ? pal("OC")[1] : P.sub);
  const x = 124, w = Wd - x - 12, W = monthWeeks(now);
  dowRow(d, x, 10, w, 8.5);
  const top = 28, rowH = (Hd - top - 8) / W.length, cw = w / 7;
  W.forEach((days, r) => {
    const y = top + rowH * r, dh = rowH - 7;
    days.forEach((dt, c) => {
      if (!dt) return;
      const t = info(D, dt), cx = x + cw * c, isNow = same(dt, now);
      if (isNow) dot(d, cx + cw / 2, y + dh / 2, dh / 2 + 1, P.now);
      tx(d, dt.getDate(), cx, y, cw, dh, 9.5, isNow ? "b" : "m", isNow ? P.nowInk : (t.red ? P.sun : P.ink), "c");
      if (t.oc) dot(d, cx + cw / 2 + 9, y + 2, 1.8, pal("OC")[1]);
    });
    runs(days.map(dt => dt ? info(D, dt).code || null : null)).forEach(([a, b, c]) => { if (c !== "OFF") rr(d, x + cw * a + 3, y + rowH - 5, cw * (b - a + 1) - 6, 3, 1.5, pal(c)[1]); });
  });
  return d.getImage();
}
// [크게] 달력 — 앱 화면 그대로
function dLargeMonth(D, now) {
  const Wd = 364, Hd = 382, d = canvas(Wd, Hd); rr(d, 0, 0, Wd, Hd, 0, P.bg);
  const x = 14, w = Wd - 28, it = info(D, now);
  tx(d, `${now.getMonth() + 1}월`, x + 2, 12, 120, 30, 24, "b", P.ink);
  if (it.code) {
    const label = it.code === "OFF" ? (it.hol || "휴무") : fmt(it.time).replace(" – ", "–");
    const pw = 34; pill(d, x + w - pw, 16, pw, 22, it.code, 11);
    tx(d, label, x, 16, w - pw - 8, 22, 12.5, "s", P.sub, "r");
  }
  dowRow(d, x, 48, w, 10);
  const W = monthWeeks(now), top = 66, rowH = (Hd - top - 10) / W.length;
  const dateH = Math.min(22, rowH * 0.34), barH = Math.min(22, rowH * 0.32), ocH = Math.min(14, rowH * 0.22);
  W.forEach((days, r) => {
    const y = top + rowH * r;
    if (r) { d.setFillColor(hex(P.line)); d.fillRect(new Rect(x, y - 1, w, 1)); }
    weekRow(d, D, days, now, x, y + 3, w, { dateH, dateSize: 12.5, gapY: 3, barH, barSize: 10.5, ocH, ocSize: 8.5 });
  });
  return d.getImage();
}

// ---------- 잠금 화면 (글자형) ----------
function lock(w, D, now, fam) {
  const it = info(D, now);
  const T = (s, size, weight = "s") => { const t = w.addText(s); t.font = FONTS[weight](size); t.textColor = Color.white(); t.minimumScaleFactor = .7; t.lineLimit = 1; return t; };
  if (fam === "accessoryCircular") { w.addSpacer(); T(it.code || "–", 17, "h").centerAlignText(); if (it.oc) T("콜", 10).centerAlignText(); w.addSpacer(); return; }
  if (fam === "accessoryInline") { T(`${it.code || "–"} ${fmt(it.time)}${it.oc ? " · 콜당직" : ""}`, 12); return; }
  T(`${it.code || "–"}  ${it.code === "OFF" ? "휴무" : fmt(it.time)}`, 15, "b");
  T(it.oc ? "On Call (콜당직)" : (it.ocName ? "콜당직 " + it.ocName : " "), 12, "m");
}

// ---------- 실행 ----------
const DESIGNS = { small: { "오늘": dSmallToday, "미니달력": dSmallMonth }, medium: { "주간": dMedWeek, "타일": dMedTiles, "달력": dMedMonth }, large: { "달력": dLargeMonth }, extraLarge: { "달력": dLargeMonth } };
async function main() {
  const now = new Date(), D = await loadAll();
  const fam = config.widgetFamily || "medium";
  const param = String((typeof args !== "undefined" && args.widgetParameter) || "").replace(/\s/g, "");
  const w = new ListWidget(); w.url = SITE;

  if (fam.startsWith("accessory")) { w.setPadding(0, 0, 0, 0); lock(w, D, now, fam); }
  else if (D.broken && !Object.keys(D.SHIFTS).length) {
    w.backgroundColor = hex(P.bg);
    const t1 = w.addText("근무표를 불러오지 못했어요"); t1.font = Font.semiboldSystemFont(13); t1.textColor = hex(P.ink);
    const t2 = w.addText("인터넷 연결을 확인해 주세요"); t2.font = Font.mediumSystemFont(11); t2.textColor = hex(P.sub);
  } else {
    const set = DESIGNS[fam] || DESIGNS.medium, fn = set[param] || Object.values(set)[0];
    w.backgroundColor = hex(P.bg); w.setPadding(0, 0, 0, 0);
    w.backgroundImage = fn(D, now);
  }
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 1);
  w.refreshAfterDate = new Date(Math.min(midnight.getTime(), now.getTime() + 2 * 3600 * 1000));

  if (config.runsInWidget) Script.setWidget(w);
  else if (fam === "small") await w.presentSmall(); else if (fam === "large") await w.presentLarge(); else await w.presentMedium();
  Script.complete();
}
await main();
