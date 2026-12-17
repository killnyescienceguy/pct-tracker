/* One-time preparation from the trip planner's files: landmark names, stop list, plan snapshot, and a light trail for the page.
   Usage: node pipeline/prepare.js <trip-planner dir> */
const fs = require("fs"), path = require("path");
const P = path.resolve(process.argv[2]);
const here = __dirname;
const STOPS = new Function(fs.readFileSync(path.join(P, "src/stops.js"), "utf8") + "; return STOPS;")();
const Engine = require(path.join(P, "src/engine.js"));
const C = new Function(fs.readFileSync(path.join(P, "src/content.js"), "utf8") + "; return {SECTIONS, DEFAULT_SETTINGS};")();
const TOTAL = 2655.8;

// stops (name, mile, section)
const stops = STOPS.filter((s) => s.mile <= TOTAL + 0.01).map((s) => ({ name: s.name.replace(/\s*\(.*\)$/, ""), full: s.name, mile: s.mile, section: s.section }));
fs.writeFileSync(path.join(here, "data/stops.json"), JSON.stringify(stops));

// landmarks with a proper name
const places = JSON.parse(fs.readFileSync(path.join(P, "data/places.json"), "utf8"));
const generic = /^(Small|Seasonal|Unpaved|Paved|Trail|Campsite|Several|Large|Dirt|Jeep|Road|Gate|Pipe|Water|Spring|Creek|Stream|Powerline|Cross|Abandoned|Old|Signed|Unsigned|Trailside|PCT|Piped|Reliable|Usually|Often|Dry|Wire|Barbed|Cattle|Footbridge|Bridge|Wooden|Faucet|Highway|Hwy|Railroad|Side|Good|Two|Three|Head|Seep|Pond|Lake|Tent|Horse|Picnic|Outhouse|Parking|Wilderness|Another|Viewpoint|Rock|Metal|Concrete|Tank|Unmarked|Possible|Short|Sandy|Flat|Exposed)\b/;
const marks = [];
for (const x of places) {
  if (!"wc w c j r o".split(" ").includes(x[4])) continue;
  let n = String(x[7] || "").split(/[,.;(]/)[0].trim();
  if (n.length < 6 || n.length > 38 || generic.test(n)) continue;
  const caps = n.split(/\s+/).filter((w) => /^[A-Z][a-z]/.test(w)).length;
  if (caps < 2) continue;
  n = n.replace(/\s+(junction|trailhead|Trail junction|crossing)$/i, "").replace(/\s+#\d+$/, "");
  if (x[0] <= TOTAL) marks.push([Math.round(x[0] * 10) / 10, n]);
}
fs.writeFileSync(path.join(here, "data/landmarks.json"), JSON.stringify(marks));

// plan snapshot: planned trail mile at the end of each trip day
const sections = {}; C.SECTIONS.forEach((s) => (sections[s.id] = s));
const pace = { Desert: 21, Sierra: 21, NorCal: 24, Oregon: 24, Washington: 25 }; // Killian's saved paces, 2026-12-14
const start = C.DEFAULT_SETTINGS.start;
const plan = Engine.computePlan({ start, sections, assume: C.DEFAULT_SETTINGS.rates, stops: STOPS, pace });
const d0 = Engine.isoToDay(start);
const endRow = plan.byId["northern-terminus"];
const nDays = Math.ceil(endRow.arrive - d0) + 1;
const miles = [];
for (let i = 1; i <= nDays; i++) {
  const loc = Engine.locate(plan, d0 + i);
  let m = loc.state === "between" ? loc.mile : loc.row ? loc.row.mile : (loc.from ? loc.from.mile : 0);
  if (loc.state === "after" || d0 + i >= endRow.arrive) m = TOTAL;
  miles.push(Math.round(Math.min(TOTAL, m) * 10) / 10);
}
for (let i = 1; i < miles.length; i++) if (miles[i] < miles[i - 1]) miles[i] = miles[i - 1];
fs.writeFileSync(path.join(here, "data/plan.json"), JSON.stringify({ start, pace, note: "Snapshot of the trip planner on 2026-12-17", endOfDayMile: miles }));
console.log("stops", stops.length, "landmarks", marks.length, "plan days", miles.length, "KMS day", miles.findIndex((m) => m >= 703.4) + 1, "finish day", miles.findIndex((m) => m >= TOTAL) + 1);

// light trail for the page: about every 0.1 mile
const T = JSON.parse(fs.readFileSync(path.join(P, "data/trail.json"), "utf8"));
const dec = (a) => { const o = new Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; o[i] = s; } return o; };
const lat = dec(T.lat), lon = dec(T.lon), ele = dec(T.ele), mile = dec(T.mile);
const keep = []; let last = -1e9;
for (let i = 0; i < lat.length; i++) { if (mile[i] > TOTAL * 1000 + 50) break; if (mile[i] - last >= 100 || i === 0) { keep.push(i); last = mile[i]; } }
const enc = (a) => keep.map((k, j) => (j ? a[k] - a[keep[j - 1]] : a[k]));
fs.writeFileSync(path.join(here, "../docs/data/trail-lite.json"), JSON.stringify({ n: keep.length, note: "lat/lon are degrees x 1e5, ele feet, mile x 1000; first value then differences. Halfmile Project 2015 data.", lat: enc(lat), lon: enc(lon), ele: enc(ele), mile: enc(mile), total: TOTAL, stops }));
console.log("trail-lite points", keep.length);
