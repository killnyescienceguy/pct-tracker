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

  /* ---- sun, moon, weather ---- */
  function sunTimes(t, lat, lon) {
    var d = new Date(t), n = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5), r = Math.PI / 180;
    var decl = -23.44 * Math.cos(2 * Math.PI / 365 * (n + 10)), B = 2 * Math.PI * (n - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    var c = (Math.cos(90.833 * r) - Math.sin(lat * r) * Math.sin(decl * r)) / (Math.cos(lat * r) * Math.cos(decl * r)); if (c < -1 || c > 1) return null;
    var ha = Math.acos(c) / r, noon = 720 - 4 * lon - eot, day0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    // the local day can sit on either side of the UTC day; pick the sunrise nearest to local midday
    var rise = day0 + (noon - 4 * ha) * 6e4, set = day0 + (noon + 4 * ha) * 6e4;
    while (rise > t + 12 * 36e5) { rise -= 864e5; set -= 864e5; } while (set < t - 12 * 36e5) { rise += 864e5; set += 864e5; }
    return { rise: rise, set: set, hours: ha * 8 / 60 };
  }
  var tm = function (t) { return new Date(t).toLocaleTimeString("en-US", { timeZone: TRACK.tz, hour: "numeric", minute: "2-digit" }).toLowerCase(); };
  function moon(t) {
    var P = 29.530588853, age = (((t - 947182440000) / 864e5) % P + P) % P, f = age / P, lit = (1 - Math.cos(2 * Math.PI * f)) / 2;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor(f * 8 + 0.5) % 8], toFull = ((0.5 - f + 1) % 1) * P;
    var g = f <= 0.5 ? f : 1 - f, k = Math.cos(2 * Math.PI * g), R = 22, rx = Math.abs(k) * R;
    var path = "M26,4A" + R + "," + R + " 0 0 1 26,48A" + rx.toFixed(1) + "," + R + " 0 0 " + (k > 0 ? 0 : 1) + " 26,4z";
    var svg = "<svg width='52' height='52' viewBox='0 0 52 52' role='img' aria-label='" + name + "'><circle cx='26' cy='26' r='22' fill='#3a4047'/><path d='" + path + "' fill='#f3ecd2'" + (f > 0.5 ? " transform='translate(52,0) scale(-1,1)'" : "") + "/><circle cx='26' cy='26' r='22' fill='none' stroke='var(--line)'/></svg>";
    return { name: name, lit: Math.round(lit * 100), svg: svg, toFull: toFull };
  }
  var WX = { 0: ["☀️", "Clear"], 1: ["🌤️", "Mostly clear"], 2: ["⛅", "Partly cloudy"], 3: ["☁️", "Cloudy"], 45: ["🌫️", "Fog"], 48: ["🌫️", "Freezing fog"], 51: ["🌦️", "Light drizzle"], 53: ["🌦️", "Drizzle"], 55: ["🌧️", "Heavy drizzle"], 56: ["🌧️", "Freezing drizzle"], 57: ["🌧️", "Freezing drizzle"], 61: ["🌦️", "Light rain"], 63: ["🌧️", "Rain"], 65: ["🌧️", "Heavy rain"], 66: ["🌧️", "Freezing rain"], 67: ["🌧️", "Freezing rain"], 71: ["🌨️", "Light snow"], 73: ["🌨️", "Snow"], 75: ["❄️", "Heavy snow"], 77: ["🌨️", "Snow grains"], 80: ["🌦️", "Light showers"], 81: ["🌧️", "Showers"], 82: ["🌧️", "Heavy showers"], 85: ["🌨️", "Snow showers"], 86: ["❄️", "Heavy snow showers"], 95: ["⛈️", "Thunderstorm"], 96: ["⛈️", "Thunderstorm with hail"], 99: ["⛈️", "Thunderstorm with hail"] };
  var wxCache = null;
  function loadWeather() {
    var L = TRACK.latest, box = document.getElementById("wx"); if (!box || !L) return;
    var key = L.lat.toFixed(2) + "," + L.lon.toFixed(2);
    var show = function (w) {
      var b = document.getElementById("wx"); if (!b) return;
      var c = w.current, d = w.daily, x = WX[c.weather_code] || ["", "Weather"], h = "";
      h += "<div class='wxnow'><span class='wxi'>" + x[0] + "</span><div><b>" + Math.round(c.temperature_2m) + "°F</b> " + x[1] + "<br><span class='dim'>Feels like " + Math.round(c.apparent_temperature) + "° · wind " + Math.round(c.wind_speed_10m) + " mph" + (c.wind_gusts_10m > c.wind_speed_10m + 8 ? ", gusts " + Math.round(c.wind_gusts_10m) : "") + "</span></div></div><div class='wxdays'>";
      for (var i = 0; i < Math.min(4, d.time.length); i++) { var y = WX[d.weather_code[i]] || ["", ""];
        h += "<div><span class='dim'>" + (i === 0 ? "Today" : day(d.time[i], { weekday: "short" })) + "</span><span class='wxi2'>" + y[0] + "</span><b>" + Math.round(d.temperature_2m_max[i]) + "°</b> <span class='dim'>" + Math.round(d.temperature_2m_min[i]) + "°</span>" + (d.precipitation_probability_max[i] >= 20 ? "<span class='dim'>" + d.precipitation_probability_max[i] + "% rain</span>" : "<span class='dim'>dry</span>") + "</div>"; }
      b.innerHTML = h + "</div><p class='note'>" + (TRACK.demo ? "Real forecast for the demo location, as of right now. " : "") + "Forecast for the latest location at " + num(L.ele) + " ft, from Open-Meteo. Mountain weather can differ.</p>";
    };
    if (wxCache && wxCache.key === key && Date.now() - wxCache.at < 30 * 6e4) return show(wxCache.w);
    fetch("https://api.open-meteo.com/v1/forecast?latitude=" + L.lat.toFixed(3) + "&longitude=" + L.lon.toFixed(3) + "&elevation=" + Math.round(L.ele / 3.281) + "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=" + encodeURIComponent(TRACK.tz) + "&forecast_days=4")
      .then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (w) { wxCache = { key: key, at: Date.now(), w: w }; show(w); })
      .catch(function () { var b = document.getElementById("wx"); if (b) b.innerHTML = "<p class='note' style='margin:0'>The weather forecast could not be loaded right now.</p>"; });
  }

  /* ---- looking ahead ---- */
  var MILESTONES = [[100, "The first 100 miles"], [179.4, "Idyllwild and Mount San Jacinto"], [266.1, "Big Bear Lake"], [341.9, "Cajon Pass"], [454.5, "Agua Dulce and Vasquez Rocks"], [566.4, "Tehachapi"], [703.4, "Kennedy Meadows: the desert is done"], [767.5, "Mount Whitney side trip"], [779.5, "Forester Pass, the highest point on the trail"], [943.7, "Tuolumne Meadows in Yosemite"], [1093.4, "Lake Tahoe"], [1327.9, "The halfway point"], [1502, "Mount Shasta country"], [1691.7, "The Oregon border"], [1823.3, "Crater Lake"], [2100, "Timberline Lodge on Mount Hood"], [2149.8, "Bridge of the Gods into Washington"], [2298.1, "White Pass and the Goat Rocks"], [2572, "Stehekin, the last stop"], [2655.8, "The Canadian border"]];
  function reachedOn(mile) { var d = TRACK.days.find(function (x) { return x.to >= mile - 0.05 && x.n >= 1; }); return d ? d.date : null; }
  function eta(mile) { // date string, from the plan shifted by days ahead or behind, else from recent pace
    var T = TRACK, S = T.stats, today = T.days[T.days.length - 1].date, dn = function (iso) { return Math.round(Date.parse(iso + "T00:00:00Z") / 864e5); }, iso = function (n) { return new Date(n * 864e5).toISOString().slice(0, 10); };
    if (T.plan && S.planDelta != null) { var k = T.plan.miles.findIndex(function (m) { return m >= mile - 0.05; }); if (k >= 0) return iso(Math.max(dn(today), dn(T.plan.start) + k - Math.round(S.planDelta))); }
    var pace = S.avg7 || S.avgHikingDay; return pace ? iso(dn(today) + Math.ceil((mile - T.latest.mile) / pace)) : null;
  }
  function etaWords(mile) { var e = eta(mile), T = TRACK, today = T.days[T.days.length - 1].date; if (!e) return ""; var n = Math.round((Date.parse(e) - Date.parse(today)) / 864e5); return n <= 0 ? "today" : n === 1 ? "tomorrow" : n < 7 ? "around " + day(e, { weekday: "long" }) : "around " + day(e, { month: "short", day: "numeric" }); }

  /* ---- tabs ---- */
  var TABS = [["now", "Now"], ["days", "Days"], ["journey", "Journey"], ["notes", "Messages"]], tab = "now";
  function showTab(t) {
    tab = TABS.some(function (x) { return x[0] === t; }) ? t : "now";
    TABS.forEach(function (x) { var p = document.getElementById("p-" + x[0]), b = document.getElementById("t-" + x[0]); if (p) p.hidden = x[0] !== tab; if (b) { b.classList.toggle("on", x[0] === tab); b.setAttribute("aria-selected", x[0] === tab); } });
    if (tab === "now" && map) map.invalidateSize();
    if (tab === "days") { var c = document.getElementById("chart"); if (c && !c.firstChild) drawChart(); else if (c) c.scrollLeft = 1e5; pick(sel, false); }
    if (tab === "journey") drawPlan();
    try { history.replaceState(null, "", "#" + tab); } catch (e) {}
  }

  function render() {
    var T = TRACK, L = T.latest, S = T.stats, name = esc(T.hiker || "The hiker");
    document.title = (T.hiker || "PCT") + " on the PCT";
    app.innerHTML = "";
    app.appendChild($("<div><h1>" + name + " on the Pacific Crest Trail</h1><p class='sub'>Mexico to Canada, " + num(T.total) + " miles. Started " + day(T.start, { month: "long", day: "numeric", year: "numeric" }) + ".</p></div>"));
    if (T.demo) app.appendChild($("<div class='demo'><b>Demo.</b> This is a made-up hike so you can see how the page will look. Nothing here is a real location.</div>"));
    if (!L) { app.appendChild($("<div class='card'><h2>Not started yet</h2><p class='note'>The map will come alive when the tracker sends its first point.</p></div>")); return; }
    app.appendChild($("<div class='tabs' role='tablist'>" + TABS.map(function (x) { return "<button role='tab' id='t-" + x[0] + "' data-t='" + x[0] + "'>" + x[1] + "</button>"; }).join("") + "</div>"));
    var P = {}; TABS.forEach(function (x) { P[x[0]] = $("<section id='p-" + x[0] + "' role='tabpanel' hidden></section>"); app.appendChild(P[x[0]]); });
    app.querySelector(".tabs").onclick = function (e) { var b = e.target.closest("button"); if (b) showTab(b.dataset.t); };

    /* Now */
    var st = statusLine(), secs = [], order = [];
    TRAIL.stops.forEach(function (s) { if (order.indexOf(s.section) < 0) { order.push(s.section); secs.push({ name: s.section, from: s.mile }); } });
    secs.forEach(function (s, i) { s.to = i + 1 < secs.length ? secs[i + 1].from : T.total; });
    var secHtml = secs.map(function (s) { return "<span style='width:" + ((s.to - s.from) / T.total * 100) + "%'" + (L.mile >= s.from && L.mile < s.to ? " class='on'" : "") + ">" + esc(s.name) + "</span>"; }).join("");
    var quiet = st.age > 36 * 36e5 ? "<p class='note'>No new points for a while. That is normal in towns, deep canyons and thick forest, or when the tracker is switched off to save battery.</p>" : "";
    var away = L.where && L.where.away;
    P.now.appendChild($("<div class='card'><div class='status'><span class='dot" + (st.live ? " live" : "") + "'></span><span>" + st.txt + "</span></div>" +
      "<div class='big'>" + (away ? "Off trail" : "Mile " + num(L.mile, 1)) + " <small>" + (away ? "" : "of " + num(T.total) + " · " + num(S.pct, 1) + "% done") + "</small></div>" +
      "<p class='where'>" + esc(whereText(L.where)) + " · " + num(L.ele) + " ft up</p>" +
      "<div class='bar' role='img' aria-label='" + num(S.pct, 1) + " percent of the trail done'><i style='width:" + S.pct + "%'></i></div><div class='secs'>" + secHtml + "</div>" +
      "<p class='note'>Last location " + ago(st.age) + (T.delayHours ? " (shown with a " + T.delayHours + " hour delay)" : "") + ". " + num(S.left) + " miles to Canada.</p>" + quiet + "</div>"));
    P.now.appendChild($("<div class='card'><div id='map'></div><div class='btns'><button id='bNow'>Where " + name + " is now</button><button id='bAll'>Whole trail</button><button id='bTopo'>Terrain map</button></div></div>"));

    var today = T.days[T.days.length - 1], w = L.where || {}, nx = w.next;
    var tiles = [["Today so far", today && today.partial ? num(today.miles, 1) + " mi" : "0 mi", today && today.first ? "Set off at " + clock(today.first) + (today.up ? " · " + num(today.up) + " ft climbed" : "") : "Not moving yet"]];
    if (nx) tiles.push(["Next stop", esc(nx.name), num(nx.miles, 1) + " miles to go, " + etaWords(L.mile + nx.miles)]);
    tiles.push(["Last 7 days", S.avg7 != null ? num(S.avg7, 1) + " mi a day" : "–", "Day " + num(S.daysOnTrail) + " on the trail"]);
    P.now.appendChild($("<div class='tiles t3'>" + tiles.map(function (t) { return "<div class='tile'><div class='k'>" + t[0] + "</div><div class='v'>" + t[1] + "</div><div class='d'>" + esc(t[2]) + "</div></div>"; }).join("") + "</div>"));

    P.now.appendChild($("<div class='card'><h2>Weather where " + name + " is</h2><div id='wx'><p class='note' style='margin:0'>Loading the forecast…</p></div></div>"));
    var su = sunTimes(now(), L.lat, L.lon), mo = moon(now());
    P.now.appendChild($("<div class='card sky'><h2>Sky tonight</h2><div class='skyrow'><div class='moon'>" + mo.svg + "<div><b>" + mo.name + "</b><br><span class='dim'>" + mo.lit + "% lit" + (mo.toFull > 1 && mo.toFull < 28.5 ? " · full moon in " + Math.round(mo.toFull) + " days" : "") + "</span></div></div>" +
      (su ? "<div><b>🌅 " + tm(su.rise) + "</b><br><span class='dim'>sunrise</span></div><div><b>🌇 " + tm(su.set) + "</b><br><span class='dim'>sunset</span></div><div><b>" + hours(su.hours) + "</b><br><span class='dim'>of daylight</span></div>" : "") + "</div></div>"));
    var lm = T.messages[T.messages.length - 1];
    if (lm) P.now.appendChild($("<div class='card'><h2>Latest message</h2><div class='msg'><p>“" + esc(lm.text) + "”</p><span>" + new Date(lm.t).toLocaleString("en-US", { timeZone: T.tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · mile " + num(lm.mile) + "</span></div></div>"));

    /* Days */
    P.days.appendChild($("<div class='card'><h2>Miles each day</h2><div class='chartwrap' id='chart'></div><p class='note'>Tap a day for its details. The dashed line is the average for hiking days.</p></div>"));
    P.days.appendChild($("<div class='card' id='dayCard'></div>"));
    P.days.appendChild($("<div class='card'><h2>Day by day</h2><ul class='days' id='days'></ul><div class='btns' id='moreBtn'></div></div>"));

    /* Journey */
    var pd = S.planDelta, planTxt = pd == null ? "" : Math.abs(pd) < 0.75 ? "Right on plan" : Math.abs(Math.round(pd)) + (Math.abs(Math.round(pd)) === 1 ? " day " : " days ") + (pd > 0 ? "ahead of plan" : "behind plan");
    var jt = [["Miles hiked", num(L.mile, 1), num(S.left) + " to go"], ["Expected finish", S.projFinish ? day(S.projFinish, { month: "short", day: "numeric" }) : "Too early to say", planTxt],
      ["Days on trail", num(S.daysOnTrail), S.restDays + " rest day" + (S.restDays === 1 ? "" : "s")], ["Average hiking day", S.avgHikingDay != null ? num(S.avgHikingDay, 1) + " mi" : "–", S.longest ? "Longest: " + num(S.longest.miles, 1) + " mi on " + day(S.longest.date, { month: "short", day: "numeric" }) : ""],
      ["Total climbed", num(S.climbed) + " ft", "Like climbing Mount Everest from sea level " + num(S.climbed / 29032, 1) + " times"], ["Highest point so far", S.highest ? num(S.highest.ft) + " ft" : "–", S.highest ? "on " + day(S.highest.date, { month: "short", day: "numeric" }) : ""],
      ["Biggest climbing day", S.mostClimb ? num(S.mostClimb.ft) + " ft" : "–", S.mostClimb ? "on " + day(S.mostClimb.date, { month: "short", day: "numeric" }) : ""], ["Steps, roughly", num(Math.round(L.mile * 2100 / 1000) * 1000), "at about 2,100 steps a mile"]];
    P.journey.appendChild($("<div class='tiles'>" + jt.map(function (t) { return "<div class='tile'><div class='k'>" + t[0] + "</div><div class='v'>" + t[1] + "</div><div class='d'>" + esc(t[2]) + "</div></div>"; }).join("") + "</div>"));
    if (T.plan) P.journey.appendChild($("<div class='card'><h2>The hike against the plan</h2><div class='chartwrap' id='planChart'></div><p class='note'>The dashed line is the plan made before the hike. The solid line is what has actually been walked.</p></div>"));
    P.journey.appendChild($("<div class='card'><h2>The five parts of the trail</h2>" + secs.map(function (s) { var f = Math.max(0, Math.min(1, (L.mile - s.from) / (s.to - s.from)));
      return "<div class='sec'><div class='secn'><b>" + esc(s.name) + "</b><span class='dim'>" + (f >= 1 ? "Done ✓" : f > 0 ? num(L.mile - s.from) + " of " + num(s.to - s.from) + " miles" : num(s.to - s.from) + " miles, starts " + etaWords(s.from)) + "</span></div><div class='bar thin'><i style='width:" + (f * 100) + "%;" + (f ? "" : "min-width:0") + "'></i></div></div>"; }).join("") + "</div>"));
    var done = MILESTONES.filter(function (m) { return L.mile >= m[0]; }).reverse(), ahead = MILESTONES.filter(function (m) { return L.mile < m[0]; });
    P.journey.appendChild($("<div class='card'><h2>Milestones</h2><ul class='miles'>" + ahead.slice(0, 4).map(function (m) { return "<li><span class='mk'>○</span><div><b>" + m[1] + "</b><br><span class='dim'>Mile " + num(m[0]) + " · " + num(m[0] - L.mile) + " miles away · expected " + etaWords(m[0]) + "</span></div></li>"; }).join("") +
      done.map(function (m) { var r = reachedOn(m[0]); return "<li class='got'><span class='mk'>✓</span><div><b>" + m[1] + "</b><br><span class='dim'>Mile " + num(m[0]) + (r ? " · reached " + day(r, { month: "short", day: "numeric" }) : "") + "</span></div></li>"; }).join("") + "</ul>" + (ahead.length > 4 ? "<p class='note'>" + (ahead.length - 4) + " more milestones after these, ending at the Canadian border.</p>" : "") + "</div>"));

    /* Messages */
    P.notes.appendChild($("<div class='card'><h2>Messages from the trail</h2>" + (T.messages.length ? T.messages.slice().reverse().map(function (m) {
      return "<div class='msg'><p>" + esc(m.text) + "</p><span>" + new Date(m.t).toLocaleString("en-US", { timeZone: T.tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · mile " + num(m.mile) + "</span></div>"; }).join("") : "<p class='note' style='margin:0'>No messages yet. Notes sent from the tracker will appear here.</p>") + "</div>"));
    if (T.mapshare) {
      var mu = "https://share.garmin.com/" + encodeURIComponent(T.mapshare);
      P.notes.insertBefore($("<div class='card'><h2>Send " + name + " a message</h2><p class='note' style='margin-top:0'>Messages travel by satellite to the tracker. The button opens Garmin's map page. Tap the message button beside " + name + "'s name there (it says <b>Send a message to this user</b>), add your name so " + name + " knows who it is from, and keep it short (about 160 characters).</p><div class='btns'><a class='cta' href='" + mu + "' target='_blank' rel='noopener'>✉️ Write a message</a></div><p class='note'>It arrives the next time the tracker is on and can see the sky, so a reply may take hours or even a few days. Satellite messages are limited each month, so one good message beats five short ones.</p></div>"), P.notes.firstChild);
      P.now.appendChild($("<div class='btns' style='margin:0 0 14px'><button id='toMsg'>✉️ Send " + name + " a message</button></div>"));
      document.getElementById("toMsg").onclick = function () { showTab("notes"); window.scrollTo(0, 0); };
    }
    P.notes.appendChild($("<div class='card'><h2>How this page works</h2><p class='note' style='margin-top:0'>The location comes from a small Garmin satellite tracker. While it is switched on it sends a point every few minutes, and this page checks for new points about every 15 to 30 minutes.</p><p class='note'><b>If the dot has not moved:</b> the tracker is usually off at night and in town, and it can lose the sky in deep canyons and thick forest. Gaps of several hours, or a full day in town, are normal.</p><p class='note'><b>This page is not for emergencies.</b> The tracker has its own SOS button that reaches rescue services directly, anywhere on the trail.</p><p class='note'>Times are Pacific time. Miles, climbing and place names come from Halfmile Project trail data, so they can be a mile or two off.</p></div>"));

    drawMap();
    if (sel == null || !T.days[sel]) sel = T.days.length - 1;
    showTab((location.hash || "").slice(1) || tab);
    loadWeather();
  }

  function drawPlan() {
    var wrap = document.getElementById("planChart"), T = TRACK; if (!wrap || !T.plan) return;
    var pm = T.plan.miles, W = Math.max(300, wrap.clientWidth || 600), H = 220, pl = 44, pr = 8, pb = 22, pt = 12, n = pm.length;
    var off = Math.round((Date.parse(T.start) - Date.parse(T.plan.start)) / 864e5);
    var act = T.days.filter(function (d) { return d.n >= 1; }).map(function (d) { return [d.n + off, d.to]; });
    var N = Math.max(n, act.length ? act[act.length - 1][0] : 0), x = function (d) { return pl + (W - pl - pr) * d / N; }, y = function (m) { return pt + (H - pt - pb) * (1 - m / T.total); };
    var s = "<svg width='" + W + "' height='" + H + "' role='img' aria-label='Miles walked compared with the plan'>";
    [0, 500, 1000, 1500, 2000, 2500].forEach(function (g) { s += "<line x1='" + pl + "' x2='" + (W - pr) + "' y1='" + y(g) + "' y2='" + y(g) + "' stroke='var(--line)'/><text x='" + (pl - 6) + "' y='" + (y(g) + 4) + "' text-anchor='end'>" + num(g) + "</text>"; });
    var p0 = Date.parse(T.plan.start + "T12:00:00Z");
    for (var d = 0; d <= N; d++) { var dt = new Date(p0 + d * 864e5); if (dt.getUTCDate() === 1) s += "<text x='" + x(d) + "' y='" + (H - 6) + "' text-anchor='middle'>" + dt.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" }) + "</text>"; }
    s += "<path d='M" + x(0) + "," + y(0) + pm.map(function (m, i) { return "L" + x(i + 1).toFixed(1) + "," + y(m).toFixed(1); }).join("") + "' fill='none' stroke='var(--ink2)' stroke-width='1.5' stroke-dasharray='6 4'/>";
    s += "<text x='" + (x(n * 0.62) - 8) + "' y='" + (y(pm[Math.floor(n * 0.62)]) - 8) + "' text-anchor='end' style='fill:var(--ink2)'>plan</text>";
    if (act.length) { s += "<path d='M" + x(0) + "," + y(0) + act.map(function (a) { return "L" + x(a[0]).toFixed(1) + "," + y(a[1]).toFixed(1); }).join("") + "' fill='none' stroke='var(--accent)' stroke-width='2.5' stroke-linejoin='round'/>";
      var e = act[act.length - 1]; s += "<circle cx='" + x(e[0]) + "' cy='" + y(e[1]) + "' r='5' fill='var(--accent)' stroke='var(--card)' stroke-width='2'/><text x='" + (x(e[0]) + 9) + "' y='" + (y(e[1]) + 14) + "' style='fill:var(--ink)'>walked: mile " + num(e[1]) + "</text>"; }
    s += "<line id='pl' y1='" + pt + "' y2='" + (H - pb) + "' stroke='var(--ink2)' style='display:none'/></svg>";
    wrap.innerHTML = s; var tip = tipFor(wrap), line = wrap.querySelector("#pl");
    wrap.onpointermove = function (ev) { var r = wrap.getBoundingClientRect(), d = Math.round((ev.clientX - r.left - pl) / (W - pl - pr) * N); if (d < 1 || d > N) { tip.style.display = line.style.display = "none"; return; }
      var a = act.find(function (q) { return q[0] === d; }), dt = new Date(p0 + (d - 1) * 864e5).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
      tip.textContent = dt + ": plan mile " + num(pm[Math.min(n, d) - 1]) + (a ? ", walked mile " + num(a[1]) : ""); tip.style.display = "block"; tip.style.left = Math.min(Math.max(ev.clientX - r.left, 110), W - 110) + "px"; tip.style.top = "12px";
      line.setAttribute("x1", x(d)); line.setAttribute("x2", x(d)); line.style.display = ""; };
    wrap.onpointerleave = function () { tip.style.display = line.style.display = "none"; };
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
      if (e.type === "click") pick(+i, false);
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
    card.insertAdjacentHTML("beforeend", "<div class='btns'><button id='onMap'>See this day on the map</button></div>");
    document.getElementById("onMap").onclick = function () { showTab("now"); pick(i, true); };
    wireProfile(d);
    if (layers.pick) { layers.pick.setLatLngs(d.miles > 0.2 ? slice(d.from, d.to) : []); if (move) { if (d.miles > 0.2) map.fitBounds(layers.pick.getBounds(), { padding: [30, 30] }); else if (d.camp) map.setView(d.camp, 12); document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "center" }); } }
    var ul = document.getElementById("days"), list = T.days.map(function (x, k) { return k; }).reverse(); if (!showAll) list = list.slice(0, 10);
    ul.innerHTML = list.map(function (k) { var x = T.days[k];
      return "<li class='day" + (k === i ? " sel" : "") + "' data-i='" + k + "' tabindex='0' role='button'><span class='n'>Day " + x.n + (x.partial ? "<span class='pill'>today</span>" : x.kind === "rest" ? "<span class='pill'>rest</span>" : "") + "</span><span class='dt'>" + day(x.date) + "</span><span class='mi'>" + (x.kind === "hike" ? num(x.miles, 1) + " mi" : "–") + "</span><span class='more'>" + esc(dayLine(x)) + "</span></li>"; }).join("");
    ul.onclick = function (e) { var li = e.target.closest(".day"); if (li) { pick(+li.dataset.i, false); document.getElementById("dayCard").scrollIntoView({ behavior: "smooth", block: "nearest" }); } };
    ul.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { var li = e.target.closest(".day"); if (li) { e.preventDefault(); pick(+li.dataset.i, false); } } };
    var mb = document.getElementById("moreBtn"); mb.innerHTML = T.days.length > 10 ? "<button>" + (showAll ? "Show fewer days" : "Show all " + T.days.length + " days") + "</button>" : "";
    if (mb.firstChild) mb.firstChild.onclick = function () { showAll = !showAll; pick(sel, false); };
  }

  var L_ = window.L;
  function start() { load().then(render).catch(function () { if (!TRACK) app.innerHTML = "<p class='loading'>The tracker page could not load its data. Please try again in a few minutes.</p>"; }); }
  start();
  if (!window.__TRACK) setInterval(function () { if (!document.hidden) load().then(function () { if (map) { map.remove(); map = null; } layers = {}; render(); }).catch(function () {}); }, 5 * 6e4);
})();
