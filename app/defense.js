/**
 * 防守引擎：给定「别人立直打过的牌河」和「自己的手牌」，
 * 算出每张自己手上的牌有多安全。
 *
 * 安全性排序（简化但实用）：
 *   1. 现物（牌河里出现过同种牌）—— 100% 安全，绝不会放立直家的炮
 *   2. 筋（立直家牌河里有两侧的牌）—— 相对安全，但不是绝对
 *   3. 对筋（跨越立直家之前打过的牌）—— 中等
 *   4. 其他 —— 危险
 *
 * 字牌：牌河里有的现物最安全；没出现过的字牌危险（役牌更危险）。
 */
import { HONOR_START, suitOf, rankOf, isHonor } from './engine/tiles.js';

/** 立直家的牌河 → 安全检查 */
export function buildSafety(river) {
  const seen = new Set(river); // 牌河出现过的牌索引

  // 某张牌 w 的安全等级：0 最安全（现物），数字越大越危险
  function level(w) {
    if (seen.has(w)) return 0; // 现物
    if (isHonor(w)) {
      const idx = w - HONOR_START;
      // 役牌（白發中 4-6 位）且一张都没出过 → 最危险
      if (idx >= 4) return 5;
      // 客风等字牌，没出过也不算安全
      return 4;
    }
    const suit = suitOf(w);
    const r = rankOf(w); // 1-9
    // 筋：若牌河有 r-3 或 r+3 的牌视为筋
    const same = (rank) => suit * 9 + (rank - 1);
    const has = (rank) => rank >= 1 && rank <= 9 && seen.has(same(rank));
    // 1/9 的筋是 4/6
    if (r === 1) return has(4) ? 1 : 3;
    if (r === 9) return has(6) ? 1 : 3;
    // 2/8 的筋是 5
    if (r === 2) return has(5) ? 1 : 3;
    if (r === 8) return has(5) ? 1 : 3;
    // 3/7 的筋是 6/4
    if (r === 3) return has(6) ? 1 : 2;
    if (r === 7) return has(4) ? 1 : 2;
    // 4/6 的筋是 7/1、3/9
    if (r === 4) return has(7) ? 1 : 2;
    if (r === 6) return has(3) ? 1 : 2;
    // 5 中张：筋是 2/8
    if (r === 5) return has(2) || has(8) ? 1 : 2;
    return 3;
  }

  return { level, seen };
}

export function safetyLabel(lv) {
  switch (lv) {
    case 0:
      return '现物（绝对安全）';
    case 1:
      return '筋（较安全）';
    case 2:
      return '中张（有风险）';
    case 3:
      return '无筋（危险）';
    case 4:
      return '客风字牌（有风险）';
    case 5:
      return '役牌（最危险）';
    default:
      return '未知';
  }
}

/**
 * 从自己的 14 张手牌里挑出安全度最高的几张，用于出防守题。
 * @returns 按安全度排序的候选打牌 [{tile, level, label}]
 */
export function rankDefense(hand14, river) {
  const { level } = buildSafety(river);
  const out = [];
  for (let t = 0; t < 34; t++) {
    if (!hand14[t]) continue;
    const lv = level(t);
    out.push({ tile: t, level: lv, label: safetyLabel(lv) });
  }
  out.sort((a, b) => a.level - b.level || a.tile - b.tile);
  return out;
}

/* ============================================================
 * 兜牌（ベタオリ 的中间态）：不完全弃和，打安全牌待机，保留进攻可能
 * ============================================================ */

/**
 * 判断是否应该「兜牌」而不是「完全弃和」或「硬冲」。
 *
 * 兜牌的成立条件：
 *   - 自己还没听牌（听牌就直接进攻或弃和，不存在兜牌）
 *   - 有安全牌可打（现物或筋）
 *   - 手牌没烂到必须弃和（向听 ≤ 2，还有救）
 *
 * @param {number} shanten 当前向听数
 * @param {Array} ranked  rankDefense 的结果（按安全度排序）
 * @param {number} turn 巡目
 * @returns {{recommend:'betaori'|'attack'|'fold', reason:string, safeCount:number}}
 */
export function decideBetaori(shanten, ranked, turn = 8) {
  const safeTiles = ranked.filter((r) => r.level <= 1); // 现物 + 筋
  const safeCount = safeTiles.length;

  if (shanten <= 0) {
    return {
      recommend: 'attack',
      reason: '已经听牌，优先和牌，不需要兜牌',
      safeCount,
    };
  }

  if (shanten >= 3) {
    return {
      recommend: 'fold',
      reason: `向听太远（${shanten} 向听），直接弃和更稳`,
      safeCount,
    };
  }

  // 1~2 向听：兜牌
  if (safeCount >= 2) {
    return {
      recommend: 'betaori',
      reason: `还有 ${shanten} 向听，手里有 ${safeCount} 张安全牌，可以边打安全牌边等进张`,
      safeCount,
    };
  }

  // 安全牌不够
  return {
    recommend: 'fold',
    reason: `安全牌只有 ${safeCount} 张，撑不到和牌，直接弃和`,
    safeCount,
  };
}

/**
 * 兜牌时该打哪张：
 * 优先打「安全且不影响向听」的牌；如果没有，打最安全的。
 *
 * @param {number[]} hand14 手牌（14 张，点数数组）
 * @param {Array} ranked rankDefense 结果
 * @param {number} meldCount 副露数
 * @param {Function} analyzeFn 分析函数（返回 {rows}）
 */
export function pickBetaoriDiscard(hand14, ranked, meldCount, analyzeFn) {
  // 兜牌需要 14 张（摸牌后打牌前）
  const total = hand14.reduce((a, b) => a + b, 0);
  if (total !== 14 - 3 * (meldCount || 0)) return null;
  const res = analyzeFn(hand14, meldCount);
  if (!res) return null;
  const safetyOf = new Map(ranked.map((r) => [r.tile, r.level]));
  const currentShanten = res.rows[0]?.shanten ?? 99;

  // 兜牌的优先级：安全第一 → 保持向听第二 → 进张第三
  // 1) 先看安全牌（现物/筋）中有没有能保持向听的
  const rowsWithSafety = res.rows.map((r) => ({ ...r, safety: safetyOf.get(r.discard) ?? 9 }));
  const safeRows = rowsWithSafety.filter((r) => r.safety <= 1);

  if (safeRows.length) {
    // 安全牌里优先选保持向听的
    const keep = safeRows.filter((r) => r.shanten === currentShanten);
    const pool = keep.length ? keep : safeRows;
    const best = pool.sort((a, b) => a.safety - b.safety || b.total - a.total)[0];
    return { tile: best.discard, safety: best.safety, keepShanten: best.shanten === currentShanten };
  }

  // 2) 没有安全牌：打最安全的一档，哪怕掉向听
  const sorted = rowsWithSafety.sort((a, b) => a.safety - b.safety);
  const best = sorted[0];
  return best
    ? { tile: best.discard, safety: best.safety, keepShanten: best.shanten === currentShanten }
    : null;
}
