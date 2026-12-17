/* The page Mom opens. Reads data/track.json (written by the updater) and data/trail-lite.json (the PCT itself). */
(function () {
  "use strict";
  var app = document.getElementById("app"), TRACK, TRAIL, map, layers = {}, sel = null, showAll = false, PW = 800;
  var $ = function (h) { var t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var num = function (n, d) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); };
  var day = function (iso, opt) { return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", Object.assign({ timeZone: "UTC" }, opt || { weekday: "short", month: "short", day: "numeric" })); };
  var clock = function (hm) { if (!hm) return ""; var p = hm.split(":"), h = +p[0]; return ((h + 11) % 12 + 1) + ":" + p[1] + (h < 12 ? " am" : " pm"); };
  var hours = function (h) { var m = Math.round(h * 60); return Math.floor(m / 60) + " h " + (m % 60 < 10 ? "0" : "") + (m % 60) + " min"; };
  function ago(ms) { var m = Math.round(ms / 6e4); if (m < 2) return "just now"; if (m < 90) return m + " minutes ago"; var h = Math.round(m / 60); if (h < 36) return h + " hours ago"; return Math.round(h / 24) + " days ago"; }
  function dec(a, k) { var o = new Array(a.length), s = 0; for (var i = 0; i < a.length; i++) { s += a[i]; o[i] = s / k; } return o; }
  function idxAt(m) { var a = TRAIL.mile, lo = 0, hi = a.length - 1; while (lo < hi) { var mid = (lo + hi) >> 1; if (a[mid] < m) lo = mid + 1; else hi = mid; } return lo; }
  function slice(m0, m1) { var a = idxAt(m0), b = idxAt(m1), o = []; for (var i = a; i <= b; i++) o.push([TRAIL.lat[i], TRAIL.lon[i]]); return o; }
  function now() { return TRACK.demoNow ? Date.parse(TRACK.demoNow) : Date.now(); }

  function load() {
    var get = function (u, k) { return window[k] ? Promise.resolve(window[k]) : fetch(u + "?t=" + Math.floor(Date.now() / 6e4), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); };
    return Promise.all([get("data/track.json", "__TRACK"), TRAIL ? TRAIL : get("data/trail-lite.json", "__TRAIL")]).then(function (r) {
      TRACK = r[0];
      if (!TRAIL) { var t = r[1]; TRAIL = { lat: dec(t.lat, 1e5), lon: dec(t.lon, 1e5), ele: dec(t.ele, 1), mile: dec(t.mile, 1000), stops: t.stops, total: t.total }; }
    });
  }

  function statusLine() {
    var L = TRACK.latest, age = now() - Date.parse(L.t);
    var hr = +new Date(L.t).toLocaleString("en-US", { timeZone: TRACK.tz, hour: "numeric", hourCycle: "h23" });
    var txt, live = false;
    if (age < 45 * 6e4 && L.moving) { txt = "Walking right now"; live = true; }
    else if (age < 3 * 36e5 && hr >= 5 && hr < 18) { txt = "Stopped for a break"; live = true; }
    else if (age < 16 * 36e5) txt = L.offTrail ? "In town" : "Camped for the night";
    else txt = "Last heard from " + ago(age);
    return { txt: txt, live: live, age: age };
  }
  function whereText(w) {
    if (!w) return "";
    if (w.near) return w.near.charAt(0).toUpperCase() + w.near.slice(1);
    if (w.next && w.next.miles < (w.prev ? w.prev.miles : 1e9)) return num(w.next.miles, 1) + " miles before " + w.next.name;
    return w.prev ? num(w.prev.miles, 1) + " miles past " + w.prev.name : "";
  }

  function render() {
    var T = TRACK, L = T.latest, S = T.stats, name = esc(T.hiker || "The hiker");
    document.title = (T.hiker || "PCT") + " on the PCT";
    app.innerHTML = "";
    app.appendChild($("<div><h1>" + name + " on the Pacific Crest Trail</h1><p class='sub'>Mexico to Canada, " + num(T.total) + " miles. Started " + day(T.start, { month: "long", day: "numeric", year: "numeric" }) + ".</p></div>"));
    if (T.demo) app.appendChild($("<div class='demo'><b>Demo.</b> This is a made-up hike so you can see how the page will look. Nothing here is a real location.</div>"));
    if (!L) { app.appendChild($("<div class='card'><h2>Not started yet</h2><p class='note'>The map will come alive when the tracker sends its first point.</p></div>")); return; }

    var st = statusLine(), secs = [], stops = TRAIL.stops, order = [];
    stops.forEach(function (s) { if (order.indexOf(s.section) < 0) { order.push(s.section); secs.push({ name: s.section, from: s.mile }); } });
    secs.forEach(function (s, i) { s.to = i + 1 < secs.length ? secs[i + 1].from : T.total; });
    var secHtml = secs.map(function (s) { return "<span style='width:" + ((s.to - s.from) / T.total * 100) + "%'" + (L.mile >= s.from && L.mile < s.to ? " class='on'" : "") + ">" + esc(s.name) + "</span>"; }).join("");
    var quiet = st.age > 36 * 36e5 ? "<p class='note'>No new points for a while. That is normal in towns, deep canyons and thick forest, or when the tracker is switched off to save battery.</p>" : "";
    app.appendChild($("<div class='card'><div class='status'><span class='dot" + (st.live ? " live" : "") + "'></span><span>" + st.txt + "</span></div>" +
      "<div class='big'>Mile " + num(L.mile, 1) + " <small>of " + num(T.total) + " · " + num(S.pct, 1) + "% done</small></div>" +
      "<p class='where'>" + esc(whereText(L.where)) + " · " + num(L.ele) + " ft up</p>" +
      "<div class='bar' role='img' aria-label='" + num(S.pct, 1) + " percent of the trail done'><i style='width:" + S.pct + "%'></i></div><div class='secs'>" + secHtml + "</div>" +
      "<p class='note'>Last location " + ago(st.age) + (T.delayHours ? " (shown with a " + T.delayHours + " hour delay)" : "") + ". " + num(S.left) + " miles to Canada.</p>" + quiet + "</div>"));

    var today = T.days[T.days.length - 1], pd = S.planDelta;
    var planTxt = pd == null ? "" : Math.abs(pd) < 0.75 ? "Right on plan" : Math.abs(Math.round(pd)) + (Math.abs(Math.round(pd)) === 1 ? " day " : " days ") + (pd > 0 ? "ahead of plan" : "behind plan");
    var tiles = [
      ["Today so far", today && today.partial ? num(today.miles, 1) + " mi" : "0 mi", today && today.first ? "Set off at " + clock(today.first) : "Not moving yet"],
      ["Last 7 days", S.avg7 != null ? num(S.avg7, 1) + " mi a day" : "–", S.avgHikingDay != null ? num(S.avgHikingDay, 1) + " on hiking days" : ""],
      ["Day on trail", num(S.daysOnTrail), S.restDays + " rest day" + (S.restDays === 1 ? "" : "s") + " so far"],
      ["Expected finish", S.projFinish ? day(S.projFinish, { month: "short", day: "numeric" }) : "Too early to say", planTxt]
    ];
    app.appendChild($("<div class='tiles'>" + tiles.map(function (t) { return "<div class='tile'><div class='k'>" + t[0] + "</div><div class='v'>" + t[1] + "</div><div class='d'>" + esc(t[2]) + "</div></div>"; }).join("") + "</div>"));

    app.appendChild($("<div class='card'><h2>Map</h2><div id='map'></div><div class='btns'><button id='bNow'>Where " + name + " is now</button><button id='bAll'>Whole trail</button><button id='bTopo'>Terrain map</button></div></div>"));
    drawMap();

    app.appendChild($("<div class='card'><h2>Miles each day</h2><div class='chartwrap' id='chart'></div><p class='note'>Tap a day to see it on the map. The dashed line is the average for hiking days.</p></div>"));
    drawChart();
    app.appendChild($("<div class='card' id='dayCard'></div>"));
    app.appendChild($("<div class='card'><h2>Day by day</h2><ul class='days' id='days'></ul><div class='btns' id='moreBtn'></div></div>"));
    if (T.messages.length) app.appendChild($("<div class='card'><h2>Messages from the trail</h2>" + T.messages.slice().reverse().slice(0, 12).map(function (m) {
      return "<div class='msg'><p>" + esc(m.text) + "</p><span>" + new Date(m.t).toLocaleString("en-US", { timeZone: T.tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · mile " + num(m.mile) + "</span></div>"; }).join("") + "</div>"));
    app.appendChild($("<p class='foot'>The location comes from a Garmin satellite tracker that sends a point every few minutes while it is switched on. Gaps of several hours, or a whole day in town, are normal. This page is not an emergency tool: the tracker has its own SOS button that reaches rescue services directly. Times are Pacific time. Trail data: Halfmile Project. Total climbed so far: " + num(S.climbed) + " ft.</p>"));
    if (sel == null || !T.days[sel]) sel = T.days.length - 1;
    pick(sel, false);
  }

  /* ---- map ---- */
  function drawMap() {
    var T = TRACK, L = T.latest;
    map = L_.map("map", { scrollWheelZoom: false, zoomSnap: 0.5 });
    var osm = L_.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap contributors" });
    var topo = L_.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 16, attribution: "&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)" });
    osm.addTo(map);
    var css = getComputedStyle(document.documentElement), c = function (v) { return css.getPropertyValue(v).trim(); };
    var all = []; for (var i = 0; i < TRAIL.lat.length; i += 3) all.push([TRAIL.lat[i], TRAIL.lon[i]]);
    layers.trail = L_.polyline(all, { color: "#6d7670", weight: 3, opacity: 0.75, dashArray: "2 6" }).addTo(map);
    layers.done = L_.polyline(slice(0, L.mile), { color: c("--accent"), weight: 5, opacity: 0.95 }).addTo(map);
    layers.pick = L_.polyline([], { color: c("--pick"), weight: 6, opacity: 1 }).addTo(map);
    T.days.forEach(function (d, i) {
      if (!d.camp || d.partial) return;
      if (i && T.days[i - 1].camp && T.days[i - 1].camp[0] === d.camp[0] && T.days[i - 1].camp[1] === d.camp[1]) return;
      L_.circleMarker(d.camp, { radius: 5, color: "#fff", weight: 2, fillColor: c("--accent"), fillOpacity: 1 }).addTo(map)
        .bindTooltip("Night " + d.n + (d.where ? ": " + d.where : "")).on("click", function () { pick(i, true); });
    });
    layers.here = L_.marker([L.lat, L.lon], { icon: L_.divIcon({ className: "", html: "<div class='here'></div>", iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000 }).addTo(map).bindTooltip("Latest location");
    var near = function () { map.setView([L.lat, L.lon], 11); }, whole = function () { map.fitBounds(layers.trail.getBounds(), { padding: [10, 10] }); };
    near();
    document.getElementById("bNow").onclick = near;
    document.getElementById("bAll").onclick = whole;
    var bt = document.getElementById("bTopo");
    bt.onclick = function () { var on = map.hasLayer(topo); map.removeLayer(on ? topo : osm); (on ? osm : topo).addTo(map); bt.textContent = on ? "Terrain map" : "Street map"; };
  }

  /* ---- charts ---- */
  function tipFor(wrap) { var t = $("<div class='tip'></div>"); wrap.appendChild(t); return t; }
  function drawChart() {
    var T = TRACK, wrap = document.getElementById("chart"), days = T.days.filter(function (d) { return d.n >= 1; }), off = T.days.length - days.length;
    var W = Math.max(wrap.clientWidth || 600, days.length * 14 + 40), H = 170, padL = 30, padB = 22, padT = 10;
    var max = Math.max(10, Math.ceil(Math.max.apply(null, days.map(function (d) { return d.miles; })) / 5) * 5);
    var slot = (W - padL - 4) / days.length, bw = Math.min(24, Math.max(3, slot - 2)), y = function (v) { return padT + (H - padT - padB) * (1 - v / max); };
    var s = "<svg width='" + W + "' height='" + H + "' role='img' aria-label='Miles hiked each day'>";
    for (var g = 0; g <= max; g += max > 20 ? 10 : 5) s += "<line x1='" + padL + "' x2='" + W + "' y1='" + y(g) + "' y2='" + y(g) + "' stroke='var(--line)'/><text x='" + (padL - 6) + "' y='" + (y(g) + 4) + "' text-anchor='end'>" + g + "</text>";
    days.forEach(function (d, i) {
      var x = padL + slot * i + (slot - bw) / 2, h = Math.max(0, y(0) - y(d.miles)), r = Math.min(4, bw / 2, h);
      if (h > 0.5) s += "<path data-i='" + (i + off) + "' class='b' d='M" + x + "," + y(0) + "v" + -(h - r) + "q0," + -r + " " + r + "," + -r + "h" + (bw - 2 * r) + "q" + r + ",0 " + r + "," + r + "v" + (h - r) + "z' fill='var(--accent)'" + (d.partial ? " fill-opacity='.55'" : "") + "/>";
      else s += "<circle cx='" + (x + bw / 2) + "' cy='" + (y(0) - 4) + "' r='2' fill='var(--trail)'/>";
      if (d.n === 1 || d.n % (days.length > 45 ? 14 : 7) === 0) s += "<text x='" + (x + bw / 2) + "' y='" + (H - 6) + "' text-anchor='middle'>Day " + d.n + "</text>";
      s += "<rect data-i='" + (i + off) + "' x='" + (padL + slot * i) + "' y='0' width='" + slot + "' height='" + (H - padB) + "' fill='transparent' style='cursor:pointer'/>";
    });
    var avg = T.stats.avgHikingDay;
    if (avg) s += "<line x1='" + padL + "' x2='" + W + "' y1='" + y(avg) + "' y2='" + y(avg) + "' stroke='var(--ink2)' stroke-width='1.5' stroke-dasharray='6 4'/><text x='" + (padL + 4) + "' y='" + (y(avg) - 5) + "' style='paint-order:stroke;stroke:var(--card);stroke-width:4px;fill:var(--ink)'>average " + num(avg, 1) + "</text>";
    wrap.innerHTML = s + "</svg>"; var tip = tipFor(wrap);
    wrap.scrollLeft = W;
    wrap.onmousemove = wrap.onclick = function (e) {
      var i = e.target.getAttribute && e.target.getAttribute("data-i"); if (i == null) { tip.style.display = "none"; return; }
      var d = T.days[+i], r = wrap.getBoundingClientRect();
      tip.textContent = "Day " + d.n + ", " + day(d.date) + ": " + (d.kind === "hike" ? num(d.miles, 1) + " miles" : d.kind === "rest" ? "rest day" : "no updates") + (d.partial ? " so far" : "");
      tip.style.display = "block"; tip.style.left = Math.min(Math.max(e.clientX - r.left + wrap.scrollLeft, 90), W - 90) + "px"; tip.style.top = "14px";
      if (e.type === "click") pick(+i, true);
    };
    wrap.onmouseleave = function () { tip.style.display = "none"; };
  }
  function profile(d) {
    if (d.miles < 0.5) return "";
    var a = idxAt(d.from), b = idxAt(d.to), W = PW = Math.max(280, app.clientWidth - 62), H = 150, pl = 44, pb = 20, pt = 8, lo = 1e9, hi = -1e9, i;
    for (i = a; i <= b; i++) { lo = Math.min(lo, TRAIL.ele[i]); hi = Math.max(hi, TRAIL.ele[i]); }
    lo = Math.floor(lo / 500) * 500; hi = Math.ceil(hi / 500) * 500; if (hi - lo < 1000) hi = lo + 1000;
    var x = function (m) { return pl + (W - pl - 4) * (m - d.from) / Math.max(0.1, d.to - d.from); }, y = function (e) { return pt + (H - pt - pb) * (1 - (e - lo) / (hi - lo)); };
    var p = ""; for (i = a; i <= b; i++) p += (i === a ? "M" : "L") + x(TRAIL.mile[i]).toFixed(1) + "," + y(TRAIL.ele[i]).toFixed(1);
    var s = "<svg width='" + W + "' height='" + H + "' role='img' aria-label='Elevation along the day'>";
    [lo, (lo + hi) / 2, hi].forEach(function (e) { s += "<line x1='" + pl + "' x2='" + W + "' y1='" + y(e) + "' y2='" + y(e) + "' stroke='var(--line)'/><text x='" + (pl - 6) + "' y='" + (y(e) + 4) + "' text-anchor='end'>" + num(e) + "</text>"; });
    s += "<path d='" + p + "L" + x(TRAIL.mile[b]) + "," + y(lo) + "L" + x(TRAIL.mile[a]) + "," + y(lo) + "z' fill='var(--accent)' fill-opacity='.14'/><path d='" + p + "' fill='none' stroke='var(--accent)' stroke-width='2' stroke-linejoin='round'/>";
    s += "<text x='" + pl + "' y='" + (H - 4) + "'>mile " + num(d.from, 1) + "</text><text x='" + (W - 4) + "' y='" + (H - 4) + "' text-anchor='end'>mile " + num(d.to, 1) + "</text>";
    s += "<line id='ph' y1='" + pt + "' y2='" + (H - pb) + "' stroke='var(--ink2)' style='display:none'/></svg>";
    return "<p class='note' style='margin:0 0 4px'>Ups and downs along the day (feet above sea level)</p><div class='chartwrap' id='prof' data-a='" + a + "' data-b='" + b + "'>" + s + "</div>";
  }
  function wireProfile(d) {
    var wrap = document.getElementById("prof"); if (!wrap) return;
    var tip = tipFor(wrap), line = wrap.querySelector("#ph"), a = +wrap.dataset.a, b = +wrap.dataset.b;
    wrap.onpointermove = function (e) {
      var r = wrap.getBoundingClientRect(), fx = (e.clientX - r.left) / PW, f = (fx * PW - 44) / (PW - 48); if (f < 0 || f > 1) { tip.style.display = line.style.display = "none"; return; }
      var i = idxAt(d.from + f * (d.to - d.from)); i = Math.min(b, Math.max(a, i));
      tip.textContent = "Mile " + num(TRAIL.mile[i], 1) + ": " + num(TRAIL.ele[i]) + " ft"; tip.style.display = "block";
      tip.style.left = Math.min(Math.max(e.clientX - r.left, 70), r.width - 70) + "px"; tip.style.top = "10px";
      line.setAttribute("x1", fx * PW); line.setAttribute("x2", fx * PW); line.style.display = "";
    };
    wrap.onpointerleave = function () { tip.style.display = line.style.display = "none"; };
  }

  /* ---- a picked day ---- */
  function dayLine(d) {
    if (d.kind === "quiet") return "No updates from the tracker this day.";
    if (d.kind === "rest") return "Rest day" + (d.where ? " " + d.where : "") + ".";
    return num(d.up) + " ft of climbing · " + hours(d.moving) + " on the move" + (d.first ? " · " + clock(d.first) + " to " + clock(d.last) : "") + (d.where ? " · " + (d.partial ? "now " : "camped ") + d.where : "");
  }
  function pick(i, move) {
    var T = TRACK, d = T.days[i]; sel = i;
    var card = document.getElementById("dayCard");
    card.innerHTML = "<h2>Day " + d.n + " · " + day(d.date, { weekday: "long", month: "long", day: "numeric" }) + (d.partial ? " (today)" : "") + "</h2>" +
      (d.kind === "hike" ? "<div class='facts'><div><b>" + num(d.miles, 1) + " mi</b><span>hiked" + (d.partial ? " so far" : "") + "</span></div><div><b>" + num(d.up) + " ft</b><span>climbed</span></div><div><b>" + num(d.down) + " ft</b><span>descended</span></div><div><b>" + hours(d.moving) + "</b><span>on the move</span></div><div><b>" + (d.moving ? num(d.miles / d.moving, 1) : "–") + " mph</b><span>walking speed</span></div><div><b>" + num(d.high) + " ft</b><span>highest point</span></div></div>" + profile(d)
        : "<p class='note' style='margin-top:0'>" + esc(dayLine(d)) + "</p>");
    wireProfile(d);
    if (layers.pick) { layers.pick.setLatLngs(d.miles > 0.2 ? slice(d.from, d.to) : []); if (move) { if (d.miles > 0.2) map.fitBounds(layers.pick.getBounds(), { padding: [30, 30] }); else if (d.camp) map.setView(d.camp, 12); document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "nearest" }); } }
    var ul = document.getElementById("days"), list = T.days.map(function (x, k) { return k; }).reverse(); if (!showAll) list = list.slice(0, 10);
    ul.innerHTML = list.map(function (k) { var x = T.days[k];
      return "<li class='day" + (k === i ? " sel" : "") + "' data-i='" + k + "' tabindex='0' role='button'><span class='n'>Day " + x.n + (x.partial ? "<span class='pill'>today</span>" : x.kind === "rest" ? "<span class='pill'>rest</span>" : "") + "</span><span class='dt'>" + day(x.date) + "</span><span class='mi'>" + (x.kind === "hike" ? num(x.miles, 1) + " mi" : "–") + "</span><span class='more'>" + esc(dayLine(x)) + "</span></li>"; }).join("");
    ul.onclick = function (e) { var li = e.target.closest(".day"); if (li) pick(+li.dataset.i, true); };
    ul.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { var li = e.target.closest(".day"); if (li) { e.preventDefault(); pick(+li.dataset.i, true); } } };
    var mb = document.getElementById("moreBtn"); mb.innerHTML = T.days.length > 10 ? "<button>" + (showAll ? "Show fewer days" : "Show all " + T.days.length + " days") + "</button>" : "";
    if (mb.firstChild) mb.firstChild.onclick = function () { showAll = !showAll; pick(sel, false); };
  }

  var L_ = window.L;
  function start() { load().then(render).catch(function () { if (!TRACK) app.innerHTML = "<p class='loading'>The tracker page could not load its data. Please try again in a few minutes.</p>"; }); }
  start();
  if (!window.__TRACK) setInterval(function () { if (!document.hidden) load().then(function () { if (map) { map.remove(); map = null; } render(); }).catch(function () {}); }, 5 * 6e4);
})();
