import { buildIndex, match, pick, norm } from './chat.js';
import { IP, ipEntries } from './kb-ip.js';
import { createHero2D } from './hero2d.js';
import { createSound } from './audio.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const el = {
  stage: $('#stage-wrap'),
  hero: $('#hero'),
  heroWrap: $('#heroWrap'),
  spots: $('#spots'),
  boot: $('#boot'),
  bootText: $('#bootText'),
  log: $('#log'),
  chips: $('#chips'),
  form: $('#askForm'),
  input: $('#askInput'),
  btn: $('#askBtn'),
  name: $('#ipName'),
  sub: $('#ipSub'),
  tip: $('#stageTip'),
  halo: $('.halo'),
  soundBtn: $('#soundBtn'),
  turn: $('#turn'),
  beads: $('#beads'),
  beadRow: $('#beadRow'),
  beadNote: $('#beadNote'),
  toast: $('#toast'),
  billModal: $('#billModal'),
  billClose: $('#billClose'),
  billSave: $('#billSave'),
  billReset: $('#billReset'),
  billSaved: $('#billSaved'),
  billBrand: $('#billBrand'),
  billKicker: $('#billKicker'),
  billTitle: $('#billTitle'),
  billQuote: $('#billQuote'),
  billTips: $('#billTips'),
  billArt: $('#billArt'),
  browseBtn: $('#browseBtn'),
  browseModal: $('#browseModal'),
  browseClose: $('#browseClose'),
  browseKicker: $('#browseKicker'),
  browseTitle: $('#browseTitle'),
  browseHint: $('#browseHint'),
  browseTabs: $('#browseTabs'),
  browseList: $('#browseList'),
};

let index = [];
let busy = false;
let reactCool = 0;
let hero2d = null;

/* 声音：背景音乐《帝女花》+ 现场合成的互动音效，默认开；第一次触碰后才解锁 */
let sound = null;
let loadingHintTimer = 0;
function syncSoundUi() {
  if (!el.soundBtn) return;
  const on = sound ? sound.isEnabled() : false;
  const waiting = on && sound && !sound.isUnlocked();
  el.soundBtn.classList.toggle('muted', !on);
  el.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  el.soundBtn.setAttribute('aria-label', waiting ? '点一下开始播放声音' : on ? '关闭声音' : '打开声音');
  el.soundBtn.title = waiting ? '点一下开始播放声音' : on ? '声音：开' : '声音：关';
}
sound = createSound({
  onChange: syncSoundUi,
  onBuffering: (loading) => {
    clearTimeout(loadingHintTimer);
    if (!loading) return;
    // 只有用户已经点过、音乐真在等数据时才提示；慢半拍以上再说，别闪一下
    loadingHintTimer = setTimeout(() => {
      if (sound && sound.isEnabled() && sound.isUnlocked()) {
        toast('《帝女花》正在加载，稍等一下…');
      }
    }, 800);
  },
  onError: (kind) => {
    if (kind === 'blocked') toast('声音被浏览器拦住了，再点一下屏幕试试。');
    else if (kind === 'media') toast('背景音乐加载失败，请检查网络后再试。');
    else toast('音乐暂时没播出来，再点一下屏幕试试。');
  },
});
syncSoundUi();
if (!sound.isSupported() && el.soundBtn) el.soundBtn.hidden = true;

/* 三视图：正面 → 侧面 → 背面 */
const VIEWS = [
  { key: 'front', file: 'hero_front', label: '正面' },
  { key: 'side', file: 'hero_side', label: '侧面' },
  { key: 'back', file: 'hero_back', label: '背面' },
];
let viewIdx = 0;
let turning = false;

/* 手机不一定支持 webp，能支持就用小得多的那份 */
const SUPPORT_WEBP = (() => {
  try {
    return document.createElement('canvas').toDataURL('image/webp').indexOf('webp') > 0;
  } catch (e) {
    return false;
  }
})();

const heroUrl = (file) => `assets/${file}.${SUPPORT_WEBP ? 'webp' : 'png'}`;

// 先把图真正拿到手再换图；超时算失败，别让立绘一直空着等网络
function preloadImage(url, ms = 4500) {
  return new Promise((resolve) => {
    const im = new Image();
    let settled = false;
    let timer = 0;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      im.onload = null;
      im.onerror = null;
      resolve(ok);
    };
    im.onload = () => finish(true);
    im.onerror = () => finish(false);
    timer = setTimeout(() => finish(false), ms);
    im.src = url;
  });
}

