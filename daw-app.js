/* IP Studio DAW — Phase 1 browser studio.
   WebAudio multitrack: import, mic record, drag/trim clips, per-track
   IP-style FX (EQ / comp / reverb / delay / de-ess lite), presets,
   WAV mixdown export. Projects save to localStorage, audio to IndexedDB.
   The FX are web recreations of the IP suite concepts — browsers cannot
   host VST3 plugins. No pitch/tune in Phase 1 (see DAW-PHASE1.md). */
(function(){
'use strict';
var $ = function(s, el){ return (el || document).querySelector(s); };
var $$ = function(s, el){ return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
var LEADS = 'https://ip-studio-unlock.ipstudionc.workers.dev';
var LS_KEY = 'ipdaw_project_v1';
var COLORS = ['#e8323e', '#2f7bff', '#d8a93c', '#8b5cf6', '#22b573', '#ff7a45'];

/* ---------------- state ---------------- */
var idSeq = 0;
function uid(p){ return (p || 'x') + (++idSeq).toString(36) + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
function defaultFx(){ return { eqLow: 0, eqMid: 0, eqHigh: 0, compOn: true, compAmt: 0.35, revOn: false, revAmt: 0.2, dlyOn: false, dlyAmt: 0.15, dlyTime: 0.28, deessOn: false, deessAmt: 0.3 }; }
var PRESETS = {
  flat:        { label: 'Flat / Custom', fx: { eqLow: 0, eqMid: 0, eqHigh: 0, compOn: false, compAmt: 0.3, revOn: false, revAmt: 0.2, dlyOn: false, dlyAmt: 0.15, dlyTime: 0.28, deessOn: false, deessAmt: 0.3 } },
  vocal:       { label: 'IP Vocal Chain', fx: { eqLow: -2, eqMid: 1, eqHigh: 3, compOn: true, compAmt: 0.5, revOn: true, revAmt: 0.25, dlyOn: true, dlyAmt: 0.12, dlyTime: 0.28, deessOn: true, deessAmt: 0.4 } },
  drums:       { label: 'IP Drums Chain', fx: { eqLow: 3, eqMid: -1, eqHigh: 2, compOn: true, compAmt: 0.65, revOn: true, revAmt: 0.1, dlyOn: false, dlyAmt: 0.15, dlyTime: 0.28, deessOn: false, deessAmt: 0.3 } },
  instruments: { label: 'IP Instruments Chain', fx: { eqLow: 1, eqMid: 0, eqHigh: 1, compOn: true, compAmt: 0.35, revOn: true, revAmt: 0.3, dlyOn: false, dlyAmt: 0.15, dlyTime: 0.28, deessOn: false, deessAmt: 0.3 } }
};
function makeTrack(name, presetKey){
  var t = { id: uid('t'), name: name || 'Track', color: COLORS[project.tracks.length % COLORS.length],
    volume: 0.85, pan: 0, mute: false, solo: false, arm: false, preset: presetKey || 'flat', clips: [] };
  t.fx = JSON.parse(JSON.stringify((PRESETS[t.preset] || PRESETS.flat).fx));
  return t;
}
function defaultProject(){ return { name: 'Untitled Session', bpm: 100, tracks: [] }; }
var project = defaultProject();
var buffers = {};        // bufferKey -> AudioBuffer
var missingAudio = {};   // bufferKey -> true when stored audio could not be loaded
var selectedTrackId = null;
var pxPerSec = 46;
var pos = 0;             // playhead position, seconds (when stopped)
var loopOn = false;

/* ---------------- tiny toast ---------------- */
function toast(msg){
  var t = $('#daw-toast');
  if (!t){ t = document.createElement('div'); t.id = 'daw-toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(function(){ t.classList.remove('show'); }, 3400);
}

/* ---------------- IndexedDB (audio blobs) ---------------- */
var idb = {
  db: null,
  open: function(){
    var self = this;
    if (self.db) return Promise.resolve(self.db);
    return new Promise(function(res, rej){
      var rq = indexedDB.open('ipdaw', 1);
      rq.onupgradeneeded = function(){ rq.result.createObjectStore('audio'); };
      rq.onsuccess = function(){ self.db = rq.result; res(self.db); };
      rq.onerror = function(){ rej(rq.error); };
    });
  },
  put: function(key, blob){
    return this.open().then(function(db){
      return new Promise(function(res, rej){
        var tx = db.transaction('audio', 'readwrite');
        tx.objectStore('audio').put(blob, key);
        tx.oncomplete = res; tx.onerror = function(){ rej(tx.error); };
      });
    });
  },
  get: function(key){
    return this.open().then(function(db){
      return new Promise(function(res, rej){
        var rq = db.transaction('audio').objectStore('audio').get(key);
        rq.onsuccess = function(){ res(rq.result || null); };
        rq.onerror = function(){ rej(rq.error); };
      });
    });
  },
  del: function(key){
    return this.open().then(function(db){
      return new Promise(function(res){
        var tx = db.transaction('audio', 'readwrite');
        tx.objectStore('audio').delete(key);
        tx.oncomplete = res; tx.onerror = res;
      });
    }).catch(function(){});
  }
};

/* ---------------- persistence ---------------- */
var saveTimer = null;
function saveProject(immediate){
  var run = function(){
    try { localStorage.setItem(LS_KEY, JSON.stringify(project)); flashSaved(); } catch(e){}
  };
  if (immediate){ run(); return; }
  clearTimeout(saveTimer); saveTimer = setTimeout(run, 500);
}
function flashSaved(){ var el = $('#save-state'); if (el){ el.textContent = 'Saved ' + new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); } }
function loadProject(){
  var raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch(e){}
  if (!raw) return Promise.resolve(false);
  try { project = JSON.parse(raw); } catch(e){ return Promise.resolve(false); }
  if (!project.tracks) project = defaultProject();
  var keys = {};
  project.tracks.forEach(function(t){ t.clips.forEach(function(c){ keys[c.bufferKey] = true; }); });
  var jobs = Object.keys(keys).map(function(k){
    return idb.get(k).then(function(blob){
      if (!blob){ missingAudio[k] = true; return; }
      return decodeBlob(blob).then(function(buf){ buffers[k] = buf; }).catch(function(){ missingAudio[k] = true; });
    }).catch(function(){ missingAudio[k] = true; });
  });
  return Promise.all(jobs).then(function(){ return true; });
}
function decodeBlob(blob){
  ensureCtx();
  return blob.arrayBuffer().then(function(ab){ return AC.decodeAudioData(ab); });
}

/* ---------------- audio engine ---------------- */
var AC = null, master = null, masterAnalyser = null, impulseBuf = null;
var trackNodes = {};     // trackId -> chain nodes (live ctx)
var activeSources = [];
var playing = false, playStartCtx = 0, playStartPos = 0, rafId = null;

function ensureCtx(){
  if (AC) return AC;
  var Ctor = window.AudioContext || window.webkitAudioContext;
  AC = new Ctor();
  master = AC.createGain(); master.gain.value = 0.9;
  var glue = AC.createDynamicsCompressor();          // gentle master glue / safety ceiling
  glue.threshold.value = -8; glue.ratio.value = 12; glue.attack.value = 0.003; glue.release.value = 0.24;
  masterAnalyser = AC.createAnalyser(); masterAnalyser.fftSize = 256;
  master.connect(glue); glue.connect(masterAnalyser); masterAnalyser.connect(AC.destination);
  return AC;
}
function makeImpulse(ctx, seconds, decay){
  var rate = ctx.sampleRate, len = Math.floor(rate * seconds);
  var buf = ctx.createBuffer(2, len, rate);
  for (var ch = 0; ch < 2; ch++){
    var d = buf.getChannelData(ch);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}
function buildChain(ctx, fx){
  var n = {};
  n.input = ctx.createGain();
  n.eqLow = ctx.createBiquadFilter(); n.eqLow.type = 'lowshelf'; n.eqLow.frequency.value = 160;
  n.eqMid = ctx.createBiquadFilter(); n.eqMid.type = 'peaking'; n.eqMid.frequency.value = 1000; n.eqMid.Q.value = 0.9;
  n.eqHigh = ctx.createBiquadFilter(); n.eqHigh.type = 'highshelf'; n.eqHigh.frequency.value = 5200;
  n.deess = ctx.createBiquadFilter(); n.deess.type = 'peaking'; n.deess.frequency.value = 6200; n.deess.Q.value = 1.1;
  n.comp = ctx.createDynamicsCompressor(); n.comp.attack.value = 0.004; n.comp.release.value = 0.24; n.comp.knee.value = 18;
  n.dry = ctx.createGain();
  n.revSend = ctx.createGain(); n.verb = ctx.createConvolver();
  n.verb.buffer = (ctx === AC && impulseBuf) ? impulseBuf : makeImpulse(ctx, 2.2, 2.6);
  n.revRet = ctx.createGain(); n.revRet.gain.value = 0.9;
  n.dlySend = ctx.createGain(); n.dly = ctx.createDelay(2); n.dlyFb = ctx.createGain(); n.dlyFb.gain.value = 0.34; n.dlyWet = ctx.createGain(); n.dlyWet.gain.value = 0.8;
  n.out = ctx.createGain(); n.pan = (ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain());
  n.input.connect(n.eqLow); n.eqLow.connect(n.eqMid); n.eqMid.connect(n.eqHigh); n.eqHigh.connect(n.deess); n.deess.connect(n.comp);
  n.comp.connect(n.dry); n.dry.connect(n.out);
  n.comp.connect(n.revSend); n.revSend.connect(n.verb); n.verb.connect(n.revRet); n.revRet.connect(n.out);
  n.comp.connect(n.dlySend); n.dlySend.connect(n.dly); n.dly.connect(n.dlyFb); n.dlyFb.connect(n.dly); n.dly.connect(n.dlyWet); n.dlyWet.connect(n.out);
  applyFxToNodes(n, fx);
  return n;
}
function applyFxToNodes(n, fx){
  n.eqLow.gain.value = fx.eqLow; n.eqMid.gain.value = fx.eqMid; n.eqHigh.gain.value = fx.eqHigh;
  n.deess.gain.value = fx.deessOn ? -fx.deessAmt * 11 : 0;
  if (fx.compOn){ n.comp.threshold.value = -12 - fx.compAmt * 18; n.comp.ratio.value = 2 + fx.compAmt * 6; }
  else { n.comp.threshold.value = 0; n.comp.ratio.value = 1; }
  n.revSend.gain.value = fx.revOn ? fx.revAmt * 0.9 : 0;
  n.dly.delayTime.value = fx.dlyTime;
  n.dlySend.gain.value = fx.dlyOn ? fx.dlyAmt : 0;
}
function getTrackNodes(track){
  ensureCtx();
  if (!impulseBuf) impulseBuf = makeImpulse(AC, 2.2, 2.6);
  if (!trackNodes[track.id]){
    var n = buildChain(AC, track.fx);
    n.out.connect(n.pan); n.pan.connect(master);
    trackNodes[track.id] = n;
  }
  syncTrackMix(track);
  return trackNodes[track.id];
}
function syncTrackMix(track){
  var n = trackNodes[track.id]; if (!n) return;
  n.out.gain.value = track.mute ? 0 : track.volume;
  if (n.pan.pan) n.pan.pan.value = track.pan;
  applyFxToNodes(n, track.fx);
}
function anySolo(){ return project.tracks.some(function(t){ return t.solo; }); }
function audible(track){
  if (track.mute) return false;
  if (anySolo() && !track.solo) return false;
  return true;
}
function projectLength(){
  var L = 0;
  project.tracks.forEach(function(t){ t.clips.forEach(function(c){ L = Math.max(L, c.start + c.duration); }); });
  return L;
}
function currentPos(){
  if (!playing) return pos;
  return playStartPos + (AC.currentTime - playStartCtx);
}
function stopSources(){
  activeSources.forEach(function(s){ try { s.stop(); } catch(e){} try { s.disconnect(); } catch(e){} });
  activeSources = [];
}
function startPlayback(from){
  ensureCtx();
  if (AC.state === 'suspended') AC.resume();
  stopSources();
  var len = projectLength();
  if (len <= 0){ toast('Add or record audio first.'); return; }
  if (from >= len) from = 0;
  var now = AC.currentTime + 0.07;
  playStartCtx = now; playStartPos = from; playing = true;
  project.tracks.forEach(function(t){
    if (!audible(t)) return;
    var nodes = getTrackNodes(t);
    t.clips.forEach(function(c){
      var buf = buffers[c.bufferKey]; if (!buf) return;
      var clipEnd = c.start + Math.min(c.duration, Math.max(0, buf.duration - c.offset));
      if (clipEnd <= from) return;
      var src = AC.createBufferSource(); src.buffer = buf; src.connect(nodes.input);
      var when = now + Math.max(0, c.start - from);
      var off = c.offset + Math.max(0, from - c.start);
      var dur = clipEnd - Math.max(from, c.start);
      try { src.start(when, off, dur); } catch(e){ return; }
      activeSources.push(src);
    });
  });
  updateTransport();
  cancelAnimationFrame(rafId);
  var tick = function(){
    if (!playing) return;
    var p = currentPos(), L = projectLength();
    drawPlayhead(p); drawMeter();
    if (p >= L){
      if (loopOn){ startPlayback(0); return; }
      stopPlayback(); pos = 0; drawPlayhead(0); return;
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}
function stopPlayback(){
  if (playing) pos = Math.min(currentPos(), projectLength());
  playing = false; stopSources();
  cancelAnimationFrame(rafId);
  updateTransport(); drawPlayhead(pos); drawMeter(0);
}
function drawMeter(force){
  var bar = $('#master-meter-fill'); if (!bar || !masterAnalyser) return;
  if (typeof force === 'number'){ bar.style.width = '0%'; return; }
  var data = new Uint8Array(masterAnalyser.frequencyBinCount);
  masterAnalyser.getByteTimeDomainData(data);
  var peak = 0;
  for (var i = 0; i < data.length; i++){ var v = Math.abs(data[i] - 128) / 128; if (v > peak) peak = v; }
  bar.style.width = Math.min(100, Math.round(peak * 130)) + '%';
}

/* ---------------- recording ---------------- */
var recording = null;
function armedTrack(){
  var t = project.tracks.filter(function(x){ return x.arm; })[0];
  return t || getTrack(selectedTrackId) || project.tracks[0] || null;
}
function getTrack(id){ return project.tracks.filter(function(t){ return t.id === id; })[0] || null; }
async function toggleRecord(){
  if (recording){ finishRecord(); return; }
  var track = armedTrack();
  if (!track){ toast('Add a track first.'); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined'){
    toast('Mic recording needs a secure (https) page and a modern browser.'); return;
  }
  var stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch(e){ toast('Mic blocked — allow microphone access for this site, then hit Record again.'); return; }
  ensureCtx(); if (AC.state === 'suspended') AC.resume();
  var rec = { trackId: track.id, stream: stream, chunks: [], startPos: pos, mr: null, monitorSrc: null, monitorGain: null };
  if ($('#mon-toggle') && $('#mon-toggle').checked){
    rec.monitorSrc = AC.createMediaStreamSource(stream);
    rec.monitorGain = AC.createGain(); rec.monitorGain.gain.value = 0.7;
    rec.monitorSrc.connect(rec.monitorGain); rec.monitorGain.connect(master);
  }
  try { rec.mr = new MediaRecorder(stream); }
  catch(e){ stream.getTracks().forEach(function(x){ x.stop(); }); toast('MediaRecorder is not available in this browser.'); return; }
  rec.mr.ondataavailable = function(ev){ if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
  rec.mr.onstop = function(){ saveTake(rec); };
  recording = rec;
  if (projectLength() > 0) startPlayback(pos);
  rec.mr.start(250);
  document.body.classList.add('is-recording');
  updateTransport();
  toast('Recording on "' + track.name + '" — use headphones to avoid feedback.');
}
function finishRecord(){
  if (!recording) return;
  var rec = recording; recording = null;
  document.body.classList.remove('is-recording');
  stopPlayback();
  try { rec.mr.stop(); } catch(e){ saveTake(rec); }
  rec.stream.getTracks().forEach(function(x){ x.stop(); });
  if (rec.monitorSrc){ try { rec.monitorSrc.disconnect(); rec.monitorGain.disconnect(); } catch(e){} }
  updateTransport();
}
function saveTake(rec){
  var track = getTrack(rec.trackId); if (!track) return;
  var blob = new Blob(rec.chunks, { type: rec.mr.mimeType || 'audio/webm' });
  var key = uid('buf');
  idb.put(key, blob).catch(function(){});
  decodeBlob(blob).then(function(buf){
    buffers[key] = buf;
    var n = track.clips.filter(function(c){ return /^Take/.test(c.name); }).length + 1;
    track.clips.push({ id: uid('c'), name: 'Take ' + n, bufferKey: key, start: Math.max(0, rec.startPos), offset: 0, duration: buf.duration });
    saveProject(); renderAll();
    toast('Take saved on "' + track.name + '".');
  }).catch(function(){ toast('Recorded audio could not be decoded in this browser.'); });
}

/* ---------------- import + demo ---------------- */
function importFiles(files, track){
  if (!files || !files.length) return;
  if (!track) track = getTrack(selectedTrackId) || project.tracks[0];
  if (!track){ track = addTrack(); }
  var chain = Promise.resolve();
  Array.prototype.forEach.call(files, function(file){
    chain = chain.then(function(){
      var key = uid('buf');
      idb.put(key, file).catch(function(){});
      return file.arrayBuffer().then(function(ab){
        ensureCtx();
        return AC.decodeAudioData(ab).then(function(buf){
          buffers[key] = buf;
          var end = track.clips.reduce(function(m, c){ return Math.max(m, c.start + c.duration); }, 0);
          track.clips.push({ id: uid('c'), name: file.name.replace(/\.[^.]+$/, ''), bufferKey: key, start: end, offset: 0, duration: buf.duration });
        });
      }).catch(function(){ toast('Could not read "' + file.name + '" — unsupported audio format.'); });
    });
  });
  chain.then(function(){ saveProject(); renderAll(); toast('Imported into "' + track.name + '".'); });
}
function makeDemoBeat(){
  ensureCtx();
  var bpm = project.bpm || 100, spb = 60 / bpm, bars = 4, dur = spb * 4 * bars, sr = AC.sampleRate;
  var off = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  var noiseBuf = off.createBuffer(1, sr, sr), nd = noiseBuf.getChannelData(0);
  for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  function env(g, t, a, peak, d){ g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.001, t + a + d); }
  function kick(t){ var o = off.createOscillator(), g = off.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.11); env(g, t, 0.002, 0.95, 0.24); o.connect(g); g.connect(off.destination); o.start(t); o.stop(t + 0.3); }
  function hat(t, open){ var s = off.createBufferSource(); s.buffer = noiseBuf; var f = off.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500; var g = off.createGain(); env(g, t, 0.001, open ? 0.22 : 0.3, open ? 0.28 : 0.05); s.connect(f); f.connect(g); g.connect(off.destination); s.start(t); s.stop(t + 0.35); }
  function snare(t){ var s = off.createBufferSource(); s.buffer = noiseBuf; var f = off.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8; var g = off.createGain(); env(g, t, 0.001, 0.55, 0.16); s.connect(f); f.connect(g); g.connect(off.destination); s.start(t); s.stop(t + 0.2); }
  function bass(t, freq, len){ var o = off.createOscillator(), g = off.createGain(); o.type = 'triangle'; o.frequency.value = freq; env(g, t, 0.005, 0.32, len); o.connect(g); g.connect(off.destination); o.start(t); o.stop(t + len + 0.05); }
  var roots = [55, 55, 65.41, 49]; // A1 A1 C2 G1
  for (var bar = 0; bar < bars; bar++){
    for (var b = 0; b < 4; b++){
      var t = (bar * 4 + b) * spb;
      kick(t); if (b === 2) kick(t + spb / 2);
      if (b === 1 || b === 3) snare(t);
      for (var h = 0; h < 4; h++) hat(t + h * spb / 4, h === 3 && b === 3);
      if (b === 0 || b === 2) bass(t, roots[bar], spb * 0.9);
    }
  }
  return off.startRendering().then(function(buf){
    var key = uid('buf');
    buffers[key] = buf;
    idb.put(key, bufferToWavBlob(buf)).catch(function(){});
    var track = getTrack(selectedTrackId) || project.tracks[0] || addTrack('Beat', 'drums');
    var end = track.clips.reduce(function(m, c){ return Math.max(m, c.start + c.duration); }, 0);
    track.clips.push({ id: uid('c'), name: 'Demo Beat ' + bpm + ' BPM', bufferKey: key, start: end, offset: 0, duration: buf.duration });
    saveProject(); renderAll();
    toast('Demo beat dropped on "' + track.name + '". Hit Play.');
  });
}
function bufferToWavBlob(buf){ return new Blob([encodeWav(buf)], { type: 'audio/wav' }); }
function encodeWav(buf){
  var nCh = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate, len = buf.length;
  var bytes = 44 + len * nCh * 2, ab = new ArrayBuffer(bytes), v = new DataView(ab);
  function ws(off, s){ for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
  ws(0, 'RIFF'); v.setUint32(4, bytes - 8, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * nCh * 2, true); v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
  ws(36, 'data'); v.setUint32(40, len * nCh * 2, true);
  var chans = [];
  for (var c = 0; c < nCh; c++) chans.push(buf.getChannelData(c));
  var off = 44;
  for (var i = 0; i < len; i++){
    for (var ch = 0; ch < nCh; ch++){
      var s = Math.max(-1, Math.min(1, chans[ch][i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true); off += 2;
    }
  }
  return ab;
}
function exportMix(){
  var len = projectLength();
  if (!len){ toast('Nothing to export yet.'); return; }
  toast('Rendering mixdown…');
  var sr = 44100, off = new OfflineAudioContext(2, Math.ceil(len * sr), sr);
  var mGain = off.createGain(); mGain.gain.value = master ? master.gain.value : 0.9; mGain.connect(off.destination);
  project.tracks.forEach(function(t){
    if (!audible(t)) return;
    var n = buildChain(off, t.fx);
    n.out.gain.value = t.volume;
    if (n.pan.pan) n.pan.pan.value = t.pan;
    n.out.connect(n.pan); n.pan.connect(mGain);
    t.clips.forEach(function(c){
      var buf = buffers[c.bufferKey]; if (!buf) return;
      var src = off.createBufferSource(); src.buffer = buf; src.connect(n.input);
      var dur = Math.min(c.duration, Math.max(0, buf.duration - c.offset));
      if (dur > 0) src.start(c.start, c.offset, dur);
    });
  });
  off.startRendering().then(function(rendered){
    var blob = bufferToWavBlob(rendered);
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (project.name || 'IP Studio DAW').replace(/[^\w\- ]+/g, '').trim() + ' — mixdown.wav';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 4000);
    toast('Mixdown exported as WAV.');
  }).catch(function(){ toast('Export failed in this browser.'); });
}

/* ---------------- UI: tracks + timeline ---------------- */
function fmtTime(s){
  s = Math.max(0, s || 0);
  var m = Math.floor(s / 60), sec = s - m * 60;
  return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
}
function addTrack(name, presetKey){
  var t = makeTrack(name || ('Track ' + (project.tracks.length + 1)), presetKey);
  project.tracks.push(t);
  selectedTrackId = t.id;
  saveProject(); renderAll();
  return t;
}
function deleteTrack(id){
  var t = getTrack(id); if (!t) return;
  t.clips.forEach(function(c){ /* keep shared audio blobs; orphan blobs are harmless */ });
  if (trackNodes[id]){ try { trackNodes[id].pan.disconnect(); } catch(e){} delete trackNodes[id]; }
  project.tracks = project.tracks.filter(function(x){ return x.id !== id; });
  if (selectedTrackId === id) selectedTrackId = project.tracks.length ? project.tracks[0].id : null;
  saveProject(); renderAll();
}
function deleteClip(track, clipId){
  track.clips = track.clips.filter(function(c){ return c.id !== clipId; });
  saveProject(); renderAll();
}
function timelineWidth(){
  var L = projectLength();
  return Math.max($('#tl-scroll').clientWidth - 2, (L + 12) * pxPerSec);
}
function renderAll(){
  renderTracks();
  renderFxPanel();
  updateTransport();
}
function renderTracks(){
  var host = $('#tracks'); host.innerHTML = '';
  var W = timelineWidth();
  project.tracks.forEach(function(t){ host.appendChild(trackEl(t, W)); });
  var ph = $('#playhead'); if (ph) ph.style.height = host.offsetHeight + 34 + 'px';
  drawPlayhead(currentPos());
  var empty = $('#tl-empty');
  if (empty) empty.style.display = project.tracks.length ? 'none' : 'block';
}
function trackEl(t, W){
  var wrap = document.createElement('div');
  wrap.className = 'trk' + (t.id === selectedTrackId ? ' sel' : '');
  wrap.dataset.id = t.id;
  var presetOpts = Object.keys(PRESETS).map(function(k){
    return '<option value="' + k + '"' + (t.preset === k ? ' selected' : '') + '>' + PRESETS[k].label + '</option>';
  }).join('');
  wrap.innerHTML =
    '<div class="trk-head">' +
      '<button class="trk-color" style="background:' + t.color + '" title="Select track"></button>' +
      '<input class="trk-name" value="' + escapeHtml(t.name) + '" maxlength="40" aria-label="Track name">' +
      '<select class="trk-preset" aria-label="Chain preset">' + presetOpts + '</select>' +
      '<div class="trk-btns">' +
        '<button class="tbtn arm' + (t.arm ? ' on' : '') + '" title="Arm for recording">●</button>' +
        '<button class="tbtn mute' + (t.mute ? ' on' : '') + '" title="Mute">M</button>' +
        '<button class="tbtn solo' + (t.solo ? ' on' : '') + '" title="Solo">S</button>' +
        '<button class="tbtn fxbtn" title="Effects">FX</button>' +
        '<button class="tbtn imp" title="Import audio to this track">Import</button>' +
        '<button class="tbtn del" title="Delete track">✕</button>' +
      '</div>' +
      '<label class="mini">Vol <input type="range" class="trk-vol" min="0" max="100" value="' + Math.round(t.volume / 1.25 * 100) + '"></label>' +
      '<label class="mini">Pan <input type="range" class="trk-pan" min="-50" max="50" value="' + Math.round(t.pan * 50) + '"></label>' +
    '</div>' +
    '<div class="lane" style="width:' + W + 'px"></div>';
  var lane = $('.lane', wrap);
  t.clips.forEach(function(c){ lane.appendChild(clipEl(t, c)); });
  // wiring
  $('.trk-color', wrap).addEventListener('click', function(){ selectTrack(t.id); });
  $('.trk-name', wrap).addEventListener('change', function(e){ t.name = e.target.value || t.name; saveProject(); });
  $('.trk-preset', wrap).addEventListener('change', function(e){
    t.preset = e.target.value;
    t.fx = JSON.parse(JSON.stringify(PRESETS[t.preset].fx));
    if (trackNodes[t.id]) applyFxToNodes(trackNodes[t.id], t.fx);
    saveProject(); renderFxPanel();
    toast(t.name + ' → ' + PRESETS[t.preset].label);
  });
  $('.arm', wrap).addEventListener('click', function(){
    project.tracks.forEach(function(x){ x.arm = false; });
    t.arm = true; selectTrack(t.id); saveProject(); renderTracks();
  });
  $('.mute', wrap).addEventListener('click', function(){ t.mute = !t.mute; syncTrackMix(t); saveProject(); renderTracks(); });
  $('.solo', wrap).addEventListener('click', function(){ t.solo = !t.solo; saveProject(); renderTracks(); });
  $('.fxbtn', wrap).addEventListener('click', function(){ selectTrack(t.id); var p = $('#fx-panel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  $('.imp', wrap).addEventListener('click', function(){ pickFiles(t); });
  $('.del', wrap).addEventListener('click', function(){ if (confirm('Delete track "' + t.name + '" and its clips?')) deleteTrack(t.id); });
  $('.trk-vol', wrap).addEventListener('input', function(e){ t.volume = Number(e.target.value) / 100 * 1.25; syncTrackMix(t); saveProject(); });
  $('.trk-pan', wrap).addEventListener('input', function(e){ t.pan = Number(e.target.value) / 50; syncTrackMix(t); saveProject(); });
  lane.addEventListener('pointerdown', function(e){
    if (e.target === lane){ selectTrack(t.id); seekFromEvent(e, lane); }
  });
  return wrap;
}
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function selectTrack(id){ selectedTrackId = id; $$('.trk').forEach(function(el){ el.classList.toggle('sel', el.dataset.id === id); }); renderFxPanel(); }
function clipEl(t, c){
  var el = document.createElement('div');
  el.className = 'clip' + (missingAudio[c.bufferKey] ? ' missing' : '');
  el.style.left = (c.start * pxPerSec) + 'px';
  el.style.width = Math.max(14, c.duration * pxPerSec) + 'px';
  el.style.borderColor = t.color;
  el.innerHTML = '<div class="clip-hd"><span class="clip-name">' + escapeHtml(c.name) + (missingAudio[c.bufferKey] ? ' (audio missing)' : '') + '</span>' +
    '<button class="clip-x" title="Delete clip">✕</button></div>' +
    '<canvas class="clip-wave"></canvas><div class="trim trim-l"></div><div class="trim trim-r"></div>';
  var cv = $('.clip-wave', el);
  requestAnimationFrame(function(){ drawWave(cv, c); });
  $('.clip-x', el).addEventListener('click', function(e){ e.stopPropagation(); deleteClip(t, c.id); });
  attachClipDrag(el, t, c);
  return el;
}
function drawWave(cv, c){
  var buf = buffers[c.bufferKey]; if (!buf || !cv.clientWidth) return;
  var w = cv.clientWidth, h = cv.clientHeight;
  var dpr = window.devicePixelRatio || 1;
  cv.width = w * dpr; cv.height = h * dpr;
  var ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(238,240,248,.85)';
  var data = buf.getChannelData(0);
  var startSamp = Math.floor(c.offset * buf.sampleRate);
  var durSamp = Math.floor(Math.min(c.duration, buf.duration - c.offset) * buf.sampleRate);
  var per = Math.max(1, Math.floor(durSamp / w));
  for (var x = 0; x < w; x++){
    var s0 = startSamp + x * per, mn = 1, mx = -1;
    for (var i = 0; i < per; i += Math.max(1, Math.floor(per / 24))){
      var v = data[s0 + i] || 0;
      if (v < mn) mn = v; if (v > mx) mx = v;
    }
    var y1 = (1 - mx) * h / 2, y2 = (1 - mn) * h / 2;
    ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
}
function attachClipDrag(el, t, c){
  el.addEventListener('pointerdown', function(e){
    if (e.target.classList.contains('clip-x')) return;
    e.preventDefault(); e.stopPropagation();
    selectTrack(t.id);
    var buf = buffers[c.bufferKey];
    var mode = e.target.classList.contains('trim-l') ? 'l' : e.target.classList.contains('trim-r') ? 'r' : 'move';
    var x0 = e.clientX, s0 = { start: c.start, offset: c.offset, duration: c.duration };
    try { el.setPointerCapture(e.pointerId); } catch(err){}
    function mv(ev){
      var d = (ev.clientX - x0) / pxPerSec;
      if (mode === 'move'){
        c.start = Math.max(0, s0.start + d);
      } else if (mode === 'l'){
        var ns = Math.max(0, s0.start + d);
        var no = s0.offset + (ns - s0.start);
        if (buf && no > buf.duration - 0.1) return;
        var nd = s0.duration - (ns - s0.start);
        if (nd < 0.1 || no < 0) return;
        c.start = ns; c.offset = no; c.duration = nd;
      } else {
        var maxD = buf ? buf.duration - s0.offset : s0.duration + d;
        c.duration = Math.max(0.1, Math.min(maxD, s0.duration + d));
      }
      el.style.left = (c.start * pxPerSec) + 'px';
      el.style.width = Math.max(14, c.duration * pxPerSec) + 'px';
    }
    function up(){
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      saveProject(); renderTracks();
    }
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
}
function seekFromEvent(e, lane){
  var r = lane.getBoundingClientRect();
  pos = Math.max(0, (e.clientX - r.left) / pxPerSec);
  if (playing) startPlayback(pos); else drawPlayhead(pos);
  updateTransport();
}
function drawPlayhead(p){
  var ph = $('#playhead'); if (ph) ph.style.transform = 'translateX(' + (p * pxPerSec) + 'px)';
  var td = $('#time-display'); if (td) td.textContent = fmtTime(p) + ' / ' + fmtTime(projectLength());
}

/* ---------------- FX panel ---------------- */
function renderFxPanel(){
  var panel = $('#fx-panel'); if (!panel) return;
  var t = getTrack(selectedTrackId);
  if (!t){ panel.innerHTML = '<p class="sub">Select a track to open its IP chain.</p>'; return; }
  var fx = t.fx;
  function slider(key, label, min, max, step, val, unit){
    return '<label class="fxctl"><span>' + label + ' <b class="fxval" data-val="' + key + '">' + val + (unit || '') + '</b></span>' +
      '<input type="range" data-fx="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></label>';
  }
  function toggle(key, label, on){
    return '<label class="fxctl tog"><span>' + label + '</span><button type="button" class="tbtn fx-tog' + (on ? ' on' : '') + '" data-fxtog="' + key + '">' + (on ? 'ON' : 'OFF') + '</button></label>';
  }
  panel.innerHTML =
    '<div class="fx-grid">' +
    '<div class="fx-mod"><h4>IP-EQ · 3-Band</h4>' +
      slider('eqLow', 'Low', -15, 15, 0.5, fx.eqLow, ' dB') + slider('eqMid', 'Mid', -15, 15, 0.5, fx.eqMid, ' dB') + slider('eqHigh', 'High', -15, 15, 0.5, fx.eqHigh, ' dB') + '</div>' +
    '<div class="fx-mod"><h4>IP-Comp</h4>' + toggle('compOn', 'Compressor', fx.compOn) + slider('compAmt', 'Amount', 0, 100, 1, Math.round(fx.compAmt * 100), '%') + '</div>' +
    '<div class="fx-mod"><h4>IP-Space · Reverb</h4>' + toggle('revOn', 'Reverb', fx.revOn) + slider('revAmt', 'Amount', 0, 100, 1, Math.round(fx.revAmt * 100), '%') + '</div>' +
    '<div class="fx-mod"><h4>IP-Echo · Delay</h4>' + toggle('dlyOn', 'Delay', fx.dlyOn) + slider('dlyAmt', 'Amount', 0, 100, 1, Math.round(fx.dlyAmt * 100), '%') + slider('dlyTime', 'Time', 5, 100, 1, Math.round(fx.dlyTime * 100), '0ms') + '</div>' +
    '<div class="fx-mod"><h4>IP-De-Ess · Lite</h4>' + toggle('deessOn', 'De-Esser', fx.deessOn) + slider('deessAmt', 'Amount', 0, 100, 1, Math.round(fx.deessAmt * 100), '%') + '</div>' +
    '</div>' +
    '<p class="fx-note">Chain for <b>' + escapeHtml(t.name) + '</b> · preset: ' + (PRESETS[t.preset] ? PRESETS[t.preset].label : 'Custom') + '. Web recreations of the IP suite, tuned for the browser.</p>';
  $$('input[data-fx]', panel).forEach(function(inp){
    inp.addEventListener('input', function(){
      var k = inp.getAttribute('data-fx'), v = Number(inp.value);
      if (k === 'eqLow' || k === 'eqMid' || k === 'eqHigh') fx[k] = v;
      else if (k === 'dlyTime') fx.dlyTime = v / 100;
      else fx[k] = v / 100;
      var lbl = panel.querySelector('[data-val="' + k + '"]');
      if (lbl) lbl.textContent = inp.value + (k.indexOf('eq') === 0 ? ' dB' : (k === 'dlyTime' ? '0ms' : '%'));
      if (trackNodes[t.id]) applyFxToNodes(trackNodes[t.id], fx);
      saveProject();
    });
  });
  $$('[data-fxtog]', panel).forEach(function(b){
    b.addEventListener('click', function(){
      var k = b.getAttribute('data-fxtog');
      fx[k] = !fx[k];
      if (trackNodes[t.id]) applyFxToNodes(trackNodes[t.id], fx);
      saveProject(); renderFxPanel();
    });
  });
}

/* ---------------- transport / global wiring ---------------- */
function updateTransport(){
  var pb = $('#btn-play'); if (pb) pb.textContent = playing ? '❚❚ Pause' : '▶ Play';
  var rb = $('#btn-rec'); if (rb) rb.classList.toggle('rec-on', !!recording);
  var td = $('#time-display'); if (td && !playing) td.textContent = fmtTime(pos) + ' / ' + fmtTime(projectLength());
}
var fileTarget = null;
function pickFiles(track){
  fileTarget = track || null;
  var inp = $('#file-input'); inp.value = ''; inp.click();
}
function renderRuler(){
  var ruler = $('#ruler'); if (!ruler) return;
  var W = timelineWidth();
  ruler.style.width = W + 'px';
  var secs = Math.ceil(W / pxPerSec), html = '';
  for (var s = 0; s <= secs; s++) html += '<span class="tick" style="left:' + (s * pxPerSec) + 'px">' + s + 's</span>';
  ruler.innerHTML = html;
  var inner = $('#tl-inner'); if (inner) inner.style.width = W + 'px';
}
function refreshTimeline(){ renderRuler(); renderTracks(); }
function bindUi(){
  $('#btn-play').addEventListener('click', function(){ if (playing) stopPlayback(); else startPlayback(pos); });
  $('#btn-stop').addEventListener('click', function(){ stopPlayback(); pos = 0; drawPlayhead(0); updateTransport(); });
  $('#btn-rec').addEventListener('click', toggleRecord);
  $('#btn-loop').addEventListener('click', function(){ loopOn = !loopOn; this.classList.toggle('on', loopOn); });
  $('#btn-add-track').addEventListener('click', function(){ addTrack(); });
  $('#btn-import').addEventListener('click', function(){ pickFiles(getTrack(selectedTrackId)); });
  $('#btn-demo').addEventListener('click', function(){ makeDemoBeat().catch(function(){ toast('Demo beat failed in this browser.'); }); });
  $('#btn-export').addEventListener('click', exportMix);
  $('#btn-new').addEventListener('click', function(){
    if (!confirm('Start a new session? This clears the current project on this device.')) return;
    stopPlayback();
    project = defaultProject(); selectedTrackId = null; pos = 0;
    buffers = {}; missingAudio = {}; trackNodes = {};
    try { localStorage.removeItem(LS_KEY); } catch(e){}
    addTrack('Beat', 'drums'); addTrack('Vocals', 'vocal');
    saveProject(true); refreshTimeline(); renderFxPanel();
  });
  $('#file-input').addEventListener('change', function(e){ importFiles(e.target.files, fileTarget); fileTarget = null; });
  $('#zoom').addEventListener('input', function(e){ pxPerSec = Number(e.target.value); refreshTimeline(); });
  $('#proj-name').addEventListener('change', function(e){ project.name = e.target.value || 'Untitled Session'; saveProject(); });
  $('#bpm').addEventListener('change', function(e){ project.bpm = Math.max(40, Math.min(240, Number(e.target.value) || 100)); e.target.value = project.bpm; saveProject(); });
  $('#master-vol').addEventListener('input', function(e){ ensureCtx(); master.gain.value = Number(e.target.value) / 100; });
  $('#ruler').addEventListener('pointerdown', function(e){
    var r = e.currentTarget.getBoundingClientRect();
    pos = Math.max(0, (e.clientX - r.left) / pxPerSec);
    if (playing) startPlayback(pos); else { drawPlayhead(pos); updateTransport(); }
  });
  var sc = $('#tl-scroll');
  if (sc) sc.addEventListener('scroll', function(){
    var ph = $('#playhead'); // playhead lives inside inner; nothing to sync — ruler is inside same scroller
  });
  window.addEventListener('resize', function(){ refreshTimeline(); });
  document.addEventListener('keydown', function(e){
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){
      e.preventDefault(); if (playing) stopPlayback(); else startPlayback(pos);
    }
  });
  // DAW launch list (source 'daw')
  var lf = $('#daw-lead-form');
  if (lf) lf.addEventListener('submit', function(e){
    e.preventDefault();
    var em = $('#daw-lead-email').value || '', ph = $('#daw-lead-phone').value || '';
    var ck = $('#daw-lead-check').checked, m = $('#daw-lead-msg');
    if (!ck){ m.textContent = 'Check the box to opt in — no check, no blasts.'; return; }
    m.textContent = 'Joining the list…';
    fetch(LEADS + '/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: em, phone: ph, consent: true, source: 'daw' }) })
      .then(function(r){ return r.json().then(function(d){ return { status: r.status, data: d }; }); })
      .then(function(out){ m.textContent = (out.data && (out.data.message || out.data.error)) || 'You are on the list.'; if (out.status === 200) lf.reset(); })
      .catch(function(){ m.textContent = 'Could not reach the list — email ipstudionc@gmail.com to join.'; });
  });
}

/* ---------------- boot ---------------- */
document.addEventListener('DOMContentLoaded', function(){
  bindUi();
  loadProject().then(function(had){
    if (!project.tracks.length){
      addTrack('Beat', 'drums'); addTrack('Vocals', 'vocal');
      saveProject(true);
    }
    selectedTrackId = project.tracks[0] ? project.tracks[0].id : null;
    $('#proj-name').value = project.name || 'Untitled Session';
    $('#bpm').value = project.bpm || 100;
    refreshTimeline(); renderFxPanel(); updateTransport(); drawPlayhead(0);
    if (had) toast('Session restored from this device.');
  });
});
})();
