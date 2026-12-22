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
  var sel = null;   /* {kind:'track'|'unit', id} */
  var patchArea = $("#patch-area"), svg = $("#cable-svg");
  var trackJacks = $("#track-jacks"), rack = $("#rack");
  var jackEls = {}; /* kind:id -> button */

  TRACKS.forEach(function (t) {
    var row = el("div", "tj-row");
    var info = el("div"); info.style.flex = "1";
    var nm = el("div", "tj-name", t.name); nm.style.color = t.color;
    info.appendChild(nm); info.appendChild(el("div", "tj-sub", "TRACK OUT"));
    var jack = el("button", "jack"); jack.type = "button"; jack.title = t.name + " out";
    jack.setAttribute("aria-label", "Patch from " + t.name);
    jack.addEventListener("click", function () { jackClicked("track", t.id); });
    jackEls["track:" + t.id] = jack;
    row.appendChild(info); row.appendChild(jack);
    trackJacks.appendChild(row);
  });
  UNITS.forEach(function (u) {
    var unit = el("div", "unit"); unit.id = "unit-" + u.id;
    var jack = el("button", "jack"); jack.type = "button"; jack.title = u.id + " in";
    jack.setAttribute("aria-label", "Patch into " + u.id);
    jack.addEventListener("click", function () { jackClicked("unit", u.id); });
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
  function cablePath(c, now) {
    var a = jackCenter("track", c.tId), b = jackCenter("unit", c.uId);
    if (!a || !b) return "";
    var dist = Math.hypot(b.x - a.x, b.y - a.y);
    var age = now - c.born;
    var swayAmp = 1.4 + 15 * Math.exp(-age / 500);
    var sx = Math.sin(now / 340 + c.phase) * swayAmp;
    var sy = Math.cos(now / 420 + c.phase) * swayAmp * 0.35;
    var droop = 36 + dist * 0.24 + sy;
    return "M " + a.x + " " + a.y +
           " C " + (a.x + sx) + " " + (a.y + droop) + ", " +
                    (b.x + sx) + " " + (b.y + droop) + ", " +
                    b.x + " " + b.y;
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
        var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        var color = CABLE_COLORS[idx % CABLE_COLORS.length]; idx++;
        p.setAttribute("stroke", color); p.setAttribute("stroke-width", "5");
        p.setAttribute("fill", "none"); p.setAttribute("stroke-linecap", "round");
        p.setAttribute("opacity", "0.92");
        p.style.filter = "drop-shadow(0 3px 3px rgba(0,0,0,.55))";
        svg.appendChild(p);
        cables.push({ tId: t.id, uId: uId, phase: idx * 1.7, born: now, path: p });
      });
    });
    cables.forEach(function (c) { c.path.setAttribute("d", cablePath(c, now)); });
  }
  function refreshJackStates() {
    Object.keys(jackEls).forEach(function (k) { jackEls[k].classList.remove("selected", "has-cable"); });
    if (sel) jackEls[sel.kind + ":" + sel.id].classList.add("selected");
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
    statusTouched = true;
    setStatus(uId + " patched into " + trackById(tId).name + ". That's in the chain now — hear it on the console screen.");
    renderSync();
  }
  function unpatch(tId, uId) {
    patches[tId] = patches[tId].filter(function (x) { return x !== uId; });
    setStatus(uId + " pulled out of " + trackById(tId).name + ".");
    renderSync();
  }
  function jackClicked(kind, id) {
    statusTouched = true;
    if (!sel) { sel = { kind: kind, id: id }; refreshJackStates(); setStatus(kind === "track" ? trackById(id).name + " selected — now click the rack unit you want to patch in." : id + " selected — now click the track you want it on."); return; }
    if (sel.kind === kind && sel.id === id) { sel = null; refreshJackStates(); setStatus("Selection cleared."); return; }
    if (sel.kind === kind) { sel = { kind: kind, id: id }; refreshJackStates(); return; }
    var tId = kind === "track" ? id : sel.id;
    var uId = kind === "unit" ? id : sel.id;
    sel = null;
    patch(tId, uId);
  }
  $("#btn-clear-patch").addEventListener("click", function () {
    TRACKS.forEach(function (t) { patches[t.id] = []; });
    sel = null; setStatus("All cables pulled. Clean bay — patch it back up your way.");
    renderSync();
  });

  /* genre templates — auto-patch */
  var tplSelect = $("#tpl-select");
  Object.keys(TEMPLATES).forEach(function (name) { tplSelect.appendChild(el("option", null, name)).value = name; });
  tplSelect.addEventListener("change", function () {
    var name = tplSelect.value; if (!name) return;
    var tpl = TEMPLATES[name], t = trackById(tpl.track);
    patches[tpl.track] = []; sel = null; renderSync();
    setStatus("Patching in " + name + " on " + t.name + "… watch the cables land.");
    statusTouched = true;
    tpl.units.forEach(function (uId, i) {
      setTimeout(function () {
        if (patches[tpl.track].indexOf(uId) < 0) { patches[tpl.track].push(uId); renderSync(); }
        if (i === tpl.units.length - 1) setStatus(name + " is patched in on " + t.name + ": " + tpl.units.join(" → ") + ". Rewire it any way you like.");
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
      cables.forEach(function (c) { c.path.setAttribute("d", cablePath(c, ts)); });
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
