/* Turns inReach tracking points into what the page shows. No dependencies. */
const fs = require("fs"), path = require("path");
const D = path.join(__dirname, "data");
const TOTAL = 2655.8;
const R = 3958.8, rad = Math.PI / 180;
function dist(aLat, aLon, bLat, bLon) { // miles
  const x = (bLon - aLon) * rad * Math.cos(((aLat + bLat) / 2) * rad), y = (bLat - aLat) * rad;
  return Math.sqrt(x * x + y * y) * R;
}

/* ---- Garmin MapShare KML ---- */
function unesc(s) { return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&"); }
function parseKml(xml) {
  const out = [];
  const marks = xml.match(/<Placemark[\s\S]*?<\/Placemark>/g) || [];
  for (const pm of marks) {
    if (!/<Point>/.test(pm)) continue;
    const f = {};
    const re = /<Data name="([^"]+)">\s*<value>([\s\S]*?)<\/value>/g; let m;
    while ((m = re.exec(pm))) f[m[1]] = unesc(m[2].replace(/^<!\[CDATA\[|\]\]>$/g, "")).trim();
    const when = (pm.match(/<when>([^<]+)<\/when>/) || [])[1];
    const t = when ? Date.parse(when) : NaN;
    const lat = parseFloat(f.Latitude), lon = parseFloat(f.Longitude);
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (f["Valid GPS Fix"] && /false/i.test(f["Valid GPS Fix"])) continue;
    if (lat === 0 && lon === 0) continue;
    const p = { id: f.Id || String(t), t, lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
    const em = parseFloat(f.Elevation); if (Number.isFinite(em)) p.ele = Math.round(em * 3.28084);
    const v = parseFloat(f.Velocity); if (Number.isFinite(v)) p.mph = +(v * 0.621371).toFixed(1);
    if (f.Text) p.text = f.Text;
    out.push(p);
  }
  return out;
}
function mergePoints(oldPts, newPts) {
  const by = new Map();
  for (const p of oldPts.concat(newPts)) by.set(p.id, p);
  return Array.from(by.values()).sort((a, b) => a.t - b.t);
}

/* ---- trail ---- */
let TR = null;
function trail() {
  if (TR) return TR;
  const T = JSON.parse(fs.readFileSync(path.join(D, "trail.json"), "utf8"));
  const dec = (a, k) => { const o = new Float64Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; o[i] = s / k; } return o; };
  const lat = dec(T.lat, 1e5), lon = dec(T.lon, 1e5), ele = dec(T.ele, 1), mile = dec(T.mile, 1000);
  let n = lat.length; while (n > 1 && mile[n - 1] > TOTAL + 0.05) n--;
  const grid = new Map(), G = 0.02;
  for (let i = 0; i < n; i++) { const k = Math.floor(lat[i] / G) + ":" + Math.floor(lon[i] / G); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i); }
  TR = { lat, lon, ele, mile, n, grid, G };
  return TR;
}
/* nearest trail point: { mile, off (miles from the trail), ele } */
function snap(lat, lon) {
  const t = trail(); let best = -1, bd = 1e9;
  const gy = Math.floor(lat / t.G), gx = Math.floor(lon / t.G);
  for (let r = 1; r <= 12 && best < 0; r += 3) {
    for (let y = gy - r; y <= gy + r; y++) for (let x = gx - r; x <= gx + r; x++) {
      const a = t.grid.get(y + ":" + x); if (!a) continue;
      for (const i of a) { const d = dist(lat, lon, t.lat[i], t.lon[i]); if (d < bd) { bd = d; best = i; } }
    }
  }
  if (best < 0) for (let i = 0; i < t.n; i += 5) { const d = dist(lat, lon, t.lat[i], t.lon[i]); if (d < bd) { bd = d; best = i; } }
  return { mile: t.mile[best], off: bd, ele: t.ele[best] };
}
function idxAt(mile) { const t = trail(); let lo = 0, hi = t.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (t.mile[m] < mile) lo = m + 1; else hi = m; } return lo; }
function climb(m0, m1) {
  const t = trail(); let up = 0, down = 0, hi = -1e9;
  const a = idxAt(Math.min(m0, m1)), b = idxAt(Math.max(m0, m1));
  for (let i = a; i <= b; i++) { if (t.ele[i] > hi) hi = t.ele[i]; if (i > a) { const d = t.ele[i] - t.ele[i - 1]; if (d > 0) up += d; else down -= d; } }
  return { up: Math.round(up / 10) * 10, down: Math.round(down / 10) * 10, high: Math.round(hi) };
}

