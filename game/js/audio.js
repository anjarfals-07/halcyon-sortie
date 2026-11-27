// audio.js — small WebAudio soundscape for Halcyon Sortie.
// Engine hum (pitch follows throttle + speed), wind (speed), a chime
// for ring passes and a thud for hard landings. Everything is created
// lazily on the first user gesture (browsers block audio before that)
// and every call is guarded so the game never breaks without audio.
// Written fresh for this game.
var AudioSys = (function () {
  var ac = null, master = null, engOsc = null, engGain = null;
  var engFilter = null, windSrc = null, windGain = null, windFilter = null;
  var stallOsc = null, stallGain = null;
  var muted = false;
  var started = false;

  function init() {
    if (started) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.5;
      master.connect(ac.destination);
      // Engine: sawtooth through a low-pass, pitch follows the throttle.
      engOsc = ac.createOscillator();
      engOsc.type = 'sawtooth';
      engOsc.frequency.value = 55;
      engFilter = ac.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 320;
      engGain = ac.createGain();
      engGain.gain.value = 0;
      engOsc.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      engOsc.start();
      // Wind: looped noise through a band-pass, louder with speed.
      var len = ac.sampleRate * 2;
      var buf = ac.createBuffer(1, len, ac.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      windSrc = ac.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      windFilter = ac.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.6;
      windGain = ac.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
      // Stall horn: a square-wave buzzer, silent until told to sound.
      stallOsc = ac.createOscillator();
      stallOsc.type = 'square';
      stallOsc.frequency.value = 220;
      stallGain = ac.createGain();
      stallGain.gain.value = 0;
      stallOsc.connect(stallGain);
      stallGain.connect(master);
      stallOsc.start();
      started = true;
    } catch (err) {
      ac = null;
    }
  }

  function resume() {
    if (ac && ac.state === 'suspended') ac.resume();
  }

  // Per-frame engine + wind levels. `throttle` 0..1, `speed` m/s,
  // `damage` 0..1 (above 0.7 the engine sputters).
  function update(throttle, speed, onGround, damage) {
    if (!ac || !started) return;
    try {
      var t = ac.currentTime;
      var eng = muted ? 0 : throttle * 0.11 + (onGround ? 0.012 : 0);
      // Polish B: a badly damaged engine sputters — the gain chops
      // between full and a fifth, ~4 times a second.
      if (damage > 0.7) eng *= (Math.sin(t * 23) > -0.3 ? 1 : 0.2);
      engGain.gain.setTargetAtTime(eng, t, 0.08);
      engOsc.frequency.setTargetAtTime(52 + throttle * 95 + speed * 0.35, t, 0.1);
      engFilter.frequency.setTargetAtTime(280 + throttle * 700, t, 0.1);
      // Polish D: wind grows with speed, louder and brighter.
      var wind = muted ? 0 : Math.max(0, (speed - 18) / 110) * 0.2;
      windGain.gain.setTargetAtTime(wind, t, 0.12);
      windFilter.frequency.setTargetAtTime(350 + speed * 6, t, 0.15);
    } catch (err) { /* audio is never fatal */ }
  }

  // Stall horn on/off (polish D): sounds while stalled, silent else.
  function stallHorn(on) {
    if (!ac || !started || !stallGain) return;
    try {
      stallGain.gain.setTargetAtTime(on && !muted ? 0.09 : 0, ac.currentTime, 0.05);
    } catch (err) { /* ignore */ }
  }

  function tone(freq, dur, type, vol, when) {
    if (!ac || !started || muted) return;
    try {
      var o = ac.createOscillator();
      var g = ac.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      var t0 = ac.currentTime + (when || 0);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g);
      g.connect(master);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    } catch (err) { /* ignore */ }
  }

  // Two-note chime when a ring is passed.
  function chime() {
    tone(659, 0.22, 'sine', 0.22, 0);
    tone(880, 0.34, 'sine', 0.2, 0.09);
  }
  // Low two-note buzz when a ring is missed.
  function miss() {
    tone(180, 0.35, 'triangle', 0.25, 0);
    tone(140, 0.4, 'sine', 0.2, 0.05);
  }
  // Low thud for a hard landing or a crash.
  function thud() {
    tone(70, 0.3, 'sine', 0.35, 0);
    tone(48, 0.4, 'triangle', 0.3, 0.02);
  }
  // Short beep for warnings.
  function beep() {
    tone(880, 0.12, 'square', 0.08, 0);
  }

  function toggleMute() {
    muted = !muted;
    return muted;
  }

  return {
    init: init, resume: resume, update: update, stallHorn: stallHorn,
    chime: chime, miss: miss, thud: thud, beep: beep, toggleMute: toggleMute,
  };
})();
