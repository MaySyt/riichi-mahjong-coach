/**
 * 打点训练：练「为了打点愿意牺牲多少进张」。
 *
 * 给出两手都听牌（或都一向听）的选项，问「哪一手打点更高」，
 * 或者给出同一个役的不同完成方式，让你判断最终番数。
 *
 * 简化为两种题型：
 *   A. 给两手牌，问哪手打点高（比较容易）
 *   B. 给一手牌，问大概能做出几番（较难）
 */
import { detectYaku } from './engine/yaku.js';
import { calcScore } from './engine/score.js';
import { resolveRules } from './engine/rules.js';
import { tileName, handToString } from './coach.js';
import { doraFromIndicator } from './engine/tiles.js';

const RULES = resolveRules();

/** 生成一个可和牌形（4 面子 + 雀头），偏向带役的形状 */
function makeHand() {
  const counts = new Array(34).fill(0);
  let melds = 0;
  let guard = 0;
  const suits = [0, 1, 2];
  while (melds < 4 && guard++ < 400) {
    const suit = suits[Math.floor(Math.random() * 3)];
    if (Math.random() < 0.25) {
      const rank = 1 + Math.floor(Math.random() * 9);
      const t = suit * 9 + rank - 1;
      if (counts[t] + 3 <= 4) {
        counts[t] += 3;
        melds++;
      }
    } else {
      const start = Math.floor(Math.random() * 7);
      const ts = [suit * 9 + start, suit * 9 + start + 1, suit * 9 + start + 2];
      if (ts.every((t) => counts[t] < 4)) {
        ts.forEach((t) => (counts[t] += 1));
        melds++;
      }
    }
  }
  guard = 0;
  while (guard++ < 200) {
    const suit = suits[Math.floor(Math.random() * 3)];
    const rank = 1 + Math.floor(Math.random() * 9);
    const t = suit * 9 + rank - 1;
    if (counts[t] + 2 <= 4) {
      counts[t] += 2;
      break;
    }
  }
  return counts;
}

/**
 * 算一手已和牌形的番数与点数。
 *
 * 关键：和牌张不能随机挑。同一手牌用不同的张和牌，番数会不一样
 * （平和/一杯口/三色同顺都可能差 1 番），随机会让「哪手打点高」变成
 * 一道没有确定答案的题。这里枚举所有可能的和牌张，取打点最高的一种。
 */
export function scoreHand(hand, opts = {}) {
  const { doraIndicator = 0, isRiichi = true, isTsumo = false } = opts;
  const total = hand.reduce((a, b) => a + b, 0);
  if (total !== 14) return null;
  const owned = [];
  for (let i = 0; i < 34; i++) if (hand[i]) owned.push(i);
  const dora = doraFromIndicator(doraIndicator);
  let best = null;
  for (const winTile of owned) {
    const ctx = {
      hand: hand.slice(),
      melds: [],
      winTile,
      isTsumo,
      roundWind: 27,
      seatWind: 28,
      isRiichi,
      isDoubleRiichi: false,
      isIppatsu: false,
      isChankan: false,
      isRinshan: false,
      isHaitei: false,
      isHoutei: false,
      isTenhou: false,
      isChiihou: false,
      doraIndicators: [doraIndicator],
      uraIndicators: [],
      redCount: 0,
    };
    let y;
    try {
      y = detectYaku(ctx, RULES);
    } catch {
      continue;
    }
    if (!y || !y.hasYaku || !y.totalHan) continue;
    let sc;
    try {
      sc = calcScore({ han: y.totalHan, fu: y.fu, isDealer: false, isTsumo: false }, RULES);
    } catch {
      continue;
    }
    const cand = {
      han: y.totalHan,
      fu: y.fu,
      points: sc.payments.ron,
      yaku: (y.list || []).map((x) => `${x.name}${x.han}番`),
      winTile,
      dora,
    };
    // 先比番数，再比点数（同番不同符时点数更高者才是「打点高」）
    if (!best || cand.han > best.han || (cand.han === best.han && cand.points > best.points)) {
      best = cand;
    }
  }
  return best;
}

/**
 * 生成一道「哪手打点更高」的题。
 */
export function generateValueQuestion() {
  for (let tries = 0; tries < 120; tries++) {
    const h1 = makeHand();
    const h2 = makeHand();
    if (h1.reduce((a, b) => a + b, 0) !== 14) continue;
    if (h2.reduce((a, b) => a + b, 0) !== 14) continue;
    const doraInd = Math.floor(Math.random() * 34);
    const r1 = scoreHand(h1, { doraIndicator: doraInd });
    const r2 = scoreHand(h2, { doraIndicator: doraInd });
    if (!r1 || !r2) continue;
    // 必须能分出高下：按「实际拿到的点数」比较，同点则换一手
    if (r1.points === r2.points) continue;
    const higher = r1.points > r2.points ? 1 : 2;
    return {
      hands: [h1, h2],
      results: [r1, r2],
      doraIndicator: doraInd,
      dora: r1.dora,
      answer: higher, // 1 或 2
      doraName: tileName(r1.dora),
      indName: tileName(doraInd),
    };
  }
  return null;
}

export { handToString };
