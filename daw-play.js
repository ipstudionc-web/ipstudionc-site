/* IP Studio DAW — interactive concept demo.
   A play toy: the screens move, there is NO audio engine.
   The sound engine ships with the desktop build. */
(function () {
  "use strict";

  /* ---------------- data ---------------- */
  var TRACKS = [
    { id: "vocal",  name: "Lead Vocal", color: "#e8323e", fader: 0.80, segs: [[0,4],[4,4],[8,4],[12,4]] },
    { id: "beat",   name: "Beat",       color: "#2f7bff", fader: 0.75, segs: [[0,16]] },
    { id: "drums",  name: "Drums",      color: "#d8a93c", fader: 0.78, segs: [[0,16]] },
    { id: "bass",   name: "Bass",       color: "#3ecf6e", fader: 0.70, segs: [[0,8],[8,8]] },
    { id: "guitar", name: "Guitar",     color: "#ff8c42", fader: 0.65, segs: [[4,4],[12,4]] },
    { id: "keys",   name: "Keys",       color: "#9b6bff", fader: 0.60, segs: [[0,4],[8,4],[12,4]] }
  ];
  var UNITS = [
    { id: "IP-Chain-Vocal",       sub: "Full vocal chain" },
    { id: "IP-Chain-Drums",       sub: "Full drum chain" },
    { id: "IP-Chain-Instruments", sub: "Instruments chain" },
    { id: "IP-Tune",              sub: "Pitch correction" },
    { id: "IP-EQ9",               sub: "9-band EQ" },
    { id: "IP-737",               sub: "Vintage compressor" },
    { id: "IP-DeEss",             sub: "De-esser" },
    { id: "IP-Space",             sub: "Chamber + plate reverb" },
    { id: "IP-Echo",              sub: "Tape echo" },
    { id: "IP-Sat",               sub: "Saturation" },
    { id: "IP-Wide",              sub: "Stereo width" },
    { id: "IP-L2",                sub: "Master limiter" }
  ];
  var TEMPLATES = {
    "Trap Vocal":      { track: "vocal",  units: ["IP-Tune", "IP-Chain-Vocal", "IP-737", "IP-DeEss", "IP-Space"] },
    "R&B Vocal":       { track: "vocal",  units: ["IP-Tune", "IP-EQ9", "IP-737", "IP-Space", "IP-Echo"] },
    "Reggae Vocal":    { track: "vocal",  units: ["IP-EQ9", "IP-737", "IP-Echo", "IP-Space"] },
    "Dancehall Vocal": { track: "vocal",  units: ["IP-Tune", "IP-EQ9", "IP-Sat", "IP-Echo"] },
    "Pop Vocal":       { track: "vocal",  units: ["IP-Tune", "IP-DeEss", "IP-Chain-Vocal", "IP-Wide"] },
    "Jazz Drums":      { track: "drums",  units: ["IP-Chain-Drums", "IP-EQ9", "IP-737"] },
    "Trap Drums":      { track: "drums",  units: ["IP-Chain-Drums", "IP-Sat", "IP-L2"] },
    "DMV Drums":       { track: "drums",  units: ["IP-Chain-Drums", "IP-EQ9", "IP-Sat"] },
    "Soul Bass":       { track: "bass",   units: ["IP-EQ9", "IP-737", "IP-Sat"] },
    "Rock Guitar":     { track: "guitar", units: ["IP-Chain-Instruments", "IP-Sat", "IP-EQ9", "IP-Echo"] },
    "Soul Keys":       { track: "keys",   units: ["IP-Chain-Instruments", "IP-Space", "IP-Wide"] }
  };
  var CABLE_COLORS = ["#e8323e", "#2f7bff", "#d8a93c", "#3ecf6e", "#9b6bff", "#ff8c42"];
  var BARS = 16, BPM = 96;

  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function trackById(id) { for (var i = 0; i < TRACKS.length; i++) if (TRACKS[i].id === id) return TRACKS[i]; return null; }
  function setStatus(msg) { $("#play-status").textContent = msg; }
  function seeded(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  /* ---------------- splash intro ----------------
     The WEBSITE skull (skull-hero.webp — same art as the homepage,
     mouth EMPTY, no Hub). Mouth CLOSED -> GROWS -> OPENS BIG -> dive IN. */
  var splash = $("#splash"), appWin = $("#app-window"), introTimers = [];
  function clearIntroTimers() { introTimers.forEach(clearTimeout); introTimers = []; }
  function endIntro() {
    clearIntroTimers();
    splash.classList.add("gone");
    appWin.classList.add("revealed");
    setTimeout(function () { splash.style.display = "none"; }, 700);
  }
  function runIntro() {
    clearIntroTimers();
    splash.style.display = "flex";
    splash.classList.remove("gone", "grow", "open", "dive");
    appWin.classList.remove("revealed");
    void splash.offsetWidth; /* restart transitions */
    introTimers.push(setTimeout(function () { splash.classList.add("grow"); }, 60));   /* grows — mouth closed */
    introTimers.push(setTimeout(function () { splash.classList.add("open"); }, 1750)); /* mouth opens BIG, empty */
    introTimers.push(setTimeout(function () {                                          /* dive into the mouth */
      splash.classList.add("dive");
      appWin.classList.add("revealed");
    }, 3050));
    introTimers.push(setTimeout(endIntro, 3950));
  }
  splash.addEventListener("click", endIntro);
  $("#btn-replay").addEventListener("click", runIntro);
  var fsBtn = $("#btn-fs");
  if (fsBtn) fsBtn.addEventListener("click", function () {
    if (document.fullscreenElement) { document.exitFullscreen(); }
    else if (document.documentElement.requestFullscreen) { document.documentElement.requestFullscreen(); }
  });
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { endIntro(); } else { runIntro(); }

  /* ---------------- screen tabs ---------------- */
  var currentScreen = "edit";
  document.querySelectorAll(".stab").forEach(function (b) {
    b.addEventListener("click", function () {
      document.querySelectorAll(".stab").forEach(function (x) { x.classList.remove("active"); });
      document.querySelectorAll(".screen").forEach(function (x) { x.classList.remove("active"); });
      b.classList.add("active");
      currentScreen = b.getAttribute("data-screen");
      $("#screen-" + currentScreen).classList.add("active");
      if (currentScreen === "patch") requestAnimationFrame(buildCables);
      if (currentScreen === "edit") requestAnimationFrame(function () { layoutEdit(); });
    });
  });

  /* ---------------- transport ---------------- */
  var playing = false, posBars = 0, lastTs = 0;
  var btnPlay = $("#btn-play");
  btnPlay.addEventListener("click", function () {
    playing = !playing;
    btnPlay.textContent = playing ? "❚❚ Pause" : "▶ Play";
    btnPlay.classList.toggle("playing", playing);
    setStatus(playing ? "Playing. Ride the console, watch the needles dance." : "Paused.");
  });
  $("#btn-stop").addEventListener("click", function () {
    playing = false; posBars = 0;
    btnPlay.textContent = "▶ Play"; btnPlay.classList.remove("playing");
  });

  /* ---------------- EDIT screen ---------------- */
  var pxPerBar = 84, trackH = 88;
  var editInner = $("#edit-inner"), editTracks = $("#edit-tracks");
  var canvases = {};

  var SECTIONS = [
    { name: "INTRO", start: 0, len: 2, color: "#565d85" },
    { name: "VERSE", start: 2, len: 4, color: "#3ecf6e" },
    { name: "CHORUS", start: 6, len: 4, color: "#9b6bff" },
    { name: "HOOK", start: 10, len: 2, color: "#ff8c42" },
    { name: "VERSE 2", start: 12, len: 2, color: "#3ecf6e" },
    { name: "OUTRO", start: 14, len: 2, color: "#565d85" }
  ];

  TRACKS.forEach(function (t, ti) {
    var row = el("div", "etrack");
    var head = el("div", "etrack-head");
    head.style.borderLeft = "4px solid " + t.color;
    var nm = el("div", "tname", t.name); nm.style.color = t.color;
    var ins = el("div", "tinserts"); ins.id = "ins-" + t.id; ins.textContent = "— nothing patched —";
    var ctl = el("div", "tctl"); ctl.innerHTML = "<b>M</b><b>S</b> vol · pan";
    head.appendChild(nm); head.appendChild(ins); head.appendChild(ctl);
    var lane = el("div", "etrack-lane");
    var cv = document.createElement("canvas"); cv.id = "wave-" + t.id;
    lane.appendChild(cv);
    row.appendChild(head); row.appendChild(lane);
    editTracks.appendChild(row);
    canvases[t.id] = cv;
  });

  function headerW() { var h = $(".etrack-head"); return h ? h.offsetWidth : 170; }

  function drawWave(t, ti) {
    var cv = canvases[t.id], w = BARS * pxPerBar, h = trackH;
    cv.width = w; cv.height = h; cv.style.width = w + "px"; cv.style.height = h + "px";
    var ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0a0c13"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,.05)"; ctx.lineWidth = 1;
    for (var b = 0; b <= BARS; b++) { ctx.beginPath(); ctx.moveTo(b * pxPerBar + .5, 0); ctx.lineTo(b * pxPerBar + .5, h); ctx.stroke(); }
    var rnd = seeded(1234 + ti * 777);
    var amps = [];
    for (var x = 0; x < w; x += 2) amps.push(0.25 + 0.75 * Math.abs(Math.sin(x * 0.013 + ti * 2.1)) * (0.45 + 0.55 * rnd()));
    t.segs.forEach(function (sg) {
      var sx = sg[0] * pxPerBar, sw = sg[1] * pxPerBar;
      ctx.fillStyle = t.color + "2b";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(sx + 1, 4, sw - 2, h - 8, 5); else ctx.rect(sx + 1, 4, sw - 2, h - 8);
      ctx.fill();
      ctx.strokeStyle = t.color; ctx.globalAlpha = .85;
      ctx.beginPath();
      for (var x = sx; x < sx + sw; x += 2) {
        var a = amps[Math.floor(x / 2)] * (h / 2 - 7) * (0.55 + 0.45 * Math.sin((x - sx) / sw * Math.PI));
        ctx.moveTo(x + .5, h / 2 - a); ctx.lineTo(x + .5, h / 2 + a);
      }
      ctx.stroke(); ctx.globalAlpha = 1;
    });
  }

  function layoutEdit() {
    var hw = headerW(), tw = BARS * pxPerBar;
    editInner.style.width = (hw + tw) + "px";
    var mr = $("#marker-row"), rr = $("#ruler-row");
    mr.style.marginLeft = hw + "px"; rr.style.marginLeft = hw + "px";
    mr.innerHTML = ""; rr.innerHTML = "";
    SECTIONS.forEach(function (s) {
      var m = el("div", "marker", s.name);
      m.style.left = (s.start * pxPerBar) + "px"; m.style.width = (s.len * pxPerBar - 4) + "px"; m.style.background = s.color;
      mr.appendChild(m);
    });
    for (var b = 0; b < BARS; b++) {
      var tk = el("span", "ruler-tick", String(b + 1));
      tk.style.left = (b * pxPerBar) + "px"; rr.appendChild(tk);
    }
    TRACKS.forEach(function (t, ti) {
      t._row = editTracks.children[ti];
      t._row.style.height = trackH + "px";
      drawWave(t, ti);
    });
    $("#zh-val").textContent = Math.round(pxPerBar / 84 * 100) + "%";
    $("#zv-val").textContent = trackH + "px";
    movePlayhead();
  }
  function movePlayhead() {
    $("#playhead").style.left = (headerW() + posBars * pxPerBar) + "px";
  }
  function zoomH(dir) { pxPerBar = Math.max(26, Math.min(190, Math.round(pxPerBar * (dir > 0 ? 1.3 : 1 / 1.3)))); layoutEdit(); }
  function zoomV(dir) { trackH = Math.max(44, Math.min(150, trackH + dir * 16)); layoutEdit(); }
  $("#zh-in").addEventListener("click", function () { zoomH(1); });
  $("#zh-out").addEventListener("click", function () { zoomH(-1); });
  $("#zv-in").addEventListener("click", function () { zoomV(1); });
  $("#zv-out").addEventListener("click", function () { zoomV(-1); });
  $("#z-fit").addEventListener("click", function () {
    var sc = $("#edit-scroll"), hw = headerW();
    pxPerBar = Math.max(26, Math.floor((sc.clientWidth - hw - 6) / BARS)); layoutEdit();
    setStatus("Zoomed to fit the whole song — Pro Tools style.");
  });

  /* ---------------- CONSOLE screen ---------------- */
  var faders = {}, needles = {};
  var consoleGrid = $("#console-grid");
  var stripList = TRACKS.concat([{ id: "master", name: "MASTER", color: "#d8a93c", fader: 0.85 }]);
  stripList.forEach(function (t) {
    faders[t.id] = t.fader;
    needles[t.id] = 0;
    var strip = el("div", "strip");
    var nm = el("div", "sname", t.name.toUpperCase()); nm.style.borderBottomColor = t.color; nm.style.color = t.color;
    var vu = el("div", "vu"); vu.appendChild(el("div", "arc")); var nd = el("div", "needle"); nd.id = "needle-" + t.id; vu.appendChild(nd);
    strip.appendChild(nm); strip.appendChild(vu);
    var krow = el("div", "knob-row");
    ["GAIN", "EQ", "PAN"].forEach(function (lab, ki) {
      var kw = el("div", "knob-wrap");
      var knob = el("div", "knob"); knob.appendChild(el("div", "pointer"));
      var val = 0.5; if (lab === "GAIN") val = 0.55; if (lab === "EQ") val = 0.45 + ki * 0.03;
      knob.style.transform = "rotate(" + (-135 + 270 * val) + "deg)";
      (function (knob, val0) {
        var startY = 0, startV = val0, cur = val0;
        knob.addEventListener("pointerdown", function (ev) {
          startY = ev.clientY; startV = cur; knob.setPointerCapture(ev.pointerId);
          function mv(e2) { cur = Math.max(0, Math.min(1, startV + (startY - e2.clientY) / 130)); knob.style.transform = "rotate(" + (-135 + 270 * cur) + "deg)"; }
          function up() { knob.removeEventListener("pointermove", mv); knob.removeEventListener("pointerup", up); knob.removeEventListener("pointercancel", up); }
          knob.addEventListener("pointermove", mv); knob.addEventListener("pointerup", up); knob.addEventListener("pointercancel", up);
          ev.preventDefault();
        });
      })(knob, val);
      kw.appendChild(knob); kw.appendChild(el("div", "knob-lab", lab));
      krow.appendChild(kw);
    });
    strip.appendChild(krow);
    var rail = el("div", "fader-rail"); var handle = el("div", "fader-handle"); rail.appendChild(handle);
    var fval = el("div", "fader-val");
    function paintFader() {
      var H = rail.offsetHeight || 138;
      handle.style.top = ((1 - faders[t.id]) * (H - 24) + 12) + "px";
      fval.textContent = faders[t.id] <= 0.01 ? "-∞ dB" : (20 * Math.log10(faders[t.id])).toFixed(1) + " dB";
    }
    (function (rail, id) {
      function setFromEvent(ev) {
        var r = rail.getBoundingClientRect();
        var v = 1 - (ev.clientY - r.top - 12) / (r.height - 24);
        faders[id] = Math.max(0, Math.min(1, v)); paintFader();
      }
      rail.addEventListener("pointerdown", function (ev) {
        rail.setPointerCapture(ev.pointerId); setFromEvent(ev);
        function mv(e2) { setFromEvent(e2); }
        function up() { rail.removeEventListener("pointermove", mv); rail.removeEventListener("pointerup", up); rail.removeEventListener("pointercancel", up); }
        rail.addEventListener("pointermove", mv); rail.addEventListener("pointerup", up); rail.addEventListener("pointercancel", up);
        ev.preventDefault();
      });
    })(rail, t.id);
    strip.appendChild(rail); strip.appendChild(fval);
    var pb = el("div", "patchbox");
    pb.appendChild(el("div", "pb-lab", "PATCH"));
    var pbl = el("div", "pb-list"); pbl.id = "pb-" + t.id;
    pb.appendChild(pbl); strip.appendChild(pb);
    consoleGrid.appendChild(strip);
    requestAnimationFrame(paintFader);
    t._paintFader = paintFader;
  });

  /* ---------------- PATCHBAY screen ---------------- */
  var patches = {}; TRACKS.forEach(function (t) { patches[t.id] = []; });
  var cables = []; /* {tId, uId, color, phase, born, path} */
  /* (patching is grab-and-drag now — see jackGrabStart below) */
  var patchArea = $("#patch-area"), svg = $("#cable-svg");
  var trackJacks = $("#track-jacks"), rack = $("#rack");
  var jackEls = {}; /* kind:id -> button */

  TRACKS.forEach(function (t) {
    var row = el("div", "tj-row");
    var info = el("div"); info.style.flex = "1";
    var nm = el("div", "tj-name", t.name); nm.style.color = t.color;
    info.appendChild(nm); info.appendChild(el("div", "tj-sub", "TRACK OUT"));
    var jack = el("button", "jack"); jack.type = "button"; jack.title = t.name + " out — grab and drag";
    jack.setAttribute("aria-label", "Grab a cable from " + t.name + " and drag it to a rack unit");
    jack.addEventListener("pointerdown", function (ev) { jackGrabStart(ev, "track", t.id); });
    jackEls["track:" + t.id] = jack;
    row.appendChild(info); row.appendChild(jack);
    trackJacks.appendChild(row);
  });
  UNITS.forEach(function (u) {
    var unit = el("div", "unit"); unit.id = "unit-" + u.id;
    var jack = el("button", "jack"); jack.type = "button"; jack.title = u.id + " in — grab and drag";
    jack.setAttribute("aria-label", "Grab a cable from " + u.id + " and drag it to a track");
    jack.addEventListener("pointerdown", function (ev) { jackGrabStart(ev, "unit", u.id); });
    jackEls["unit:" + u.id] = jack;
    var info = el("div", "u-info");
    info.appendChild(el("div", "u-name", u.id));
    info.appendChild(el("div", "u-sub", u.sub));
    info.appendChild(el("div", "u-led"));
    unit.appendChild(jack); unit.appendChild(info);
    rack.appendChild(unit);
  });

  function jackCenter(kind, id) {
    var b = jackEls[kind + ":" + id]; if (!b) return null;
    var ar = patchArea.getBoundingClientRect(), br = b.getBoundingClientRect();
    return { x: br.left - ar.left + br.width / 2, y: br.top - ar.top + br.height / 2 };
  }
  /* Cable geometry + PLUGS. Every cable end wears a plug graphic that
     points INTO its jack; for the first ~300ms after the cable is born
     the plug slides in from outside the jack and settles with a little
     overshoot bounce — you SEE the jack go into the hole. bornMap keeps
     each cable's birth time across rebuilds so only NEW cables animate. */
  var bornMap = {}; /* "tId|uId" -> performance.now() when plugged in */
  var SVGNS = "http://www.w3.org/2000/svg";
  function cablePoints(a, b, phase, born, now) {
    var dist = Math.hypot(b.x - a.x, b.y - a.y);
    var age = now - born;
    var swayAmp = 1.4 + 15 * Math.exp(-age / 500);
    var sx = Math.sin(now / 340 + phase) * swayAmp;
    var sy = Math.cos(now / 420 + phase) * swayAmp * 0.35;
    var droop = 36 + dist * 0.24 + sy;
    return { a: a, b: b,
             c1: { x: a.x + sx, y: a.y + droop },
             c2: { x: b.x + sx, y: b.y + droop } };
  }
  function pathFromPoints(p) {
    return "M " + p.a.x + " " + p.a.y +
           " C " + p.c1.x + " " + p.c1.y + ", " + p.c2.x + " " + p.c2.y + ", " +
                    p.b.x + " " + p.b.y;
  }
  function easeOutBack(t) { var c = 1.70158; t = Math.min(1, Math.max(0, t)); var u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }
  function makePlug(color) {
    var g = document.createElementNS(SVGNS, "g");
    g.setAttribute("class", "plug");
    var body = document.createElementNS(SVGNS, "rect");
    body.setAttribute("x", "-27"); body.setAttribute("y", "-7"); body.setAttribute("width", "23"); body.setAttribute("height", "14");
    body.setAttribute("rx", "5"); body.setAttribute("fill", "#14151f"); body.setAttribute("stroke", color); body.setAttribute("stroke-width", "2.5");
    var band = document.createElementNS(SVGNS, "rect");
    band.setAttribute("x", "-8"); band.setAttribute("y", "-4.5"); band.setAttribute("width", "5"); band.setAttribute("height", "9");
    band.setAttribute("rx", "2"); band.setAttribute("fill", "#9aa0b8");
    var tip = document.createElementNS(SVGNS, "rect");
    tip.setAttribute("x", "-3"); tip.setAttribute("y", "-2.2"); tip.setAttribute("width", "7"); tip.setAttribute("height", "4.4");
    tip.setAttribute("rx", "2"); tip.setAttribute("fill", "#dfe3f2");
    var dot = document.createElementNS(SVGNS, "circle");
    dot.setAttribute("cx", "-19"); dot.setAttribute("cy", "0"); dot.setAttribute("r", "2.6"); dot.setAttribute("fill", color);
    g.appendChild(body); g.appendChild(band); g.appendChild(tip); g.appendChild(dot);
    return g;
  }
  /* awayDir = direction the cable LEAVES the jack; the plug faces the
     other way (tip into the hole) and its body trails along the cable. */
  function placePlug(g, pt, awayDir, born, now) {
    var ang = Math.atan2(-awayDir.y, -awayDir.x) * 180 / Math.PI;
    var off = (1 - easeOutBack((now - born) / 300)) * 18;
    g.setAttribute("transform", "translate(" + pt.x + " " + pt.y + ") rotate(" + ang + ") translate(" + (-off) + " 0)");
  }
  function updateCableVisual(c, now) {
    var a = jackCenter("track", c.tId), b = jackCenter("unit", c.uId);
    if (!a || !b) return;
    var pts = cablePoints(a, b, c.phase, c.born, now);
    c.path.setAttribute("d", pathFromPoints(pts));
    placePlug(c.plugA, a, { x: pts.c1.x - a.x, y: pts.c1.y - a.y }, c.born, now);
    placePlug(c.plugB, b, { x: pts.c2.x - b.x, y: pts.c2.y - b.y }, c.born, now);
  }
  function buildCables() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute("width", patchArea.clientWidth);
    svg.setAttribute("height", patchArea.clientHeight);
    svg.setAttribute("viewBox", "0 0 " + patchArea.clientWidth + " " + patchArea.clientHeight);
    var now = performance.now(), idx = 0;
    cables = [];
    TRACKS.forEach(function (t) {
      patches[t.id].forEach(function (uId) {
        var p = document.createElementNS(SVGNS, "path");
        var color = CABLE_COLORS[idx % CABLE_COLORS.length]; idx++;
        p.setAttribute("stroke", color); p.setAttribute("stroke-width", "5");
        p.setAttribute("fill", "none"); p.setAttribute("stroke-linecap", "round");
        p.setAttribute("opacity", "0.92");
        p.style.filter = "drop-shadow(0 3px 3px rgba(0,0,0,.55))";
        svg.appendChild(p);
        var key = t.id + "|" + uId;
        if (!bornMap[key]) bornMap[key] = now;
        var plugA = makePlug(color), plugB = makePlug(color);
        svg.appendChild(plugA); svg.appendChild(plugB);
        cables.push({ tId: t.id, uId: uId, phase: idx * 1.7, born: bornMap[key], path: p, plugA: plugA, plugB: plugB });
      });
    });
    cables.forEach(function (c) { updateCableVisual(c, now); });
    if (drag) { svg.appendChild(drag.path); svg.appendChild(drag.plug); drawDrag(now); }
  }
  function refreshJackStates() {
    Object.keys(jackEls).forEach(function (k) { jackEls[k].classList.remove("has-cable"); });
    TRACKS.forEach(function (t) { if (patches[t.id].length) jackEls["track:" + t.id].classList.add("has-cable"); });
    UNITS.forEach(function (u) {
      var used = TRACKS.some(function (t) { return patches[t.id].indexOf(u.id) >= 0; });
      jackEls["unit:" + u.id].classList.toggle("has-cable", used);
      $("#unit-" + u.id).classList.toggle("patched", used);
    });
  }
  function renderPatchList() {
    var wrap = $("#patch-list"); wrap.innerHTML = "";
    TRACKS.forEach(function (t) {
      var row = el("div", "pl-row");
      var nm = el("span", "pl-track", t.name); nm.style.color = t.color; row.appendChild(nm);
      var chain = el("span", "pl-chain");
      if (!patches[t.id].length) { chain.appendChild(el("span", "pl-none", "nothing patched in")); }
      patches[t.id].forEach(function (uId, i) {
        if (i) chain.appendChild(el("span", "pl-arrow", "→"));
        var chip = el("span", "pl-unit", uId);
        var x = el("button", null, "✕"); x.type = "button"; x.title = "Pull " + uId + " out of " + t.name;
        (function (tid, uid) { x.addEventListener("click", function () { unpatch(tid, uid); }); })(t.id, uId);
        chip.appendChild(x); chain.appendChild(chip);
      });
      row.appendChild(chain); wrap.appendChild(row);
    });
  }
  var statusTouched = false;
  function renderSync() {
    TRACKS.forEach(function (t) {
      var names = patches[t.id].join(" → ");
      var pb = $("#pb-" + t.id);
      if (pb) { pb.textContent = names || ""; pb.className = names ? "pb-list" : "pb-list pb-none"; if (!names) pb.textContent = "— nothing patched —"; }
      var ins = $("#ins-" + t.id);
      if (ins) ins.textContent = names || "— nothing patched —";
    });
    var pbm = $("#pb-master");
    if (pbm) pbm.textContent = "IP-L2 → IP-Meter (bus)";
    renderPatchList(); refreshJackStates(); buildCables();
  }
  function patch(tId, uId) {
    if (patches[tId].indexOf(uId) >= 0) { unpatch(tId, uId); return; }
    patches[tId].push(uId);
    bornMap[tId + "|" + uId] = performance.now();
    statusTouched = true;
    setStatus(uId + " patched into " + trackById(tId).name + ". That's in the chain now — hear it on the console screen.");
    renderSync();
  }
  function unpatch(tId, uId) {
    patches[tId] = patches[tId].filter(function (x) { return x !== uId; });
    delete bornMap[tId + "|" + uId];
    setStatus(uId + " pulled out of " + trackById(tId).name + ".");
    renderSync();
  }

  /* ------- GRAB-AND-DRAG patching, Reason-style (Isiah, 2026-12-21) -------
     NOT click-a-pad-then-click. Pointer DOWN on a jack GRABS the cable
     end: if a cable is already plugged in there, you grab THAT cable
     and pull its end out; if not, you pick up a loose cable. The plug
     follows your pointer on a spring — it lags, swings and dangles —
     the cable sagging from the fixed end. Drag over a jack of the other
     kind and it lights up; LET GO and the plug visibly slides INTO the
     hole and settles (see placePlug). Let go in empty space holding an
     old cable and it's unpatched. Mouse + touch via Pointer Events. */
  var drag = null;
  function areaPos(ev) {
    var r = patchArea.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  function nearestJack(kind, pos, maxD) {
    var best = null, bd = maxD;
    (kind === "track" ? TRACKS : UNITS).forEach(function (it) {
      var c = jackCenter(kind, it.id); if (!c) return;
      var d = Math.hypot(c.x - pos.x, c.y - pos.y);
      if (d < bd) { bd = d; best = it.id; }
    });
    return best;
  }
  function setDropHover() {
    Object.keys(jackEls).forEach(function (k) { jackEls[k].classList.remove("drop-hover"); });
    if (drag && drag.target) jackEls[drag.dropKind + ":" + drag.target].classList.add("drop-hover");
  }
  function drawDrag(now) {
    if (!drag) return;
    var a = drag.fixedId ? jackCenter(drag.fixedKind, drag.fixedId) : null;
    if (!a) a = { x: drag.x, y: drag.y };
    var p = { x: drag.x, y: drag.y };
    var dist = Math.hypot(p.x - a.x, p.y - a.y);
    var droop = 30 + dist * 0.22;
    var swing = Math.max(-34, Math.min(34, drag.vx * 1.1));
    var pts = { a: a, b: p,
                c1: { x: a.x + swing * 0.25, y: a.y + droop },
                c2: { x: p.x - swing * 0.45, y: p.y + droop * 0.42 + 16 } };
    drag.path.setAttribute("d", pathFromPoints(pts));
    var ang = Math.atan2(p.y - pts.c2.y, p.x - pts.c2.x) * 180 / Math.PI;
    drag.plug.setAttribute("transform", "translate(" + p.x + " " + p.y + ") rotate(" + ang + ")");
  }
  function jackGrabStart(ev, kind, id) {
    if (ev.button != null && ev.button > 0) return;
    if (drag) return;
    ev.preventDefault();
    statusTouched = true;
    var pos = areaPos(ev);
    var d = { origKind: kind, origId: id, wasPatched: false, tId: null, uId: null,
              fixedKind: null, fixedId: null, dropKind: null,
              x: pos.x, y: pos.y, tx: pos.x, ty: pos.y, vx: 0, vy: 0, target: null };
    if (kind === "track") {
      d.tId = id;
      var chain = patches[id];
      if (chain.length) { /* grab the newest cable on this track and pull its track-end out */
        d.uId = chain[chain.length - 1]; d.wasPatched = true;
        d.fixedKind = "unit"; d.fixedId = d.uId; d.dropKind = "track";
      } else { /* loose cable, anchored at this track jack */
        d.fixedKind = "track"; d.fixedId = id; d.dropKind = "unit";
      }
    } else {
      d.uId = id;
      for (var i = TRACKS.length - 1; i >= 0; i--) {
        if (patches[TRACKS[i].id].indexOf(id) >= 0) { d.tId = TRACKS[i].id; d.wasPatched = true; break; }
      }
      if (d.wasPatched) { d.fixedKind = "track"; d.fixedId = d.tId; d.dropKind = "unit"; }
      else { d.fixedKind = "unit"; d.fixedId = id; d.dropKind = "track"; }
    }
    if (d.wasPatched) { /* the end is OUT — cable's in your hand */
      patches[d.tId] = patches[d.tId].filter(function (x) { return x !== d.uId; });
      delete bornMap[d.tId + "|" + d.uId];
    }
    var ci = 0; TRACKS.forEach(function (t) { ci += patches[t.id].length; });
    d.color = CABLE_COLORS[ci % CABLE_COLORS.length];
    renderSync();
    d.path = document.createElementNS(SVGNS, "path");
    d.path.setAttribute("stroke", d.color); d.path.setAttribute("stroke-width", "5");
    d.path.setAttribute("fill", "none"); d.path.setAttribute("stroke-linecap", "round");
    d.path.setAttribute("opacity", "0.95"); d.path.setAttribute("class", "drag-cable");
    d.path.style.filter = "drop-shadow(0 4px 4px rgba(0,0,0,.6))";
    d.plug = makePlug(d.color);
    svg.appendChild(d.path); svg.appendChild(d.plug);
    drag = d;
    patchArea.classList.add("dragging");
    jackEls[kind + ":" + id].classList.add("grabbed");
    drawDrag(performance.now());
    setStatus(d.wasPatched
      ? "Cable in hand — drag the plug onto another " + (d.dropKind === "unit" ? "rack unit" : "track") + " jack, or let go in empty space to pull it out for good."
      : "Cable in hand — drag the plug onto a " + (d.dropKind === "unit" ? "rack unit" : "track") + " jack and let go to plug it in.");
    window.addEventListener("pointermove", dragMove, { passive: false });
    window.addEventListener("pointerup", dragEnd);
    window.addEventListener("pointercancel", dragEnd);
  }
  function dragMove(ev) {
    if (!drag) return;
    ev.preventDefault();
    var pos = areaPos(ev);
    drag.tx = pos.x; drag.ty = pos.y;
    drag.target = nearestJack(drag.dropKind, pos, 38);
    setDropHover();
  }
  function commitPatch(tId, uId) {
    if (patches[tId].indexOf(uId) < 0) {
      patches[tId].push(uId);
      bornMap[tId + "|" + uId] = performance.now();
    }
  }
  function dragEnd(ev) {
    if (!drag) return;
    var d = drag;
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragEnd);
    window.removeEventListener("pointercancel", dragEnd);
    var target = (ev && ev.clientX != null) ? nearestJack(d.dropKind, areaPos(ev), 38) : d.target;
    if (d.path.parentNode) d.path.parentNode.removeChild(d.path);
    if (d.plug.parentNode) d.plug.parentNode.removeChild(d.plug);
    patchArea.classList.remove("dragging");
    Object.keys(jackEls).forEach(function (k) { jackEls[k].classList.remove("grabbed", "drop-hover"); });
    drag = null;
    if (target) {
      var backHome = d.wasPatched && target === d.origId && d.dropKind === d.origKind;
      if (backHome) {
        commitPatch(d.tId, d.uId);
        setStatus("Plugged it right back in — " + d.uId + " on " + trackById(d.tId).name + ".");
      } else if (d.dropKind === "unit") {
        if (patches[d.tId].indexOf(target) >= 0) {
          if (d.wasPatched) commitPatch(d.tId, d.uId);
          setStatus(target + " is already in " + trackById(d.tId).name + "'s chain — left it like it was.");
        } else {
          commitPatch(d.tId, target);
          setStatus(target + " plugged into " + trackById(d.tId).name + " — watch the plug seat. Rewire it any time: just grab the cable and drag.");
        }
      } else { /* dropKind === "track" */
        if (patches[target].indexOf(d.uId) >= 0) {
          if (d.wasPatched) commitPatch(d.tId, d.uId);
          setStatus(d.uId + " is already on " + trackById(target).name + " — left it like it was.");
        } else {
          commitPatch(target, d.uId);
          setStatus(d.uId + " plugged into " + trackById(target).name + " — watch the plug seat. Grab it and drag to move it.");
        }
      }
    } else if (d.wasPatched) {
      setStatus(d.uId + " pulled out of " + trackById(d.tId).name + ". Grab a jack and drag to patch it back in.");
    } else {
      setStatus("Cable dropped. Grab any jack, drag the plug where you want it, let go.");
    }
    renderSync();
  }
  $("#btn-clear-patch").addEventListener("click", function () {
    TRACKS.forEach(function (t) { patches[t.id] = []; });
    bornMap = {};
    setStatus("All cables pulled. Clean bay — patch it back up your way.");
    renderSync();
  });

  /* genre templates — auto-patch */
  var tplSelect = $("#tpl-select");
  Object.keys(TEMPLATES).forEach(function (name) { tplSelect.appendChild(el("option", null, name)).value = name; });
  tplSelect.addEventListener("change", function () {
    var name = tplSelect.value; if (!name) return;
    var tpl = TEMPLATES[name], t = trackById(tpl.track);
    patches[tpl.track].forEach(function (uId) { delete bornMap[tpl.track + "|" + uId]; });
    patches[tpl.track] = []; renderSync();
    setStatus("Patching in " + name + " on " + t.name + "… watch the cables fly in and seat.");
    statusTouched = true;
    tpl.units.forEach(function (uId, i) {
      setTimeout(function () {
        if (patches[tpl.track].indexOf(uId) < 0) {
          patches[tpl.track].push(uId);
          bornMap[tpl.track + "|" + uId] = performance.now(); /* born now = plug slides in + settles */
          renderSync();
        }
        if (i === tpl.units.length - 1) setStatus(name + " is patched in on " + t.name + ": " + tpl.units.join(" → ") + ". Rewire it any way you like — grab a cable and drag.");
      }, 170 * (i + 1));
    });
    tplSelect.value = "";
  });

  /* ---------------- main loop: playhead, clock, VU, cable sway ---------------- */
  function frame(ts) {
    var dt = lastTs ? (ts - lastTs) / 1000 : 0; lastTs = ts;
    if (playing) {
      posBars += dt * 2; /* 2 bars/sec at 96 BPM */
      if (posBars >= BARS) posBars -= BARS;
      movePlayhead();
      var bar = Math.floor(posBars) + 1, beat = Math.floor((posBars % 1) * 4) + 1;
      var secs = posBars * (240 / BPM);
      $("#tp-clock").textContent = "BAR " + bar + " · " + beat + "  |  " + Math.floor(secs / 60) + ":" + ("0" + Math.floor(secs % 60)).slice(-2);
    }
    stripList.forEach(function (t, i) {
      var target = 0;
      if (playing) {
        var ph = i * 1.37;
        target = (0.42 + 0.33 * Math.sin(ts * 0.0042 + ph) + 0.25 * Math.sin(ts * 0.0113 + ph * 2.3)) * faders[t.id];
        if (t.id === "master") target *= 0.95;
        target = Math.max(0.03, Math.min(1, target));
      }
      needles[t.id] += (target - needles[t.id]) * 0.3;
      var nd = $("#needle-" + t.id);
      if (nd) nd.style.transform = "rotate(" + (-38 + needles[t.id] * 76) + "deg)";
    });
    if (currentScreen === "patch" && cables.length) {
      cables.forEach(function (c) { updateCableVisual(c, ts); });
    }
    if (drag) { /* spring physics: the held plug lags, swings and dangles */
      drag.vx = (drag.vx + (drag.tx - drag.x) * 0.34) * 0.60;
      drag.vy = (drag.vy + (drag.ty - drag.y) * 0.30 + 2.0) * 0.60;
      drag.x += drag.vx; drag.y += drag.vy;
      drawDrag(ts);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- go ---------------- */
  layoutEdit();
  renderSync();
  TRACKS.concat(stripList).forEach(function (t) { if (t._paintFader) t._paintFader(); });
  window.addEventListener("resize", function () { if (currentScreen === "patch") buildCables(); if (currentScreen === "edit") movePlayhead(); });
  requestAnimationFrame(frame);
})();