async function json(url, ms = 6000) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : 0;
  try {
    const opts = ctl ? { cache: 'no-cache', signal: ctl.signal } : { cache: 'no-cache' };
    const r = await fetch(url, opts);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

function setBoot(text, pct) {
  if (text) el.bootText.textContent = text;
  const bar = el.boot.querySelector('.bar-inner');
  if (bar && typeof pct === 'number') bar.style.width = Math.round(pct * 100) + '%';
}

function bootFail(text) {
  if (!el.boot || el.boot.classList.contains('gone')) return;
  el.bootText.textContent = text;
  el.boot.classList.add('retry');
}

/* ---------------- 小动作 ---------------- */

const ACTS = ['act-hop', 'act-wiggle', 'act-tilt', 'act-jump2', 'act-squash', 'act-wave'];
const TAP_ACTS = ACTS.slice();
const REPLY_ACTS = ['act-hop', 'act-squash'];
let lastAct = -1;

function playAct(list) {
  let i = Math.floor(Math.random() * list.length);
  if (list === TAP_ACTS && i === lastAct) i = (i + 1) % list.length;
  if (list === TAP_ACTS) lastAct = i;
  el.hero.classList.remove(...ACTS);
  void el.hero.offsetWidth;
  el.hero.classList.add(list[i]);
}

/* 回答问题时轻轻点一下头 */
function hop() {
  playAct(REPLY_ACTS);
}

/* 点她时溅起几点光 */
function sparkles() {
  const hb = el.heroWrap.getBoundingClientRect();
  const sb = el.stage.getBoundingClientRect();
  if (!hb.width) return;
  const colors = ['#f992a2', '#efe0b8', '#ffffff', '#e46a80'];
  for (let i = 0; i < 8; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    s.style.left = hb.left - sb.left + hb.width * (0.12 + Math.random() * 0.76) + 'px';
    s.style.top = hb.top - sb.top + hb.height * (0.1 + Math.random() * 0.55) + 'px';
    s.style.background = colors[i % colors.length];
    s.style.setProperty('--dx', (Math.random() * 70 - 35).toFixed(0) + 'px');
    s.style.setProperty('--dy', (-55 - Math.random() * 75).toFixed(0) + 'px');
    s.style.setProperty('--rot', (Math.random() * 360 - 180).toFixed(0) + 'deg');
    s.style.animationDelay = (Math.random() * 140).toFixed(0) + 'ms';
    el.stage.appendChild(s);
    setTimeout(() => s.remove(), 1300);
  }
}

/* 换一面：正 → 侧 → 背 */
async function turn() {
  if (turning) return false;
  turning = true;
  try {
    const nextIdx = (viewIdx + 1) % VIEWS.length;
    const v = VIEWS[nextIdx];
    const url = heroUrl(v.file);
    // 先下载下一面。图没到就不淡出、不换面，立绘始终有人
    if (!(await preloadImage(url))) {
      if (IP.turnFail) await say(IP.turnFail, 24);
      return false;
    }
    el.spots.classList.add('hide');
    el.hero.classList.add('swap');
    sound.turn();
    await sleep(160);
    const ok = hero2d ? await hero2d.setSrc(url) : false;
    if (!ok) {
      el.hero.classList.remove('swap');
      if (VIEWS[viewIdx].key === 'front') el.spots.classList.remove('hide');
      if (IP.turnFail) await say(IP.turnFail, 24);
      return false;
    }
    await sleep(70);
    el.hero.classList.remove('swap');
    viewIdx = nextIdx;
    el.turn.title = v.label;
    if (v.key === 'front') el.spots.classList.remove('hide');
    light('turn');
    return true;
  } finally {
    turning = false;
  }
}

/* 点她时说的话：洗一副牌，轮完再洗，绝不连着重复 */
let reactDeck = [];
let lastReact = '';

function nextReactLine() {
  const all = IP.react && IP.react.length ? IP.react : ['怎么啦？'];
  if (!reactDeck.length) {
    reactDeck = all.filter((s) => s !== lastReact);
    if (!reactDeck.length) reactDeck = all.slice();
    for (let i = reactDeck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [reactDeck[i], reactDeck[j]] = [reactDeck[j], reactDeck[i]];
    }
  }
  const line = reactDeck.pop();
  lastReact = line;
  return line;
}

/* 点她：俏皮动作 + 溅光点 + 反问你「要干嘛」 */
function poke() {
  el.tip.classList.add('hide');
  light('poke');
  sound.poke();
  playAct(TAP_ACTS);
  sparkles();
  const now = Date.now();
  if (now - reactCool < 1500 || busy) return;
  reactCool = now;
  const wrap = typing();
  const bubble = wrap.querySelector('.bubble');
  setTimeout(async () => {
    bubble.textContent = '';
    await typeInto(bubble, nextReactLine(), 34);
  }, 280);
}

/* ---------------- 七珠进度 ---------------- */

const BEAD_ORDER = ['poke', 'turn', 'ask', 'spot', 'who', 'know'];
const BEAD_STORE = 'pinkcrown.beads.v1';

function loadBeads() {
  try {
    const raw = JSON.parse(localStorage.getItem(BEAD_STORE) || 'null');
    const lit = Array.isArray(raw && raw.lit)
      ? [...new Set(raw.lit.filter((k) => BEAD_ORDER.includes(k)))].slice(0, 6)
      : [];
    return { lit, seven: lit.length === 6 && !!(raw && raw.seven) };
  } catch (e) {
    return { lit: [], seven: false };
  }
}

let beadState = loadBeads();

function saveBeads() {
  try {
    localStorage.setItem(BEAD_STORE, JSON.stringify(beadState));
  } catch (e) {
    /* 无痕模式不让存就算了，本次页面还能玩 */
  }
}

function beadCount() {
  return Math.min(6, beadState.lit.length) + (beadState.seven ? 1 : 0);
}

function initBeads() {
  if (!el.beadRow) return;
  el.beadRow.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const dot = document.createElement('i');
    dot.className = 'bead';
    el.beadRow.appendChild(dot);
  }
  updateBeads();
}

