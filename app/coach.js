/**
 * 教练层：在引擎之上生成「打牌评分 + 讲解 + 错题归因」。
 * 纯函数，浏览器 / Node 通用。
 */
import { shanten } from './engine/shanten.js';
import { discardUkeire, waitingTiles } from './engine/waits.js';
import { normalizeHand, totalTiles, HONOR_START, rankOf, suitOf, isTerminal, NUM_TILE_TYPES } from './engine/tiles.js';
import { ukeireWithShape } from './engine/shape.js';

const SUIT_CHAR = ['m', 'p', 's', 'z'];
const NAMES_Z = ['东', '南', '西', '北', '白', '发', '中'];

/** 牌索引 → 显示名，如 "3m"→"3万"、"31"→"中" */
export function tileName(idx) {
  if (idx >= HONOR_START) return NAMES_Z[idx - HONOR_START] ?? '?';
  const suit = SUIT_CHAR[suitOf(idx)];
  return `${rankOf(idx)}${suit === 'm' ? '万' : suit === 'p' ? '筒' : '索'}`;
}

/** 牌索引 → 紧凑记法，如 3m / 5s / E */
export function tileKey(idx) {
  const s = suitOf(idx);
  if (s === 3) return ['E', 'S', 'W', 'N', 'P', 'F', 'C'][idx - HONOR_START] ?? '?';
  return `${rankOf(idx)}${SUIT_CHAR[s]}`;
}

/** 紧凑串 "123m456p" → 计数数组 */
export function parseHand(str) {
  const h = new Array(NUM_TILE_TYPES).fill(0);
  let digits = [];
  for (const ch of str) {
    if (/[0-9]/.test(ch)) {
      digits.push(Number(ch));
    } else if (SUIT_CHAR.includes(ch.toLowerCase())) {
      const s = SUIT_CHAR.indexOf(ch.toLowerCase());
      for (const d of digits) {
        if (d === 0) continue;
        const idx = s * 9 + (d - 1);
        if (s === 3) {
          if (d >= 1 && d <= 7) h[HONOR_START + d - 1] += 1;
        } else {
          h[idx] += 1;
        }
      }
      digits = [];
    } else if (ch === 'z') {
      for (const d of digits) if (d >= 1 && d <= 7) h[HONOR_START + d - 1] += 1;
      digits = [];
    } else if (/[\s,，]/.test(ch)) {
      digits = [];
    }
  }
  return h;
}

/** 计数数组 → 紧凑串（按花色分组），例如 "123456m789p" */
export function handToString(h) {
  const hh = normalizeHand(h);
  let out = '';
  for (const s of [0, 1, 2, 3]) {
    let part = '';
    const start = s === 3 ? HONOR_START : s * 9;
    const end = s === 3 ? NUM_TILE_TYPES : start + 9;
    for (let i = start; i < end; i++) {
      for (let k = 0; k < hh[i]; k++) part += String(rankOf(i));
    }
    if (part) out += part + SUIT_CHAR[s];
  }
  return out;
}

/** 牌型分类，用于讲解和错题归因 */
export function classifyTile(idx) {
  const s = suitOf(idx);
  if (s === 3) return idx >= HONOR_START + 4 ? '役牌/字牌' : '字牌';
  const r = rankOf(idx); // 1-9
  if (r === 1 || r === 9) return '老头牌';
  if (r === 2 || r === 8) return '中张';
  if (r === 3 || r === 4 || r === 5 || r === 6 || r === 7) return '中张中心';
  return '中张';
}

/**
 * 一手 14 张牌的全部打牌评估。
 * 返回按「向听升序、进张降序」排序的数组，第一项即最优一手。
 */
export function analyze(hand14, meldCount = 0, opts = {}) {
  const h = normalizeHand(hand14);
  const rows = discardUkeire(h, meldCount);
  if (!rows.length) return null;
  const best = rows[0];
  // 打掉某张后的 13 张手牌，算好形进张
  const shapeFor = (discardTile) => {
    const c = h.slice();
    c[discardTile] -= 1;
    const list = ukeireWithShape(c);
    let good = 0;
    for (const x of list) if (x.good) good += x.count;
    return { good, list };
  };
  const countInRange = (counts, doraTiles, discard) => {
    let n = 0;
    const set = new Set(doraTiles);
    for (let i = 0; i < 34; i++) {
      if (!set.has(i)) continue;
      let c = counts[i];
      if (i === discard) c -= 1;
      n += Math.max(0, c);
    }
    return n;
  };
  const countYakuhai = (counts, roundWind, seatWind, discard) => {
    let n = 0;
    for (const w of [31, 32, 33, roundWind, seatWind]) {
      if (w === undefined || w === null) continue;
      let c = counts[w] || 0;
      if (w === discard) c -= 1;
      if (c >= 2) n += 1; // 对子及以上视为有效役牌资源
    }
    return n;
  };
  const out = rows.map((r) => {
    const loseTotal = Math.max(0, best.total - r.total);
    const mine = new Set(r.ukeire.map((x) => x.tile));
    const bestSet = new Set(best.ukeire.map((x) => x.tile));
    const lost = [...bestSet].filter((t) => !mine.has(t));
    const gained = [...mine].filter((t) => !bestSet.has(t));
    return {
      discard: r.discard,
      discardName: tileName(r.discard),
      discardKey: tileKey(r.discard),
      category: classifyTile(r.discard),
      shanten: r.shanten,
      total: r.total,
      loseTotal,
      lost,
      gained,
      goodTotal: shapeFor(r.discard).good,
      // 打点相关：手里留着的宝牌 / 役牌数量
      doraCount: countInRange(h, opts.doraTiles || [], r.discard),
      yakuCount: countYakuhai(h, opts.roundWind, opts.seatWind, r.discard),
      isBest: r.discard === best.discard && r.shanten === best.shanten,
      // 进张数相同视为并列正确（精度内等价）
      isEquivalent: r.shanten === best.shanten && r.total >= best.total - 1,
      sameRank: r.shanten === best.shanten,
    };
  });
  return { best, rows: out, handString: handToString(h) };
}

