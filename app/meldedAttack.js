/**
 * 副露后的进攻：已经吃/碰过，剩下 11 张暗牌该打哪张？
 *
 * 和普通牌效题的区别：
 *   - 已有副露，手牌结构不同（11 张 + 1 副露）
 *   - 鸣过之后不能立直，缺少门前清役
 *   - 要意识到「已经失去立直」这个事实
 */
import { discardUkeire } from './engine/waits.js';
import { shanten } from './engine/shanten.js';
import { tileName } from './coach.js';

const countTotal = (h) => h.reduce((a, b) => a + b, 0);

/** 生成一个副露后的 11 张手牌 */
function makeMeldedHand() {
  const counts = new Array(34).fill(0);
  // 3 个暗面子 + 1 个搭子 = 11 张（再加 1 副露就是 14）
  let melds = 0;
  let guard = 0;
  while (melds < 3 && guard++ < 300) {
    const suit = Math.floor(Math.random() * 3);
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
  // 再补一张搭子（2 张）
  guard = 0;
  while (countTotal(counts) < 11 && guard++ < 300) {
    const suit = Math.floor(Math.random() * 3);
    const start = Math.floor(Math.random() * 7);
    const ts = [suit * 9 + start, suit * 9 + start + 1];
    if (ts.every((t) => (counts[t] || 0) + 1 <= 4)) {
      counts[ts[0]] += 1;
      counts[ts[1]] += 1;
    }
  }
  if (countTotal(counts) !== 11) return null;
  return counts;
}

/**
 * 生成一道副露后出牌题。
 * @returns {{hand:number[], meldType:string, meldTile:number, options:Array, best:object}}
 */
export function generateMeldedQuestion() {
  for (let tries = 0; tries < 120; tries++) {
    const hand = makeMeldedHand();
    if (!hand) continue;
    const rows = discardUkeire(hand, 1);
    if (!rows.length) continue;
    const best = rows[0];
    if (best.shanten > 3) continue; // 太远
    // 选项取最优 + 若干次优
    const bestShanten = best.shanten;
    const pool = rows.filter((r) => r.shanten === bestShanten);
    if (pool.length < 2) continue;
    const picks = pool.slice(0, 5);
    // 副露类型随机
    const meldType = ['吃', '碰'][Math.floor(Math.random() * 2)];
    return {
      hand,
      meldType,
      options: picks,
      best,
      bestName: tileName(best.discard),
      shanten: best.shanten,
    };
  }
  return null;
}
