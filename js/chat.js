// 本地问答匹配：关键词 + 去口头语后的核心句 + 字符二元组相似度。
// 不联网，不走模型。
const PUNCT = /[\s，。！？、,.!?~～…—\-_:：;；"'“”‘’()（）\[\]【】《》<>\/\\|]+/g;

export const norm = (s) => (s || '').toLowerCase().replace(PUNCT, '');

// 把「粤剧有什么特点」「水袖是什么」「我在广州哪里能看」这类问法，
// 削成「粤剧特点」「水袖」「我在广州看」，好跟知识库里的短词对上。
// 只在整句够长时启用；削完不足两个字就退回原句，避免短词乱撞。
export function core(s) {
  const raw = norm(s);
  if (!raw) return '';
  let t = raw
    .replace(/用什么|用啥/g, '')
    .replace(/为什么|为啥/g, '')
    .replace(/有什么|有哪些|是什么|什么样|怎么样|怎么|怎样|如何|什么|哪些|哪个|哪里|哪儿|在哪|多少|啥/g, '')
    .replace(/可不可以|能不能|请问|我想问一下|我想问|我想知道|想知道|帮我看看|帮我看一下|帮我看下|看一下|看下|告诉我|介绍一下|介绍下|介绍|说说|讲讲|聊聊|关于|可以|一下/g, '')
    .replace(/不同|不一样|差别|差异|分别/g, '区别')
    .replace(/[吗呢啊呀吧了的地得嘛哦]/g, '')
    .replace(/能/g, '');
  if (t.length < 2) return raw;
  return t;
}

function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const k = s.slice(i, i + 2);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

function dice(a, b) {
  if (!a || !b) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let ta = 0;
  let tb = 0;
  A.forEach((v) => (ta += v));
  B.forEach((v) => (tb += v));
  A.forEach((v, k) => {
    if (B.has(k)) inter += Math.min(v, B.get(k));
  });
  return ta + tb ? (2 * inter) / (ta + tb) : 0;
}

export function buildIndex(entries) {
  return entries
    .filter((e) => e && e.a)
    .map((e) => {
      const rawKeys = [...new Set((e.keys || []).map(norm).filter((k) => k.length >= 1))];
      const coreKeys = [
        ...new Set(
          [...(e.keys || []).map(core), ...rawKeys.map(core)].filter(
            (k) => k.length >= 2 && !rawKeys.includes(k)
          )
        ),
      ];
      return {
        ...e,
        _keys: rawKeys,
        _ckeys: coreKeys,
        _tags: [...new Set((e.tags || []).map(norm).filter((k) => k.length >= 2))],
        _q: norm(e.q || ''),
        _cq: core(e.q || ''),
      };
    });
}

export function match(index, raw) {
  const t = norm(raw);
  if (!t) return null;
  const c = core(raw);
  const forms = c !== t ? [t, c] : [t];

  let best = null;
  let bestScore = 0;

  for (const e of index) {
    let keyScore = 0;
    let backScore = 0;

    const check = (keys, weight) => {
      for (const k of keys) {
        for (const q of forms) {
          if (q.includes(k)) {
            keyScore = Math.max(keyScore, weight + Math.min(k.length, 8) * 0.22);
          } else if (k.includes(q) && q.length >= 2) {
            backScore = Math.max(backScore, 0.55);
          }
        }
      }
    };
    check(e._keys, 1.5);
    check(e._ckeys, 1.45);

    let tagScore = 0;
    for (const tag of e._tags) {
      if (forms.some((q) => q.includes(tag))) tagScore += 0.4;
    }

    let sim = 0;
    for (const q of forms) {
      sim = Math.max(sim, dice(q, e._q), e._cq ? dice(q, e._cq) : 0);
    }

    const sc = keyScore + backScore + tagScore + sim * 1.1;
    if (sc > bestScore) {
      bestScore = sc;
      best = e;
    }
  }

  const threshold = t.length <= 3 ? 1.15 : 0.95;
  if (!best || bestScore < threshold) return null;
  return { entry: best, score: bestScore };
}

export function pick(index, n, exclude) {
  const pool = index.filter((e) => !exclude || !exclude.has(e.id));
  const out = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
