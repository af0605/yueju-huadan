// 背景音乐：assets/music.mp3（郑少秋、佩佩《帝女花》）。
// 互动音效用 Web Audio 现场合成；浏览器不允许自动播放，第一次碰屏幕 / 按键盘后才解锁。

const STORE_KEY = 'pinkcrown.sound.v1';
const BGM_VOLUME = 1;

function readPref() {
  try {
    return localStorage.getItem(STORE_KEY) !== 'off';
  } catch (e) {
    return true;
  }
}

export function createSound({ onChange, onBuffering, onError } = {}) {
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  const audioEl = typeof document !== 'undefined' ? document.getElementById('bgm') : null;
  const bgm = audioEl || (typeof Audio !== 'undefined' ? new Audio('assets/music.mp3') : null);
  if (bgm) {
    bgm.loop = true;
    bgm.preload = 'metadata';
    bgm.volume = BGM_VOLUME;
    bgm.playsInline = true;
  }
  // 只要 <audio> 能用就先保住背景音乐；Web Audio 不可用时只是没有互动音效
  const supported = !!bgm;

  let enabled = readPref();
  let ctx = null;
  let master = null;
  let sfxGain = null;
  let unlocked = false;
  let noiseBuf = null;
  let buffering = false;
  let lastErrorAt = 0;

  function setBuffering(value) {
    const next = !!value;
    if (buffering === next) return;
    buffering = next;
    if (typeof onBuffering === 'function') onBuffering(next);
  }

  function notifyError(kind) {
    if (typeof onError !== 'function') return;
    const now = Date.now();
    if (now - lastErrorAt < 1600) return;
    lastErrorAt = now;
    onError(kind);
  }

  if (bgm) {
    // 只有真在播放时才算“还在加载”，页面刚打开时的后台预加载不打扰用户
    bgm.addEventListener('waiting', () => { if (!bgm.paused) setBuffering(true); });
    bgm.addEventListener('stalled', () => { if (!bgm.paused) setBuffering(true); });
    bgm.addEventListener('playing', () => setBuffering(false));
    bgm.addEventListener('pause', () => setBuffering(false));
    bgm.addEventListener('error', () => {
      setBuffering(false);
      notifyError('media');
    });
    bgm.addEventListener('canplay', () => {
      if (!bgm.paused) setBuffering(false);
    });
  }

  function writePref() {
    try {
      if (enabled) localStorage.removeItem(STORE_KEY);
      else localStorage.setItem(STORE_KEY, 'off');
    } catch (e) {
      /* 无痕模式不让存就算了 */
    }
  }

  function ensureCtx() {
    if (!AC) return null;
    if (ctx) return ctx;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
      sfxGain = ctx.createGain();
      sfxGain.gain.value = 1.4;
      sfxGain.connect(master);
    } catch (e) {
      ctx = null;
      master = null;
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

  function fadeMaster(to, sec = 0.1) {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(to, now + sec);
  }

  function reportPlayFailure(kind) {
    setBuffering(false);
    if (typeof onError !== 'function') return;
    // 同一轮手势里常有多个事件先后触发 play；稍等一会儿，真没播出来再提示
    setTimeout(() => {
      if (bgm && bgm.paused && enabled && unlocked) notifyError(kind);
    }, 600);
  }

  // 页面先出来，再把整首歌慢慢拉下来；不让 4.4MB 音乐抢首屏加载
  function preload() {
    if (!bgm || !enabled || !bgm.paused) return;
    try {
      bgm.preload = 'auto';
      bgm.load();
    } catch (e) {
      /* 预加载失败还有首次点击时的 play() 兜底 */
    }
  }

  function playBgm() {
    if (!supported || !enabled || !unlocked || !bgm) return;
    if (!bgm.paused) return;
    try {
      const p = bgm.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          reportPlayFailure(err && err.name === 'NotAllowedError' ? 'blocked' : 'play');
        });
      }
      setBuffering(bgm.readyState < 3);
    } catch (e) {
      reportPlayFailure('blocked');
      /* 自动播放被拦或文件不可用：等下一次触碰再试 */
    }
  }

  function pauseBgm() {
    if (!bgm) return;
    try {
      bgm.pause();
    } catch (e) {
      /* ignore */
    }
  }

  function unlock() {
    if (!enabled) return;
    const first = !unlocked;
    unlocked = true;
    if (ensureCtx()) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (first) fadeMaster(1, 0.08);
    }
    playBgm();
    if (first && typeof onChange === 'function') onChange(enabled);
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
      // 点喇叭本身也是一次用户手势，可以直接开始播放
      unlocked = true;
      if (ensureCtx()) {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        fadeMaster(1, 0.15);
      }
      playBgm();
    } else {
      pauseBgm();
      fadeMaster(0.001, 0.08);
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

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        pauseBgm();
        if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
      } else if (enabled && unlocked) {
        if (ctx) ctx.resume().catch(() => {});
        playBgm();
      }
    });
  }

  return {
    isSupported: () => supported,
    isEnabled: () => enabled,
    isUnlocked: () => unlocked,
    unlock,
    toggle: () => setEnabled(!enabled),
    setEnabled,
    preload,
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