/* ---- words for a place ---- */
const STOPS = JSON.parse(fs.readFileSync(path.join(D, "stops.json"), "utf8"));
const MARKS = JSON.parse(fs.readFileSync(path.join(D, "landmarks.json"), "utf8"));
function describe(mile, off) {
  if (off > 10) return { near: "about " + Math.round(off) + " miles away from the trail", section: null, prev: null, next: null, away: true };
  let ns = null; for (const s of STOPS) if (!ns || Math.abs(s.mile - mile) < Math.abs(ns.mile - mile)) ns = s;
  const prev = STOPS.filter((s) => s.mile <= mile + 0.05).pop() || STOPS[0];
  const next = STOPS.find((s) => s.mile > mile + 0.05) || null;
  let near;
  if (Math.abs(ns.mile - mile) <= (off > 0.5 ? 4 : 1)) near = (off > 0.5 ? "in or near " : "at ") + ns.name;
  else {
    let nm = null; for (const k of MARKS) if (!nm || Math.abs(k[0] - mile) < Math.abs(nm[0] - mile)) nm = k;
    near = nm && Math.abs(nm[0] - mile) <= 1.5 ? "near " + nm[1] : null;
  }
  return {
    near, section: (prev || ns).section,
    prev: prev ? { name: prev.name, miles: +(mile - prev.mile).toFixed(1) } : null,
    next: next ? { name: next.name, miles: +(next.mile - mile).toFixed(1) } : null
  };
}

/* ---- days ---- */
function localParts(t, tz) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const o = {}; for (const p of f.formatToParts(new Date(t))) o[p.type] = p.value;
  return { date: o.year + "-" + o.month + "-" + o.day, hm: o.hour + ":" + o.minute };
}
const dayNum = (iso) => Math.round(Date.parse(iso + "T00:00:00Z") / 864e5);
const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

