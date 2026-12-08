// 鸣牌（吃 / 碰 / 杠）的纯规则函数。
// 这些逻辑原来散在 app/sim.js 的 findClaimOptions / _applyClaim 里，
// 既难测又容易被改坏（食替范围、吃的三种取法都出过 bug），所以单独抽出来。

/** 牌索引 → 花色（0=万 1=筒 2=索），字牌返回 -1 */
export function suitIndexOf(tile) {
  return tile < 27 ? Math.floor(tile / 9) : -1;
}

/** 牌索引 → 1..9 的点数，字牌返回 1..7（东南西北白发中） */
export function rankIndexOf(tile) {
  return tile < 27 ? (tile % 9) + 1 : tile - 26;
}

export function isHonorTile(tile) {
  return tile >= 27;
}

/**
 * 吃这张牌可以用的两种手牌组合。
 * @param {number} tile 被打出的牌（0..33）
 * @param {number[]} counts 手牌 34 位计数表
 * @returns {number[][]} 每项是两个点数（1..9），按从低到高排列
 */
export function chiCombos(tile, counts) {
  if (isHonorTile(tile)) return [];
  const suit = suitIndexOf(tile);
  const rank = rankIndexOf(tile);
  const has = (r) => r >= 1 && r <= 9 && (counts[suit * 9 + r - 1] || 0) >= 1;
  const out = [];
  // 1) 用 rank-2, rank-1 吃（牌在组合高端）
  if (rank >= 3 && has(rank - 2) && has(rank - 1)) out.push([rank - 2, rank - 1]);
  // 2) 用 rank-1, rank+1 吃（嵌张）
  if (rank >= 2 && rank <= 8 && has(rank - 1) && has(rank + 1)) out.push([rank - 1, rank + 1]);
  // 3) 用 rank+1, rank+2 吃（牌在组合低端）
  if (rank <= 7 && has(rank + 1) && has(rank + 2)) out.push([rank + 1, rank + 2]);
  return out;
}

/**
 * 吃牌后的食替禁止名单（牌索引数组）。
 *   - 现物替：不能马上打出刚吃进的那张；
 *   - 筋替：只有「吃进来的牌在组合的一端」时才有第二禁：
 *       吃低端（2m3m 吃 1m）不能打 4m；吃高端（4m5m 吃 6m）不能打 3m；
 *       嵌张（1m3m 吃 2m）只禁 2m。
 * @param {number} tile 吃进的牌
 * @param {number[]} used 从手牌里用掉的两张
 */
export function kuikaeForbidden(tile, used) {
  const suit = suitIndexOf(tile);
  if (suit < 0) return [tile];
  const ranks = used.map(rankIndexOf).sort((a, b) => a - b);
  const lo = ranks[0];
  const hi = ranks[ranks.length - 1];
  const tRank = rankIndexOf(tile);
  const forb = new Set([tile]);
  if (tRank < lo && hi + 1 <= 9) forb.add(suit * 9 + hi); // 吃低端 → 禁高端+1
  if (tRank > hi && lo - 1 >= 1) forb.add(suit * 9 + lo - 2); // 吃高端 → 禁低端-1
  return [...forb];
}