function updateBeads() {
  if (!el.beadRow || !el.beads) return;
  const lit = Math.min(6, beadState.lit.length);
  const six = lit === 6;
  const done = beadState.seven;
  [...el.beadRow.children].forEach((dot, i) => {
    dot.classList.toggle('on', i < (done ? 7 : lit));
    dot.classList.toggle('seventh', i === 6);
  });
  el.beads.classList.toggle('ready', six && !done);
  el.beads.classList.toggle('done', done);

  let note = IP.beads.noteStart;
  let title = IP.beads.titleStart;
  if (done) {
    note = IP.beads.noteDone;
    title = IP.beads.titleDone;
  } else if (six) {
    note = IP.beads.noteSixth;
    title = IP.beads.titleSixth;
  } else if (lit > 0) {
    note = IP.beads.noteProgress.replace('{n}', lit);
    title = IP.beads.titleProgress.replace('{n}', lit).replace('{left}', 6 - lit);
  }
  el.beadNote.textContent = note;
  el.beads.title = title;
  el.beads.setAttribute('aria-label', title);
}

let toastTimer = 0;
function toast(text) {
  if (!el.toast) return;
  el.toast.textContent = text;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

/* 每类互动只亮一颗；前六颗不能靠多戳几下糊弄过去，第七颗必须亲手点珠串 */
function light(kind) {
  if (beadState.seven) return false;
  if (!BEAD_ORDER.includes(kind) || beadState.lit.includes(kind)) return false;
  if (beadState.lit.length >= 6) return false;
  beadState.lit.push(kind);
  saveBeads();
  updateBeads();
  const n = beadCount();
  sound.bead(n);
  const what = (IP.beads.names && IP.beads.names[kind]) || '';
  let msg = IP.beads.toastOne.replace('{what}', what).replace('{n}', n);
  if (n === 6) msg += '\n' + IP.beads.sixth;
  toast(msg);
  return true;
}

async function tapBeads() {
  if (beadState.seven) {
    openBill();
    return;
  }
  if (busy) return;
  const lit = Math.min(6, beadState.lit.length);
  if (lit < 6) {
    sound.tapEarly();
    toast(IP.beads.tapEarly.replace('{left}', 6 - lit));
    return;
  }
  busy = true;
  el.btn.disabled = true;
  try {
    beadState.seven = true;
    saveBeads();
    updateBeads();
    playAct(['act-jump2']);
    sparkles();
    sound.debut();
    await say(IP.beads.debut, 22);
    openBill();
  } finally {
    busy = false;
    el.btn.disabled = false;
  }
}

/* ---------------- 聊天小命令 ---------------- */

const CMD_PREFIX = /^(请你|请|你可以|可以|你给我|给我|帮我|你|快|再|来|我想|我要|能不能|可不可以|现在|赶紧|麻烦|能)+/;
const CMD_SUFFIX = /(一下|吧|呀|啊|嘛|吗|好吗|好不好|可以吗|行吗)+$/;

function matchCommand(raw) {
  let t = norm(raw);
  if (!t) return null;
  const cands = new Set([t]);
  t = t.replace(/一下/g, '');
  cands.add(t);
  t = t.replace(CMD_PREFIX, '');
  cands.add(t);
  t = t.replace(CMD_SUFFIX, '');
  cands.add(t);

  for (const [type, cmd] of Object.entries(IP.commands || {})) {
    const keys = (cmd.keys || []).map(norm).filter(Boolean);
    for (const c of cands) {
      if (!c) continue;
      if (keys.some((k) => c === k || (c.includes(k) && c.length <= k.length + 1))) {
        return { type, cmd };
      }
    }
  }
  return null;
}

async function runCommand(type, cmd) {
  if (type === 'turn') {
    const ok = await turn();
    if (ok) await say(cmd.a, 24);
    return;
  }
  if (type === 'count') {
    const lit = Math.min(6, beadState.lit.length);
    let text;
    if (beadState.seven) text = IP.beads.countSeven;
    else if (lit >= 6) text = IP.beads.countSix;
    else text = IP.beads.countNone.replace('{cn}', lit).replace('{left}', 6 - lit);
    hop();
    await say(text, 26);
    if (beadState.seven) openBill();
    return;
  }
  if (type === 'pose') {
    const n = beadCount();
    if (n < 7) {
      await say(cmd.aNotReady.replace('{left}', 7 - n), 26);
    } else {
      playAct(['act-jump2']);
      sparkles();
      sound.pose();
      await say(cmd.a, 26);
    }
  }
}

/* ---------------- 行头热点 ---------------- */

function buildSpots() {
  if (!el.spots) return;
  el.spots.innerHTML = '';
  (IP.spots || []).forEach((spot) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'spot';
    b.dataset.spot = spot.id;
    b.setAttribute('aria-label', '看看她的' + spot.label);
    const dot = document.createElement('span');
    dot.className = 'spot-dot';
    const label = document.createElement('span');
    label.className = 'spot-label';
    label.textContent = spot.label;
    b.append(dot, label);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      tapSpot(spot);
    });
    el.spots.appendChild(b);
  });
}

