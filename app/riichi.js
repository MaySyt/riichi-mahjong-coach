/**
 * 立直判断：该立直还是暗听（dama）？
 *
 * 简化但实用的决策树：
 *   1. 听牌张数很多（≥6）且是两面 → 强烈立直
 *   2. 听牌很窄（≤2 张）或单骑/边张 → 通常不立（除非是役无、需要立直才有役）
 *   3. 手里没有别的役 → 必须立直（否则不能和）
 *   4. 已经有好役且打点高 → 可以暗听，保持灵活性
 */
import { evaluateTenpai } from './tenpai.js';
import { shanten } from './engine/shanten.js';
import { isAgari } from './engine/agari.js';

/** 判断手牌是否有「立直以外的役」 */
export function hasNonRiichiYaku(hand14, opts = {}) {
  const { roundWind = 27, seatWind = 28 } = opts;
  // 简化判断：断幺九 / 役牌刻子 / 混一色 / 清一色
  let hasTerminal = false;
  let hasHonor = false;
  let suits = new Set();
  let hasYakuhaiTriplet = false;
  for (let i = 0; i < 34; i++) {
    const n = hand14[i] || 0;
    if (!n) continue;
    if (i >= 27) {
      hasHonor = true;
      if (n >= 3 && (i >= 31 || i === roundWind || i === seatWind)) hasYakuhaiTriplet = true;
    } else {
      const rank = (i % 9) + 1;
      if (rank === 1 || rank === 9) hasTerminal = true;
      suits.add(Math.floor(i / 9));
    }
  }
  const reasons = [];
  if (!hasTerminal && !hasHonor) reasons.push('断幺九');
  if (hasYakuhaiTriplet) reasons.push('役牌');
  // 单一花色：有字牌是混一色，没有字牌是清一色（和牌河里的 1/9 无关）
  if (suits.size === 1) reasons.push(hasHonor ? '混一色' : '清一色');
  return { hasYaku: reasons.length > 0, reasons };
}

/**
 * 立直判断。
 * @returns {{recommend:'riichi'|'dama', reason:string, tenpai:object}}
 */
export function decideRiichi(hand13, opts = {}) {
  const { doraCount = 0, meldCount = 0 } = opts;
  // 有副露就不能立直（立直的前提是门清）
  if (meldCount > 0) {
    return { recommend: 'none', reason: '有副露，不能立直', tenpai: null };
  }
  const tenpai = evaluateTenpai(hand13, []);
  if (!tenpai) {
    return { recommend: 'none', reason: '还没听牌', tenpai: null };
  }
  const { total, shape, waits } = tenpai;
  const yaku = hasNonRiichiYaku(hand13, opts);

  // 没有别的役：必须立直
  if (!yaku.hasYaku) {
    return {
      recommend: 'riichi',
      reason: `手里没有其他役（宝牌不算役），必须立直才能和牌`,
      tenpai,
    };
  }

  const isWide = total >= 6;
  const isNarrow = total <= 2;

  if (isWide && shape === '两面') {
    return {
      recommend: 'riichi',
      reason: `听牌很宽（${total} 张两面），立直增加打点，对手也更难防守`,
      tenpai,
    };
  }
  if (isNarrow) {
    return {
      recommend: 'dama',
      reason: `听牌太窄（${total} 张），立直后别人更容易弃和，不如暗听等换张`,
      tenpai,
    };
  }
  // 中间地带：有役且听牌一般
  return {
    recommend: 'dama',
    reason: `已有役（${yaku.reasons.join('、')}），听牌 ${total} 张不算宽，暗听保留变化`,
    tenpai,
  };
}
