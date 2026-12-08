/**
 * 立直相关的纯规则判断。
 *
 * 这里只做「给定数据 → 能不能 / 为什么不能」，不读 SimGame 的状态，
 * 方便单测，也让 sim.js 的状态机只管流程。
 */
import { waitingTiles } from '../engine/waits.js';

/** 立直不能宣告的原因；可以直接宣告时返回 null。 */
export function riichiBlocker({ riichi, meldCount, handSize, score, wallCount }) {
  if (riichi) return '已经立直';
  if (meldCount > 0) return '有副露（立直必须门清）';
  if (handSize !== 14) return '还没摸牌';
  if (score < 1000) return '点数不足 1000';
  if (wallCount < 4) return '牌山剩不到 4 张';
  return null;
}

/**
 * 这一巡是否有能保持听牌的打法。
 * @param {number[]} counts 34 张计数（14 张手牌）
 * @returns {boolean}
 */
export function hasRiichiKeepingDiscard(counts) {
  for (let t = 0; t < 34; t++) {
    if (!counts[t]) continue;
    const c = counts.slice();
    c[t] -= 1;
    if (waitingTiles(c, 0).length > 0) return true;
  }
  return false;
}

/**
 * 打掉 tile 之后是否仍听牌（立直宣言牌 / 立直中的摸切都用它）。
 * @param {number[]} counts 打牌前的手牌计数
 * @param {number} tile 34 归一化牌
 * @param {number} meldCount
 */
export function discardKeepsTenpai(counts, tile, meldCount = 0) {
  if (!counts[tile]) return false;
  const c = counts.slice();
  c[tile] -= 1;
  return waitingTiles(c, meldCount).length > 0;
}

/** 双立直：全场第一巡内（turnCount 是本局第几张打牌，从 0 开始） */
export function isDoubleRiichi(turnCount, playerCount) {
  return turnCount < playerCount;
}