function placeSpots(rect) {
  if (!el.spots) return;
  const r = rect || (hero2d && hero2d.artRect && hero2d.artRect());
  if (!r || !r.w) return;
  (IP.spots || []).forEach((spot) => {
    const b = el.spots.querySelector('[data-spot="' + spot.id + '"]');
    if (!b) return;
    b.style.left = (r.x + (r.w * spot.x) / 100).toFixed(1) + 'px';
    b.style.top = (r.y + (r.h * spot.y) / 100).toFixed(1) + 'px';
  });
}

async function tapSpot(spot) {
  el.tip.classList.add('hide');
  if (busy) return;
  busy = true;
  el.btn.disabled = true;
  try {
    light('spot');
    playAct([spot.act || 'act-hop']);
    sparkles();
    await sleep(120);
    const entry = index.find((e) => e.id === spot.entry);
    if (entry) await reply(entry, { act: false });
    else await say('那儿……我今天没戴好，等会儿再看。');
  } finally {
    busy = false;
    el.btn.disabled = false;
  }
}

/* ---------------- 戏折子 ---------------- */

let browseTimer = 0;

function browseEntryById(id) {
  return index.find((e) => e.id === id) || null;
}

function selectBrowseCat(id) {
  const cfg = IP.browse || {};
  const cats = cfg.cats || [];
  const cat = cats.find((c) => c.id === id) || cats[0];
  if (!el.browseList) return;
  el.browseList.innerHTML = '';
  el.browseTabs.querySelectorAll('.browse-tab').forEach((tab) => {
    const on = !!cat && tab.dataset.cat === cat.id;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.tabIndex = on ? 0 : -1;
  });
  if (!cat) {
    const p = document.createElement('p');
    p.className = 'browse-empty';
    p.textContent = '戏折子还没写好。';
    el.browseList.appendChild(p);
    return;
  }
  const list = (cat.ids || []).map(browseEntryById).filter(Boolean);
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'browse-empty';
    p.textContent = '这一类还没收进戏折子。';
    el.browseList.appendChild(p);
    return;
  }
  list.forEach((entry) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'browse-item';
    b.dataset.entry = entry.id;
    const q = document.createElement('span');
    q.className = 'browse-q';
    q.textContent = entry.q;
    const arrow = document.createElement('span');
    arrow.className = 'browse-arrow';
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');
    b.append(q, arrow);
    b.addEventListener('click', () => pickBrowse(entry));
    el.browseList.appendChild(b);
  });
  el.browseList.scrollTop = 0;
}

function buildBrowse() {
  const cfg = IP.browse || {};
  if (!el.browseModal || !el.browseTabs) return;
  el.browseKicker.textContent = cfg.kicker || '';
  el.browseTitle.textContent = cfg.title || '戏折子';
  el.browseHint.textContent = cfg.hint || '';
  el.browseTabs.innerHTML = '';
  (cfg.cats || []).forEach((cat) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'browse-tab';
    tab.setAttribute('role', 'tab');
    tab.dataset.cat = cat.id;
    tab.textContent = cat.label;
    tab.addEventListener('click', () => selectBrowseCat(cat.id));
    el.browseTabs.appendChild(tab);
  });
  el.browseTabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = [...el.browseTabs.querySelectorAll('.browse-tab')];
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(at + step + tabs.length) % tabs.length];
    selectBrowseCat(next.dataset.cat);
    next.focus();
  });
  selectBrowseCat((cfg.cats && cfg.cats[0] && cfg.cats[0].id) || '');
}