/** 打错时的归因：用户选的牌 vs 最优牌 */
export function explainMistake(mine, best) {
  const b = best;
  if (!mine) return '没有记录你的选择。';
  if (mine.discard === b.discard) {
    return `你选了 ${mine.discardName}，与最优一致。`;
  }
  if (mine.shanten > b.shanten) {
    return `你打 __${mine.discard}__ 后变成 ${mine.shanten} 向听，而打 __${b.discard}__ 是 ${b.shanten} 向听：这张多退了一手，速度直接慢一巡。`;
  }
  const diff = mine.loseTotal;
  const parts = [];
  parts.push(`你打 __${mine.discard}__，最优是打 __${b.discard}__。`);
  parts.push(`进张 ${mine.total} 张 vs ${b.total} 张，少 ${diff} 张。`);
  if (mine.lost.length) parts.push(`丢掉的进张：${mine.lost.slice(0, 8).map((t) => `__${t}__`).join('')}${mine.lost.length > 8 ? '…' : ''}。`);
  if (mine.gained.length) parts.push(`换来的是：${mine.gained.slice(0, 6).map((t) => `__${t}__`).join('')}（通常不值得换）。`);
  if (mine.category === '中张' && diff > 4) parts.push('你在打中张，中张是最容易形成两面的牌，除非有更好理由，一般不要先切。');
  if (mine.category === '中张中心' && diff > 4) parts.push('这张是中心牌，两面进张最多，先切它通常要付出速度代价。');
  if ((mine.category === '字牌' || mine.category === '役牌/字牌') && diff <= 2) parts.push('字牌切得没错，差距很小，属于精度范围。');
  return parts.join('');
}

/**
 * 生成讲解：为什么最优牌是对的。
 * 完全由引擎数据推导，不做猜测。
 */
export function explainBest(result) {
  const { best, rows } = result;
  const b = rows[0];
  const second = rows.find((r) => !r.isBest);
  const lines = [];
  lines.push(`最优：打 __${b.discard}__（${b.shanten} 向听，进张 ${b.total} 张，好形 ${b.goodTotal} 张）。`);
  if (second) {
    lines.push(`次优：打 __${second.discard}__，${second.total} 张（少 ${second.loseTotal} 张）。`);
  }
  if (b.doraCount) lines.push(`打 __${b.discard}__ 后手里保留宝牌 ${b.doraCount} 张，打点更高。`);
  if (b.yakuCount) lines.push(`还保留 ${b.yakuCount} 组役牌资源（中/发/白/场风/自风）。`);
  const shapes = result.best.ukeire.slice(0, 6).map((x) => `__${x.tile}__×${x.count}`).join('  ');
  if (shapes) lines.push(`主要进张：${shapes}。`);
  const rankGroups = new Map();
  for (const r of rows) rankGroups.set(r.shanten, (rankGroups.get(r.shanten) || 0) + 1);
  const multi = [...rankGroups.values()].some((n) => n > 1);
  if (multi) lines.push('有几种打牌向听相同，比的是进张数：张数多的路线更快。');
  return lines;
}

/** 统计弱点：按牌型分类归因 */
export function summarizeMistakes(history) {
  const stat = { total: 0, wrong: 0, byCategory: {}, totalLost: 0 };
  for (const item of history) {
    stat.total += 1;
    if (item.correct) continue;
    stat.wrong += 1;
    stat.totalLost += item.loseTotal || 0;
    const c = item.category || '未知';
    stat.byCategory[c] = (stat.byCategory[c] || 0) + 1;
  }
  stat.accuracy = stat.total ? Math.round(((stat.total - stat.wrong) / stat.total) * 100) : 0;
  return stat;
}

export { shanten, waitingTiles };