function build(points, cfg, plan, now) {
  const tz = cfg.timeZone || "America/Los_Angeles";
  now = now || Date.now();
  const cutoff = now - (cfg.delayHours || 0) * 36e5;
  const startT = Date.parse(cfg.startDate + "T00:00:00Z") - 14 * 36e5; // ignore anything from before the trip
  const pts = points.filter((p) => p.t <= cutoff && p.t >= startT).sort((a, b) => a.t - b.t);
  const out = { v: 1, updated: new Date(now).toISOString(), hiker: cfg.hikerName, start: cfg.startDate, tz, total: TOTAL, demo: !!cfg.demo, delayHours: cfg.delayHours || 0, points: pts.length, latest: null, days: [], messages: [], stats: {}, recent: [] };
  if (cfg.mapshareName && cfg.allowMessages !== false) out.mapshare = cfg.mapshareName;
  if (cfg.demo) out.demoNow = new Date(now).toISOString();
  if (!pts.length) return out;

  let lastMile = 0;
  for (const p of pts) {
    const s = snap(p.lat, p.lon);
    p.off = s.off; p.on = s.off <= 0.35;
    if (p.on) lastMile = s.mile;
    p.mile = lastMile; p.date = localParts(p.t, tz).date;
  }
  const d0 = dayNum(cfg.startDate), today = localParts(cutoff, tz).date;
  const byDate = new Map();
  for (const p of pts) { let a = byDate.get(p.date); if (!a) byDate.set(p.date, (a = [])); a.push(p); }
  const firstDay = Math.min(d0, dayNum(pts[0].date)), lastDay = dayNum(today);
  let prevEnd = 0, prevCamp = null;
  for (let n = firstDay; n <= lastDay; n++) {
    const date = isoOf(n), a = byDate.get(date) || [];
    const day = { n: n - d0 + 1, date, from: +prevEnd.toFixed(1), to: +prevEnd.toFixed(1), miles: 0, up: 0, down: 0, high: null, moving: 0, first: null, last: null, kind: "quiet", camp: prevCamp, where: null, partial: date === today };
    if (a.length) {
      const end = a[a.length - 1];
      day.to = +Math.max(prevEnd, end.mile).toFixed(1);
      // a few yards of backtracking near camp is not progress lost; a real move backwards is kept
      if (end.mile < prevEnd - 1) day.to = +end.mile.toFixed(1);
      day.miles = +Math.max(0, day.to - day.from).toFixed(1);
      if (day.miles > 0.2) { const c = climb(day.from, day.to); day.up = c.up; day.down = c.down; day.high = c.high; }
      let mv = 0, first = null, last = null;
      for (let i = 1; i < a.length; i++) {
        const dt = (a[i].t - a[i - 1].t) / 36e5; if (dt <= 0 || dt > 3) continue;
        const sp = dist(a[i - 1].lat, a[i - 1].lon, a[i].lat, a[i].lon) / dt;
        if (sp >= 0.7) { mv += dt; if (first == null) first = a[i - 1].t; last = a[i].t; }
      }
      day.moving = +mv.toFixed(2);
      day.first = first ? localParts(first, tz).hm : null; day.last = last ? localParts(last, tz).hm : null;
      day.kind = day.miles >= 2 ? "hike" : "rest";
      day.camp = [end.lat, end.lon];
      const w = describe(end.mile, end.off); day.where = w.near || (w.prev ? w.prev.miles + " miles past " + w.prev.name : null);
      prevEnd = day.to; prevCamp = day.camp;
    }
    out.days.push(day);
  }
  // messages typed on the device
  for (const p of pts) if (p.text) out.messages.push({ t: new Date(p.t).toISOString(), text: p.text, mile: +p.mile.toFixed(1), at: [p.lat, p.lon] });

  const L = pts[pts.length - 1];
  const before = pts.filter((p) => p.t >= L.t - 40 * 6e4 && p.t < L.t);
  let moving = false, mph = null;
  if (before.length) { const b = before[0], dt = (L.t - b.t) / 36e5; if (dt > 0.05) { mph = dist(b.lat, b.lon, L.lat, L.lon) / dt; moving = mph >= 0.7; } }
  const w = describe(L.mile, L.off);
  out.latest = { t: new Date(L.t).toISOString(), lat: L.lat, lon: L.lon, ele: L.ele != null ? L.ele : Math.round(snap(L.lat, L.lon).ele), mile: +L.mile.toFixed(1), offTrail: !L.on, moving, mph: mph != null ? +mph.toFixed(1) : null, where: w };
  out.recent = pts.filter((p) => p.t >= L.t - 36 * 36e5).map((p) => [p.lat, p.lon]);

  // pace and outlook
  const done = out.days.filter((d) => !d.partial && d.n >= 1);
  const hikes = done.filter((d) => d.kind === "hike");
  const lastN = (k) => done.slice(-k);
  const sum = (a) => a.reduce((s, d) => s + d.miles, 0);
  const st = out.stats;
  st.daysOnTrail = out.days.filter((d) => d.n >= 1).length;
  st.restDays = done.filter((d) => d.kind !== "hike").length;
  st.avgHikingDay = hikes.length ? +(sum(hikes) / hikes.length).toFixed(1) : null;
  st.avg7 = done.length ? +(sum(lastN(7)) / Math.min(7, done.length)).toFixed(1) : null;
  st.longest = hikes.length ? hikes.reduce((b, d) => (d.miles > b.miles ? d : b)) : null;
  st.longest = st.longest ? { miles: st.longest.miles, date: st.longest.date } : null;
  st.climbed = done.concat(out.days.filter((d) => d.partial)).reduce((s, d) => s + d.up, 0);
  st.pct = +((L.mile / TOTAL) * 100).toFixed(1);
  st.left = +(TOTAL - L.mile).toFixed(1);
  const withHigh = out.days.filter((d) => d.high != null);
  st.highest = withHigh.length ? withHigh.reduce((b, d) => (d.high > b.high ? d : b)) : null;
  st.highest = st.highest ? { ft: st.highest.high, date: st.highest.date } : null;
  st.mostClimb = hikes.length ? hikes.reduce((b, d) => (d.up > b.up ? d : b)) : null;
  st.mostClimb = st.mostClimb ? { ft: st.mostClimb.up, date: st.mostClimb.date } : null;
  if (plan && plan.endOfDayMile) out.plan = { start: plan.start, miles: plan.endOfDayMile };
  if (plan && plan.endOfDayMile) {
    const pm = plan.endOfDayMile, pd0 = dayNum(plan.start);
    const k = pm.findIndex((m) => m >= L.mile - 0.05); // plan day whose end reaches this mile
    const todayN = dayNum(today) - pd0 + 1;
    if (k >= 0) {
      const prev = k ? pm[k - 1] : 0, frac = pm[k] > prev ? (L.mile - prev) / (pm[k] - prev) : 1;
      const lp = localParts(cutoff, tz).hm.split(":"), dayFrac = Math.min(1, Math.max(0, ((+lp[0] + lp[1] / 60) - 6) / 13));
      st.planDelta = +((k + frac) - (todayN - 1 + dayFrac)).toFixed(1); // days ahead (+) or behind (-)
    }
    st.planFinish = isoOf(pd0 + pm.findIndex((m) => m >= TOTAL - 0.05));
    st.planMileToday = pm[Math.min(pm.length - 1, Math.max(0, todayN - 1))];
  }
  // Outlook: the plan already allows for the slow start and the fast middle, so shift its finish by the days ahead or behind.
  if (st.planFinish && st.planDelta != null) { st.projFinish = isoOf(dayNum(st.planFinish) - Math.round(st.planDelta)); st.projBasis = "plan"; }
  else { const basis = lastN(14); if (basis.length >= 7 && sum(basis) > 0) { st.projFinish = isoOf(dayNum(today) + Math.ceil(st.left / (sum(basis) / basis.length))); st.projBasis = "pace"; } }
  return out;
}
module.exports = { parseKml, mergePoints, build, snap, describe, climb, trail, dist, TOTAL };
