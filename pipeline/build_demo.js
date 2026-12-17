/* Packs the page and the demo data into one file that opens straight from disk. Usage: node pipeline/build_demo.js <out.html> */
const fs = require("fs"), path = require("path"), d = path.join(__dirname, "../docs");
const r = (f) => fs.readFileSync(path.join(d, f), "utf8"), safe = (s) => s.replace(/<\/script/gi, "<\\/script");
let h = r("index.html");
h = h.replace(/<!--css-->[\s\S]*?<!--\/css-->/, '<link rel="stylesheet" href="style.css">').replace(/<!--app-->[\s\S]*?<!--\/app-->/, '<script src="app.js"></script>').replace('<link rel="stylesheet" href="lib/leaflet.css">', () => "<style>" + r("lib/leaflet.css") + "</style>")
  .replace('<link rel="stylesheet" href="style.css">', () => "<style>" + r("style.css") + "</style>")
  .replace('<script src="lib/leaflet.js"></script>', () => "<script>" + safe(r("lib/leaflet.js")) + "</script><script>window.__TRACK=" + safe(r("data/track.json")) + ";window.__TRAIL=" + safe(r("data/trail-lite.json")) + ";</script>")
  .replace('<script src="app.js"></script>', () => "<script>" + safe(r("app.js")) + "</script>");
fs.writeFileSync(process.argv[2], h); console.log("wrote", process.argv[2], Math.round(h.length / 1024) + " KB");