function openBrowse() {
  if (!el.browseModal) return;
  sound.open();
  clearTimeout(browseTimer);
  if (!el.browseTabs.children.length) buildBrowse();
  el.browseModal.hidden = false;
  requestAnimationFrame(() => el.browseModal.classList.add('show'));
  setTimeout(() => {
    try { el.browseClose.focus(); } catch (e) {}
  }, 80);
}

function closeBrowse() {
  if (!el.browseModal || el.browseModal.hidden) return;
  el.browseModal.classList.remove('show');
  clearTimeout(browseTimer);
  browseTimer = setTimeout(() => {
    el.browseModal.hidden = true;
    if (el.browseBtn) {
      try { el.browseBtn.focus({ preventScroll: true }); } catch (e) {}
    }
  }, 200);
}

function pickBrowse(entry) {
  if (busy) {
    toast('她还在说上一条，等她说完成再说。');
    return;
  }
  closeBrowse();
  setTimeout(() => ask(entry.q), 220);
}

/* ---------------- 登台帖 / 看戏卡 ---------------- */

let billTimer = 0;

function fillBill() {
  const b = IP.bill || {};
  el.billBrand.textContent = b.brand || IP.brand || '';
  el.billKicker.textContent = b.kicker || '';
  el.billTitle.textContent = b.title || IP.name || '';
  el.billQuote.textContent = b.quote || '';
  el.billTips.innerHTML = '';
  (b.tips || []).forEach((t, i) => {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.className = 'bill-num';
    n.textContent = String(i + 1);
    const s = document.createElement('span');
    s.textContent = t;
    li.append(n, s);
    el.billTips.appendChild(li);
  });
  el.billArt.src = heroUrl('hero_front');
  el.billSaved.textContent = '';
}

function openBill() {
  if (!el.billModal) return;
  sound.open();
  clearTimeout(billTimer);
  fillBill();
  el.billModal.hidden = false;
  requestAnimationFrame(() => el.billModal.classList.add('show'));
  setTimeout(() => {
    if (el.billClose) el.billClose.focus();
  }, 80);
}

function closeBill() {
  if (!el.billModal) return;
  el.billModal.classList.remove('show');
  clearTimeout(billTimer);
  billTimer = setTimeout(() => {
    el.billModal.hidden = true;
  }, 200);
}

function resetBeads() {
  beadState = { lit: [], seven: false };
  saveBeads();
  updateBeads();
  closeBill();
  toast((IP.bill && IP.bill.resetDone) || '再来一次。');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed: ' + src));
    img.src = src;
  });
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const ch of String(text)) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function saveBill() {
  if (!el.billSaved) return;
  el.billSaved.textContent = '正在压成一张看戏卡…';
  try {
    const img = await loadImage(heroUrl('hero_front'));
    const b = IP.bill || {};
    const W = 900;
    const H = 1320;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#fff9f7');
    bg.addColorStop(0.55, '#fdf1ee');
    bg.addColorStop(1, '#fbe7e5');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(247,168,184,.18)';
    g.beginPath();
    g.arc(820, 120, 190, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(90, 1220, 230, 0, Math.PI * 2);
    g.fill();

    const font = (px, weight) =>
      `${weight || 400} ${px}px "Microsoft YaHei","PingFang SC","Hiragino Sans GB",sans-serif`;

    g.textBaseline = 'alphabetic';
    g.fillStyle = '#a98a90';
    g.font = font(28, 600);
    g.fillText(b.brand || IP.brand || '', 64, 92);
    g.textAlign = 'right';
    g.fillStyle = '#d9526b';
    g.font = font(26, 600);
    g.fillText(b.kicker || '', W - 64, 92);
    g.textAlign = 'left';
    g.fillStyle = '#4a3238';
    g.font = font(64, 700);
    g.fillText(b.title || IP.name || '', 64, 182);
    g.fillStyle = '#b83c55';
    g.font = font(32, 400);
    g.fillText('“' + (b.quote || '') + '”', 64, 242);

    const maxH = 560;
    const maxW = 600;
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const iw = img.naturalWidth * scale;
    const ih = img.naturalHeight * scale;
    g.drawImage(img, (W - iw) / 2, 270, iw, ih);

    g.strokeStyle = 'rgba(217,82,107,.18)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(64, 858);
    g.lineTo(W - 64, 858);
    g.stroke();

    let y = 912;
    g.font = font(28, 400);
    (b.tips || []).forEach((tip, i) => {
      g.fillStyle = '#d9526b';
      g.fillText(String(i + 1) + '.', 64, y);
      g.fillStyle = '#4a3238';
      const lines = wrapLines(g, tip, 720);
      lines.forEach((line) => {
        g.fillText(line, 108, y);
        y += 44;
      });
      y += 12;
    });

    const beadY = 1176;
    for (let i = 0; i < 7; i++) {
      const x = W / 2 + (i - 3) * 46;
      g.beginPath();
      g.arc(x, beadY, 15, 0, Math.PI * 2);
      g.fillStyle = i === 6 ? '#c8303c' : '#f7a8b8';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(255,255,255,.85)';
      g.stroke();
    }
    g.textAlign = 'center';
    g.fillStyle = '#a98a90';
    g.font = font(24, 400);
    g.fillText('一、二、三、四、五、六、七——七珠齐，登台。', W / 2, 1232);
    g.fillStyle = '#b83c55';
    g.font = font(26, 600);
    g.fillText((IP.brand || '') + ' · 扫码见' + (IP.name || ''), W / 2, 1284);

    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) throw new Error('toBlob failed');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (b.saveName || IP.name + '_看戏卡') + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    el.billSaved.textContent = b.saved || '看戏卡存好了。';
    sound.save();
  } catch (err) {
    console.warn('看戏卡生成失败', err);
    el.billSaved.textContent = '看戏卡没存下来，截个图也行。';
  }
}

