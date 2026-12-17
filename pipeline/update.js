/* Fetches new points from Garmin MapShare, adds them to data/points.json, and rewrites docs/data/track.json.
   Run by the GitHub Action every 15 minutes. MAPSHARE_PASSWORD is optional (only if the MapShare page has a password). */
const fs = require("fs"), path = require("path");
const L = require("./lib.js");
const root = path.join(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, "data/plan.json"), "utf8"));
const store = path.join(root, "data/points.json"), outFile = path.join(root, "docs/data/track.json");
(async () => {
  if (cfg.demo) { console.log("Demo mode is on in config.json; leaving the demo data alone."); return; }
  if (!cfg.mapshareName) { console.error("Set mapshareName in config.json"); process.exit(1); }
  const old = fs.existsSync(store) ? JSON.parse(fs.readFileSync(store, "utf8")) : [];
  const lastT = old.length ? old[old.length - 1].t : Date.parse(cfg.startDate + "T00:00:00Z") - 864e5;
  const d1 = new Date(Math.max(lastT - 6 * 36e5, Date.now() - 60 * 864e5)).toISOString().slice(0, 16) + "z";
  const url = "https://share.garmin.com/Feed/Share/" + encodeURIComponent(cfg.mapshareName) + "?d1=" + d1;
  const headers = { "User-Agent": "pct-tracker" };
  if (process.env.MAPSHARE_PASSWORD) headers.Authorization = "Basic " + Buffer.from(":" + process.env.MAPSHARE_PASSWORD).toString("base64");
  const res = await fetch(url, { headers });
  if (!res.ok) { console.error("Garmin answered " + res.status + "; keeping the last good data."); process.exit(1); }
  const xml = await res.text();
  if (!/<kml/i.test(xml)) { console.error("Garmin did not return a feed; keeping the last good data."); process.exit(1); }
  const fresh = L.parseKml(xml);
  const all = L.mergePoints(old, fresh);
  console.log("points from Garmin:", fresh.length, "new:", all.length - old.length, "total:", all.length);
  fs.mkdirSync(path.dirname(store), { recursive: true });
  if (all.length !== old.length) fs.writeFileSync(store, JSON.stringify(all));
  const track = L.build(all.map((p) => Object.assign({}, p)), cfg, plan);
  // the page shows its own "last checked" time, so rewrite only when something changed or once an hour
  let prev = null; try { prev = JSON.parse(fs.readFileSync(outFile, "utf8")); } catch (e) {}
  const same = prev && prev.points === track.points && prev.days.length === track.days.length && Date.now() - Date.parse(prev.updated) < 55 * 6e4;
  if (!same) fs.writeFileSync(outFile, JSON.stringify(track));
})().catch((e) => { console.error(e.message); process.exit(1); });
