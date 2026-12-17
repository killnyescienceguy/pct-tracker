/* A made-up hike in Garmin's own feed format, so the demo runs through the same code as the real thing.
   Usage: node pipeline/simulate.js  -> writes docs/data/track.json (and pipeline/data/demo.kml) */
const fs = require("fs"), path = require("path");
const L = require("./lib.js");
const cfg = Object.assign(JSON.parse(fs.readFileSync(path.join(__dirname, "../config.json"), "utf8")), { demo: true });
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, "data/plan.json"), "utf8"));
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const T = L.trail();
const at = (mile) => { let lo = 0, hi = T.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (T.mile[m] < mile) lo = m + 1; else hi = m; } return { lat: T.lat[lo], lon: T.lon[lo], ele: T.ele[lo] }; };
// end-of-day miles; 0 = a rest day in town [lat, lon]
const days = [18.6, 30.2, 41.5, 55.9, 68.4, 77.3, ["Julian", 33.0787, -116.602], 93.8, 109.5, 126.1, 140.3, 151.8, 166.0, 179.4, ["Idyllwild", 33.7400, -116.7189], 194.2, 209.5, 226.0, 245.6, 266.1, ["Big Bear Lake", 34.2439, -116.9114], 285.3, 305.8, 327.4, 352.0];
const msgs = { 1: "First night on the PCT! Camped past Hauser Canyon. Legs feel great.", 6: "Made it to Scissors Crossing. Hitching to Julian for pie.", 14: "In Idyllwild. San Jacinto was incredible. Taking tomorrow off.", 20: "Big Bear! Shower, laundry, pizza.", 24: "Hot springs at Deep Creek today. All good, love you." };
const UTC = 7; // PDT
const pm = [];
let id = 600000000, cur = 0;
const put = (t, lat, lon, ele, kmh, text) => pm.push({ id: id++, t, lat: lat + (rnd() - 0.5) * 0.0003, lon: lon + (rnd() - 0.5) * 0.0003, ele, kmh, text });
days.forEach((d, i) => {
  const base = Date.parse(cfg.startDate + "T00:00:00Z") + i * 864e5 + UTC * 36e5; // local midnight
  if (Array.isArray(d)) { for (const h of [9.2, 12.5, 17.1]) put(base + h * 36e5, d[1], d[2], 1200, 0); return; }
  const last = i === days.length - 1;
  let t = base + (5.6 + rnd() * 0.5) * 36e5, m = cur; const speed = 2.5 + rnd() * 0.5, long = d - cur > 14;
  let rested = false; const gap = rnd() < 0.3 ? t + (2 + rnd() * 3) * 36e5 : 0;
  while (m < d - 0.01) {
    const h = (t - base) / 36e5;
    if (last && h > 11.4) break;
    if (long && !rested && h >= 11.6) { for (let k = 0; k < 15; k++) { const p = at(m); put(t, p.lat, p.lon, p.ele / 3.28084, 0); t += 10 * 6e4; } rested = true; continue; }
    const p = at(m);
    if (!(gap && t > gap && t < gap + 70 * 6e4) && rnd() > 0.05) put(t, p.lat, p.lon, p.ele / 3.28084, speed * 1.609);
    m = Math.min(d, m + (speed * (0.85 + rnd() * 0.3)) / 6); t += 10 * 6e4;
  }
  if (!last) { const p = at(d); put(t, p.lat, p.lon, p.ele / 3.28084, 0); put(t + 10 * 6e4, p.lat, p.lon, p.ele / 3.28084, 0, msgs[i + 1]); }
  else { const p = at(m); put(t, p.lat, p.lon, p.ele / 3.28084, speed * 1.609); }
  cur = last ? m : d;
});
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const D = (n, v) => `<Data name="${n}"><value>${v}</value></Data>`;
const kml = `<?xml version="1.0" encoding="utf-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>KML Export</name><Folder><name>Demo Hiker</name>` +
  pm.map((p) => `<Placemark><name></name><visibility>true</visibility><TimeStamp><when>${new Date(p.t).toISOString().replace(".000", "")}</when></TimeStamp><ExtendedData>${D("Id", p.id)}${D("Name", "Demo Hiker")}${D("Device Type", "inReach Mini 2")}${D("Latitude", p.lat.toFixed(6))}${D("Longitude", p.lon.toFixed(6))}${D("Elevation", p.ele.toFixed(2) + " m from MSL")}${D("Velocity", p.kmh.toFixed(1) + " km/h")}${D("Course", "0.00 ° True")}${D("Valid GPS Fix", "True")}${D("In Emergency", "False")}${D("Text", p.text ? esc(p.text) : "")}${D("Event", p.text ? "Msg to shared map received" : "Tracking message received.")}</ExtendedData><Point><coordinates>${p.lon.toFixed(6)},${p.lat.toFixed(6)},${p.ele.toFixed(2)}</coordinates></Point></Placemark>`).join("") +
  `<Placemark><name>Demo Hiker</name><LineString><coordinates>0,0,0</coordinates></LineString></Placemark></Folder></Document></kml>`;
fs.writeFileSync(path.join(__dirname, "data/demo.kml"), kml);
const pts = L.parseKml(kml);
const now = pm[pm.length - 1].t + 18 * 6e4;
const track = L.build(pts, cfg, plan, now);
fs.writeFileSync(path.join(__dirname, "../docs/data/track.json"), JSON.stringify(track));
console.log("points", pts.length, "days", track.days.length, "latest", JSON.stringify(track.latest), "\nstats", JSON.stringify(track.stats));
console.log(track.days.map((d) => `${d.n} ${d.date} ${d.kind} ${d.miles}mi +${d.up} ${d.moving}h ${d.first}-${d.last} | ${d.where}`).join("\n"));