/* -------------------- 消息渲染 -------------------- */

function bubbleEl(role) {
  const wrap = document.createElement('div');
  wrap.className = 'msg' + (role === 'me' ? ' me' : '');
  if (role !== 'me') {
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = (IP.name || '花')[0];
    wrap.appendChild(who);
  }
  const b = document.createElement('div');
  b.className = 'bubble';
  wrap.appendChild(b);
  return { wrap, bubble: b };
}

function scrollLog() {
  el.log.scrollTop = el.log.scrollHeight + 400;
}

function addMine(text) {
  const { wrap, bubble } = bubbleEl('me');
  bubble.textContent = text;
  el.log.appendChild(wrap);
  scrollLog();
}

function typing() {
  const { wrap, bubble } = bubbleEl('ip');
  bubble.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
  el.log.appendChild(wrap);
  scrollLog();
  return wrap;
}

function swatches(rows) {
  const box = document.createElement('div');
  box.className = 'swatches';
  rows.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'sw';
    row.innerHTML = `
      <span class="dot" style="background:${r.hex}"></span>
      <span class="nm">${r.name}<span class="track"><span class="fill" data-w="${Math.round(
        (r.ratio / 100) * 100 * 1
      )}%"></span></span></span>
      <span class="pct">${r.ratio}%</span>`;
    box.appendChild(row);
  });
  requestAnimationFrame(() => {
    box.querySelectorAll('.fill').forEach((f) => {
      f.style.width = f.dataset.w;
    });
  });
  return box;
}

async function typeInto(node, text, speed = 26) {
  let i = 0;
  node.textContent = '';
  while (i < text.length) {
    const step = 1;
    node.textContent = text.slice(0, i + step);
    i += step;
    if (text[i - 1] === '\n' || /[。！？，]/.test(text[i - 1] || '')) {
      await sleep(speed * 3.2);
    } else {
      await sleep(speed);
    }
    scrollLog();
  }
  node.textContent = text;
  scrollLog();
}

async function say(text, speed = 24) {
  const { wrap, bubble } = bubbleEl('ip');
  el.log.appendChild(wrap);
  scrollLog();
  await typeInto(bubble, text, speed);
}

async function reply(entry, { act = true } = {}) {
  if (act) hop();
  const wrap = typing();
  const bubble = wrap.querySelector('.bubble');
  await sleep(380 + Math.min(700, (entry.a || '').length * 6));
  bubble.textContent = '';
  await typeInto(bubble, entry.a || '');
  if (entry.swatches) {
    bubble.appendChild(document.createTextNode('\n'));
    bubble.appendChild(swatches(entry.swatches));
    scrollLog();
  }
}

/* -------------------- 问答 -------------------- */

const FALLBACKS = [
  '这个我还没学会，别考我。\n要不你换个说法？或者问问我身上这顶冠。',
  '嗯……这个真答不上来。\n我只懂粤剧那点事，还有我自己这身行头。',
  '你问得有点偏，我接不住。\n粤剧的来历、唱腔、头面、剧目，这些我能聊。',
];

function fallbackEntry() {
  const a = FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
  return { id: '__fallback', a, keys: [] };
}

function isKnowledge(entry) {
  if (!entry || !entry.id) return false;
  if (entry.id.startsWith('ip_')) return false;
  if (entry.id === 'crown_palette' || entry.id === '__fallback') return false;
  return true;
}

