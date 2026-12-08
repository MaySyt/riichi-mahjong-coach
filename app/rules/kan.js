/**
 * 杠（暗杠 / 加杠）的纯规则判断。
 *
 * 关键不变量：只有「刚摸完牌」的 14-3m 张才能杠，杠完补一张再打一张，
 * 手牌张数才不会漂。立直中暗杠还要求听牌型不变。
 */

/**
 * 暗杠检查。
 * @param {object} p
 * @param {number} p.handSize 当前手牌张数
 * @param {number} p.meldCount 已有副露数
 * @param {number} p.count 目标牌在手牌里的张数
 * @param {boolean} p.riichi
 * @param {boolean} [p.waitsUnchanged] 立直时才用：杠后听牌型是否不变
 * @returns {string|null} 不能杠的原因，能杠返回 null
 */
export function ankanBlocker({ handSize, meldCount, count, riichi, waitsUnchanged }) {
  if (handSize !== 14 - 3 * meldCount) return '还没摸牌';
  if (count !== 4) return '手里不是 4 张';
  if (riichi && !waitsUnchanged) return '立直后暗杠会改变听牌型';
  return null;
}

/**
 * 加杠检查。
 * @param {object} p
 * @param {number} p.handSize
 * @param {number} p.meldCount
 * @param {number} p.count 目标牌在手牌里的张数
 * @param {boolean} p.hasPon 是否碰过这张
 */
export function kakanBlocker({ handSize, meldCount, count, hasPon }) {
  if (handSize !== 14 - 3 * meldCount) return '还没摸牌';
  if (!hasPon) return '没有碰过这张';
  if (count < 1) return '手里没有这张';
  return null;
}

/**
 * 与听牌型比较：两个等待牌集合完全一致才算「没变」。
 * @param {Set<number>} a
 * @param {Set<number>} b
 */
export function sameWaits(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
