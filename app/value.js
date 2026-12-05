/**
 * 打点意识：给「打哪张」加上价值维度。
 *
 * 纯牌效只看进张多少，但实战里：
 *   - 留着宝牌、役牌、赤牌，即使进张少几张也值得
 *   - 一副「有役」的牌比「没役」的牌价值高得多（不能和牌）
 *
 * 本模块给每张打牌算一个「期望价值」：
 *   价值 = 进张数 × 平均打点系数
 * 其中打点系数由手牌里保留的宝牌 / 役牌 / 赤牌估算。
 */
import { HONOR_START, isHonor, rankOf, suitOf } from './engine/tiles.js';

/** 役牌：白發中 + 场风 + 自风 */
const YAKUHAI = new Set([31, 32, 33]);

/**
 * 评估一手牌（打掉某张后）的「潜在打点价值系数」。
 * 只做粗估，用于在进张接近时做取舍判断。
 */
export function valueFactor(hand13, opts = {}) {
  const { roundWind = 27, seatWind = 28, doraTiles = [] } = opts;
  const doraSet = new Set(doraTiles);
  let factor = 1;
  const details = [];

  let doraCount = 0;
  let yakuCount = 0;
  let honorPairs = 0;

  for (let i = 0; i < 34; i++) {
    const n = hand13[i] || 0;
    if (!n) continue;
    if (doraSet.has(i)) {
      doraCount += n;
    }
    if (YAKUHAI.has(i) || i === roundWind || i === seatWind) {
      if (n >= 2) {
        yakuCount += 1;
        if (n >= 3) details.push(`已有 ${n} 张役牌`);
        else honorPairs += 1;
      }
    }
  }

  if (doraCount > 0) {
    factor += doraCount * 0.12;
    details.push(`宝牌 ${doraCount} 张`);
  }
  if (yakuCount > 0) {
    factor += yakuCount * 0.08;
  }
  if (honorPairs > 0) {
    factor += honorPairs * 0.05;
    details.push('役牌对子可以碰');
  }
  // 断幺九倾向：全是中张时价值略高（更容易成役）
  let hasTerminal = false;
  for (let i = 0; i < 34; i++) {
    if (!hand13[i]) continue;
    if (!isHonor(i) && (rankOf(i) === 1 || rankOf(i) === 9)) hasTerminal = true;
    if (isHonor(i)) hasTerminal = true;
  }
  if (!hasTerminal) {
    factor += 0.06;
    details.push('没有幺九，断幺九可能');
  }

  return { factor, details };
}

/**
 * 给打牌结果加上价值：返回每张牌的「有效进张」（进张 × 系数）。
 * @param {Array} rows analyze().rows
 * @param {number[]} hand14 原手牌
 */
export function withValue(rows, hand14, opts = {}) {
  return (rows || []).map((r) => {
    const after = hand14.slice();
    // 防御：discard 越界或手牌里没有这张时不要把自己变成负数 / NaN
    const d = r.discard;
    if (Number.isInteger(d) && d >= 0 && d < after.length && after[d] > 0) after[d] -= 1;
    const { factor, details } = valueFactor(after, opts);
    return {
      ...r,
      valueFactor: factor,
      valueDetails: details,
      expected: Math.round(r.total * factor),
    };
  });
}