async function ask(text) {
  const q = (text || '').trim();
  if (!q || busy) return;
  busy = true;
  el.btn.disabled = true;

  addMine(q);
  el.input.value = '';
  el.input.blur();

  try {
    const command = matchCommand(q);
    if (command) {
      await runCommand(command.type, command.cmd);
      return;
    }

    const hit = match(index, q);
    if (hit) {
      if (hit.entry.id === 'ip_who') light('who');
      else if (isKnowledge(hit.entry)) light('know');
      else light('ask');
    } else {
      light('ask');
    }

    await reply(hit ? hit.entry : fallbackEntry());

    if (!hit) {
      const s = pick(index, 3, new Set(['ip_hello', 'ip_bye']));
      if (s.length) {
        await sleep(160);
        const tip = document.createElement('div');
        tip.className = 'msg';
        tip.innerHTML = `<div class="who">${(IP.name || '花')[0]}</div><div class="bubble">要不你问这些试试：<br>${s
          .map((e) => '· ' + e.q)
          .join('<br>')}</div>`;
        el.log.appendChild(tip);
        scrollLog();
      }
    }
  } finally {
    busy = false;
    el.btn.disabled = false;
  }
}

/* -------------------- 快捷问题 -------------------- */

function renderChips(list) {
  el.chips.innerHTML = '';
  list.forEach((q) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.textContent = q;
    b.addEventListener('click', () => ask(q));
    el.chips.appendChild(b);
  });
}

/* -------------------- 启动 -------------------- */

async function boot() {
  el.name.textContent = IP.name;
  el.sub.textContent = [IP.brand, IP.sub].filter(Boolean).join(' · ');
  document.title = [IP.name, IP.brand].filter(Boolean).join(' · ');

  setBoot('正在上妆…', 0.06);

  // 两份资料一起拿，各自最多等 6 秒；拿不到也先让页面出来，别卡死在加载页
  const [palette, kb] = await Promise.all([
    json('assets/palette.json').catch((e) => {
      console.warn('palette 没读到', e);
      return null;
    }),
    json('assets/kb_cantonese.json').catch((e) => {
      console.warn('粤剧知识库没读到', e);
      return null;
    }),
  ]);

  const entries = [...ipEntries];

  // 用真实统计出来的配比，生成“发冠颜色”这一条
  if (palette && Array.isArray(palette.crown_grouped) && palette.crown_grouped.length) {
    const rows = palette.crown_grouped.filter((r) => r.ratio >= 0.1);
    const top = rows
      .slice(0, 3)
      .map((r) => `${r.name} ${r.ratio}%`)
      .join('、');
    entries.push({
      id: 'crown_palette',
      tags: ['配色', '颜色', '发冠'],
      keys: [
        '颜色配比', '颜色比例', '配色', '几个颜色', '都有什么颜色', '什么颜色',
        '为什么粉', '发冠颜色', '冠的颜色', '颜色怎么配', '主色', '色卡', '潘通',
        '颜色搭配', '色调',
      ],
      q: '发冠的颜色配比是怎样的？',
      a: `我按画稿面积数过一遍：${top}，剩下的都是点睛用的小色块。\n主色是水粉，红只落在宝石和纹样上，蓝和米金少得可怜——正因为少，才看得见。`,
      swatches: rows,
    });
  }

  if (kb && Array.isArray(kb.entries)) {
    entries.push(...kb.entries);
  }

  index = buildIndex(entries);
  buildBrowse();
  setBoot('正在搭台…', 0.42);

  hero2d = createHero2D({
    canvas: el.hero,
    src: heroUrl('hero_front'),
    onLayout: (rect) => placeSpots(rect),
  });
  let heroOk = await hero2d.ready;
  if (!heroOk && SUPPORT_WEBP) {
    // webp 没拿到（网络/CDN 抽风）就退回 png
    setBoot('正在换张图…', 0.55);
    heroOk = await hero2d.setSrc('assets/hero_front.png');
  }
  if (!heroOk) {
    bootFail('立绘没加载出来，点这里重试');
    return;
  }
  hero2d.start();
  el.turn.title = VIEWS[0].label;
  placeSpots();
  if (VIEWS[viewIdx].key === 'front') el.spots.classList.remove('hide');

  setBoot('开锣', 1);
  await sleep(220);
  el.boot.classList.add('gone');

  // 页面已经出来了，再开始把《帝女花》整首慢慢下载；不让它抢首屏
  setTimeout(() => {
    if (sound && sound.isEnabled()) sound.preload();
  }, 700);

  if (sound.isSupported()) {
    if (!sound.isEnabled()) {
      el.tip.textContent = '声音关着，点这里打开';
    } else if (!sound.isUnlocked()) {
      el.tip.textContent = '点我一下，开锣有声音';
    }
  }

  const { wrap, bubble } = bubbleEl('ip');
  el.log.appendChild(wrap);
  scrollLog();
  await typeInto(bubble, IP.greeting, 22);

  renderChips(IP.chips || []);
  // 声音还没解锁时留着「点我一下」的提示，等真正出声（或被静音）后再收起来
  if (!sound.isSupported() || (sound.isEnabled() && sound.isUnlocked())) {
    setTimeout(() => el.tip.classList.add('hide'), 3600);
  }

  // 空闲时把侧面/背面悄悄下好，点「转身」不卡
  setTimeout(() => {
    VIEWS.slice(1).forEach((v) => preloadImage(heroUrl(v.file)));
  }, 1500);
}

