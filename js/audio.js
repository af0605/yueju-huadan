// 声音全部用 Web Audio 现场合成：没有音频文件，不涉及版权素材。
// 浏览器不允许一打开就自动播放；第一次碰屏幕 / 按键盘后会解锁，见 main.js 的监听。

const STORE_KEY = 'pinkcrown.sound.v1';

function readPref() {
  try {
    return localStorage.getItem(STORE_KEY) !== 'off';
  } catch (e) {
    return true;
  }
}

export function createSound({ onChange } = {}) {
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  const supported = !!AC;

  let enabled = readPref();
  let ctx = null;
  let master = null;
  let musicGain = null;
  let sfxGain = null;
  let unlocked = false;
  let musicTimer = 0;
  let step = 0;
  let nextTime = 0;
  let noiseBuf = null;

  // D 调五声：D E F# A B D。旋律是原创的，只借一点戏台小曲的味道。
  const SCALE = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33];
  const MELODY = [
    0, null, 2, 3, null, 4, 3, 2,
    null, 1, 2, 3, 2, null, 0, null,
    3, 4, 5, 4, 3, 2, null, 2,
    1, 2, 3, null, 2, 0, null, null,
  ];
  const BASS = [146.83, 220.0, 146.83, 220.0];
  const STEP = 0.47;

  function writePref() {
    try {
      if (enabled) localStorage.removeItem(STORE_KEY);
      else localStorage.setItem(STORE_KEY, 'off');
    } catch (e) {
      /* 无痕模式不让存就算了 */
    }
  }

  function ensureCtx() {
    if (ctx || !supported) return ctx;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.0001;
      musicGain.connect(master);
      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.9;
      sfxGain.connect(master);
    } catch (e) {
      ctx = null;
      master = null;
      musicGain = null;
      sfxGain = null;
    }
    return ctx;
  }

  /* 一个简单的“拨一下”音色：三角波打底，带一点二倍泛音 */
  function tone(freq, when, dur, peak, type, dest, opts = {}) {
    if (!ctx) return;
    const t = Math.max(when, ctx.currentTime + 0.001);
    const attack = Math.max(
      0.004,
      Math.min(opts.attack == null ? 0.012 : opts.attack, dur * 0.4)
    );
    const safePeak = Math.max(peak, 0.0002);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(safePeak, t + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(safePeak * 0.28, 0.0002), t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.detune) o.detune.setValueAtTime(opts.detune, t);
    o.connect(g);
    if (opts.harmonic) {
      const h = ctx.createOscillator();
      h.type = 'sine';
      h.frequency.setValueAtTime(freq * 2.01, t);
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(opts.harmonic, t);
      h.connect(hg);
      hg.connect(g);
      h.start(t);
      h.stop(t + dur + 0.06);
    }
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.06);
  }

  function pluck(freq, when, dur, peak, dest) {
    tone(freq, when, dur, peak, 'triangle', dest, { attack: 0.008, harmonic: 0.16 });
  }

  function bell(freq, when, dur, peak) {
    tone(freq, when, dur, peak, 'sine', sfxGain, { attack: 0.006, harmonic: 0.12 });
  }

  function makeNoise() {
    if (noiseBuf) return noiseBuf;
    const len = Math.max(1, Math.floor(ctx.sampleRate * 1.2));
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function swish(when, dur = 0.32, peak = 0.05) {
    if (!ctx) return;
    const t = Math.max(when, ctx.currentTime + 0.001);
    const src = ctx.createBufferSource();
    src.buffer = makeNoise();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(600, t);
    f.frequency.exponentialRampToValueAtTime(2200, t + dur * 0.85);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(sfxGain);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /* 简化的“锣”：几层低音泛音 + 一点噪声起音 */
  function gong(when, level = 1) {
    if (!ctx) return;
    const parts = [
      [98, 0.065, 2.6],
      [146.83, 0.05, 2.2],
      [196, 0.04, 1.8],
      [293.66, 0.03, 1.4],
      [392, 0.022, 1.1],
      [587.33, 0.016, 0.9],
    ];
    parts.forEach(([f, p, d], i) => {
      tone(f, when + i * 0.006, d, p * level, 'sine', sfxGain, {
        attack: 0.02,
        detune: i % 2 ? 6 : -4,
        harmonic: 0.05,
      });
    });
    const t = Math.max(when, ctx.currentTime + 0.001);
    const src = ctx.createBufferSource();
    src.buffer = makeNoise();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(600, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.025 * level, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(f);
    f.connect(g);
    g.connect(sfxGain);
    src.start(t);
    src.stop(t + 1);
  }

  function scheduleAhead() {
    if (!ctx || !enabled) return;
    const now = ctx.currentTime;
    if (nextTime < now - 0.3) nextTime = now + 0.05;
    while (nextTime < now + 0.32) {
      const note = MELODY[step % MELODY.length];
      if (note != null) pluck(SCALE[note], nextTime, 0.95, 0.1, musicGain);
      if (step % 8 === 0) {
        tone(
          BASS[(step / 8) % BASS.length],
          nextTime,
          1.8,
          0.035,
          'sine',
          musicGain,
          { attack: 0.025, harmonic: 0.04 }
        );
      }
      nextTime += STEP;
      step++;
    }
  }

  function startMusic() {
    if (!ctx || !enabled || musicTimer) return;
    const now = ctx.currentTime;
    step = 0;
    nextTime = now + 0.1;
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setValueAtTime(0.0001, now);
    musicGain.gain.linearRampToValueAtTime(0.5, now + 1.4);
    scheduleAhead();
    musicTimer = setInterval(scheduleAhead, 90);
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = 0;
    }
    if (ctx && musicGain) {
      const now = ctx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setValueAtTime(musicGain.gain.value, now);
      musicGain.gain.linearRampToValueAtTime(0.0001, now + 0.12);
    }
  }

  function fadeMaster(to, sec = 0.1) {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(to, now + sec);
  }

  function unlock() {
    if (!enabled) return;
    if (!ensureCtx()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!unlocked) {
      unlocked = true;
      fadeMaster(0.9, 0.01);
      startMusic();
    } else if (!musicTimer) {
      startMusic();
    }
  }

  function setEnabled(next) {
    next = !!next;
    if (enabled === next) {
      if (next) unlock();
      return enabled;
    }
    enabled = next;
    writePref();
    if (enabled) {
      if (ensureCtx()) {
        unlocked = true;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        fadeMaster(0.9, 0.15);
        startMusic();
      }
    } else {
      stopMusic();
      fadeMaster(0.0001, 0.08);
    }
    if (typeof onChange === 'function') onChange(enabled);
    return enabled;
  }

  function canPlay() {
    return !!(supported && enabled && unlocked && ctx);
  }

  function bead(n) {
    if (!canPlay()) return;
    const notes = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
    const i = Math.max(0, Math.min(notes.length - 1, (Number(n) || 1) - 1));
    const t = ctx.currentTime + 0.02;
    bell(notes[i], t, 0.85, 0.105);
    if (n >= 6) bell(1760, t + 0.09, 0.6, 0.045);
  }

  function poke() {
    if (!canPlay()) return;
    const t = ctx.currentTime + 0.01;
    tone(246.94, t, 0.12, 0.05, 'triangle', sfxGain, { attack: 0.005 });
    swish(t, 0.07, 0.012);
  }

  function tapEarly() {
    if (!canPlay()) return;
    const t = ctx.currentTime + 0.01;
    tone(392, t, 0.22, 0.07, 'triangle', sfxGain, { attack: 0.01, harmonic: 0.1 });
    tone(329.63, t + 0.12, 0.26, 0.06, 'triangle', sfxGain, { attack: 0.01, harmonic: 0.1 });
  }

  function turn() {
    if (!canPlay()) return;
    swish(ctx.currentTime + 0.02, 0.34, 0.045);
  }

  function open() {
    if (!canPlay()) return;
    bell(587.33, ctx.currentTime + 0.02, 0.55, 0.06);
  }

  function save() {
    if (!canPlay()) return;
    const t = ctx.currentTime + 0.02;
    bell(880, t, 0.55, 0.075);
    bell(1174.66, t + 0.12, 0.65, 0.06);
  }

  function debut() {
    if (!canPlay()) return;
    const t = ctx.currentTime + 0.02;
    const seq = [440, 493.88, 587.33, 659.25, 739.99, 880, 1174.66];
    seq.forEach((f, i) => bell(f, t + i * 0.085, 0.85, 0.095));
    gong(t + 0.1, 0.7);
  }

  function pose() {
    if (!canPlay()) return;
    const t = ctx.currentTime + 0.02;
    [440, 587.33, 739.99, 880].forEach((f, i) =>
      bell(f, t + i * 0.08, 0.65, 0.09)
    );
    gong(t + 0.08, 0.4);
  }

  if (supported) {
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        stopMusic();
        if (ctx.state === 'running') ctx.suspend().catch(() => {});
      } else if (enabled && unlocked) {
        ctx
          .resume()
          .then(() => {
            if (enabled && unlocked) startMusic();
          })
          .catch(() => {});
      }
    });
  }

  return {
    isSupported: () => supported,
    isEnabled: () => enabled,
    unlock,
    toggle: () => setEnabled(!enabled),
    setEnabled,
    bead,
    poke,
    tapEarly,
    turn,
    open,
    save,
    debut,
    pose,
  };
}