/* -------------------- 事件 -------------------- */

el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  ask(el.input.value);
});

el.input.addEventListener('focus', () => {
  setTimeout(scrollLog, 260);
});

el.turn.addEventListener('click', () => {
  el.tip.classList.add('hide');
  turn();
});

if (el.soundBtn) {
  el.soundBtn.addEventListener('click', () => {
    // 还没真正放出过声音时，第一次点喇叭是“开始播放”，不是“关掉”
    if (sound.isEnabled() && !sound.isUnlocked()) {
      sound.unlock();
      el.tip.classList.add('hide');
      toast('声音开了，《帝女花》小声跟着。');
      return;
    }
    const on = sound.toggle();
    toast(on ? '声音开了，《帝女花》小声跟着。' : '声音关了。');
    if (on) el.tip.classList.add('hide');
  });
}

// 底部提示本身也可以点：静音时点它直接打开声音，没解锁时点它开始播放
if (el.tip) {
  el.tip.addEventListener('click', () => {
    if (!sound.isEnabled()) {
      sound.setEnabled(true);
      toast('声音开了，《帝女花》小声跟着。');
      el.tip.classList.add('hide');
      return;
    }
    if (!sound.isUnlocked()) sound.unlock();
    if (sound.isUnlocked()) el.tip.classList.add('hide');
  });
}

// 第一次碰屏幕或按键盘时解锁音频（点声音按钮本身除外，交给它的 click 处理）
function unlockFromEvent(e) {
  const t = e.target;
  if (t && t.closest && t.closest('#soundBtn')) return;
  const was = sound.isUnlocked();
  sound.unlock();
  if (!was && sound.isUnlocked()) el.tip.classList.add('hide');
}
['pointerdown', 'touchstart', 'touchend', 'click'].forEach((type) => {
  document.addEventListener(type, unlockFromEvent, { capture: true, passive: true });
});
document.addEventListener('keydown', unlockFromEvent, { capture: true });

// 微信内置浏览器允许在桥接就绪后直接出声；再借一次 getNetworkType 调用兜底
function weixinUnlock() {
  if (!window.WeixinJSBridge) return;
  const was = sound.isUnlocked();
  sound.unlock();
  if (!was && sound.isUnlocked()) el.tip.classList.add('hide');
  try {
    window.WeixinJSBridge.invoke('getNetworkType', {}, () => sound.unlock());
  } catch (e) {
    /* 没有桥接调用权限就只靠上面的 unlock */
  }
}
document.addEventListener('WeixinJSBridgeReady', weixinUnlock, false);
if (window.WeixinJSBridge) setTimeout(weixinUnlock, 0);

el.beads.addEventListener('click', tapBeads);

el.hero.addEventListener('pointerdown', poke, { passive: true });
el.hero.addEventListener('animationend', () => el.hero.classList.remove(...ACTS));

el.billClose.addEventListener('click', closeBill);
el.billSave.addEventListener('click', saveBill);
el.billReset.addEventListener('click', resetBeads);
el.billModal.addEventListener('click', (e) => {
  if (e.target === el.billModal) closeBill();
});
if (el.browseBtn) el.browseBtn.addEventListener('click', openBrowse);
if (el.browseClose) el.browseClose.addEventListener('click', closeBrowse);
if (el.browseModal) {
  el.browseModal.addEventListener('click', (e) => {
    if (e.target === el.browseModal) closeBrowse();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (el.browseModal && !el.browseModal.hidden) closeBrowse();
  else if (el.billModal && !el.billModal.hidden) closeBill();
});

// 手指滑动 / 滚轮也算上手了，把提示收掉；但声音还没打开/解锁时提示要留着
const canHideTip = () => !sound.isSupported() || (sound.isEnabled() && sound.isUnlocked());
el.stage.addEventListener('pointermove', () => { if (canHideTip()) el.tip.classList.add('hide'); }, { passive: true, once: true });
el.stage.addEventListener('wheel', () => { if (canHideTip()) el.tip.classList.add('hide'); }, { passive: true, once: true });

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && canHideTip()) el.tip.classList.add('hide');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('离线缓存没启用', err));
  });
}

initBeads();
buildSpots();
boot();
