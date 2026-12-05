/**
 * 效率训练（连续摸打）：模拟真实的一巡一巡。
 *
 * 流程：
 *   发 13 张 → 摸一张（14 张）→ 你点一张打出 → 记录本巡评分 → 再摸 → ...
 *   直到听牌/和牌/牌山摸完。
 *
 * 和单题训练的区别：
 *   - 连续，不换手牌，能感受「一手牌是怎么打坏的」
 *   - 每巡都评分，最后给出整局统计（平均分、劣手数）
 */
import { analyze } from './coach.js';
import { shanten } from './engine/shanten.js';
import { parseHand, tileName } from './coach.js';
import { doraFromIndicator } from './engine/tiles.js';

/** 找边张：12/89 型，听成 3/7 属于边张（非两面），牌效上略差 */
function findPenchan(counts) {
  const bad = [];
  for (let s = 0; s < 3; s++) {
    const a = counts[s * 9]; // 1
    const b = counts[s * 9 + 1]; // 2
    if (a >= 1 && b >= 1) bad.push('边张 12 等 3');
    const y = counts[s * 9 + 7]; // 8
    const z = counts[s * 9 + 8]; // 9
    if (y >= 1 && z >= 1) bad.push('边张 89 等 7');
  }
  return bad;
}

export class EfficiencyRun {
  constructor(opts = {}) {
    this.suitWeights = opts.suitWeights || [1, 1, 1];
    this.includeHonors = opts.includeHonors !== false;
    this.history = [];
    // 对局信息
    this.doraIndicator = Math.floor(Math.random() * 34);
    this.doraTiles = [doraFromIndicator(this.doraIndicator)];
    this.roundWind = 27; // 东
    this.seatWind = Math.random() < 0.25 ? 27 : 28;
    this.reset();
  }

  reset() {
    this.wall = this.buildWall();
    this.hand = [];
    for (let i = 0; i < 13; i++) this.hand.push(this.draw());
    this.hand.sort((a, b) => a - b);
    this.drawn = null;
    this.turn = 0;
    this.over = false;
    this.finishedBy = null;
    this.tsumoWin = false;
    this.turns = [];
    this.next();
  }

  buildWall() {
    const wall = [];
    for (let i = 0; i < 34; i++) {
      if (i >= 27 && !this.includeHonors) continue;
      for (let k = 0; k < 4; k++) wall.push(i);
    }
    // 洗牌
    for (let i = wall.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [wall[i], wall[j]] = [wall[j], wall[i]];
    }
    return wall;
  }

  draw() {
    if (!this.wall.length) return null;
    return this.wall.pop();
  }

  /** 摸下一张 */
  next() {
    if (this.over) return;
    const t = this.draw();
    this.tsumoWin = false;
    if (t === null) {
      this.over = true;
      return;
    }
    this.drawn = t;
    this.turn += 1;
    // 把摸到的牌加入 hand，使 hand 始终表示当前 14 张
    this.hand.push(t);
    this.hand.sort((a, b) => a - b);
    const counts = new Array(34).fill(0);
    for (const x of this.hand) counts[x] += 1;
    this.current = counts; // 14 张
    this.analysis = analyze(counts, 0, {
      doraTiles: this.doraTiles,
      roundWind: this.roundWind,
      seatWind: this.seatWind,
    });
    this.beforeShanten = shanten(this.counts13(), 0);
    // 摸到的牌直接成和（自摸）：14 张的向听为 -1。这里先记下来，
    // 等玩家打出这一巡后再结算，保证日志里仍然有本巡记录。
    this.tsumoWin = shanten(counts, 0) === -1;
  }

  counts13() {
    const c = new Array(34).fill(0);
    for (const x of this.hand) c[x] += 1;
    return c;
  }

  /** 打出一张 tile */
  play(tile, handIndex) {
    if (this.over || this.turn === 0) return null;
    // 关键：先保存本巡（14 张）的分析结果，后续 next() 会覆盖 this.analysis
    const snapshot = this.analysis;
    const rows = snapshot.rows;
    const best = rows[0];
    const chosen = rows.find((r) => r.discard === tile);
    if (!chosen) return null;

    // hand 存的是「当前 14 张」，移除打出的那一张。
    // 优先用界面传入的索引（同种牌有多张时区分），否则取第一张该种牌。
    let idx = -1;
    if (Number.isInteger(handIndex) && this.hand[handIndex] === tile) idx = handIndex;
    else idx = this.hand.indexOf(tile);
    if (idx < 0) return null;
    this.hand.splice(idx, 1);
    this.hand.sort((a, b) => a - b);
    const drawn = this.drawn;

    const result = {
      turn: this.turn,
      drawn,
      played: tile,
      playedName: tileNameOf(tile),
      best: best.discard,
      bestName: best.discardName,
      lose: chosen.loseTotal,
      total: chosen.total,
      bestTotal: best.total,
      shantenAfter: chosen.shanten,
      bestShanten: best.shanten,
      isBest: chosen.discard === best.discard,
      equivalent: chosen.isEquivalent,
    };
    this.turns.push(result);

    // 结束条件：13 张的向听只可能是 0（听牌）或更大；
    // 真正的和牌（-1）只可能出现在摸牌后的 14 张上，所以用 this.tsumoWin。
    const s = shanten(this.counts13(), 0);
    if (this.tsumoWin) {
      this.over = true;
      this.finishedBy = 'agari';
    } else if (s === 0) {
      this.over = true;
      this.finishedBy = 'tenpai';
    } else {
      this.next();
    }
    return result;
  }

  summary() {
    const n = this.turns.length;
    // 键必须和正常返回完全一致，否则 main.js 在 0 巡时会读到 undefined
    if (!n) {
      return {
        turns: 0,
        avgLose: 0,
        bestRate: 0,
        bad: 0,
        finishedBy: this.finishedBy || 'wall',
        finalHand: this.hand.slice(),
      };
    }
    let totalLose = 0;
    let bestCount = 0;
    let badCount = 0;
    for (const t of this.turns) {
      totalLose += t.lose;
      if (t.isBest || t.equivalent) bestCount += 1;
      if (t.lose >= 5 || t.shantenAfter > t.bestShanten) badCount += 1;
    }
    return {
      turns: n,
      avgLose: +(totalLose / n).toFixed(1),
      bestRate: Math.round((bestCount / n) * 100),
      bad: badCount,
      finishedBy: this.finishedBy || 'wall',
      finalHand: this.hand.slice(),
    };
  }
}

function tileNameOf(idx) {
  const HONOR = ['东', '南', '西', '北', '白', '发', '中'];
  if (idx >= 27) return HONOR[idx - 27];
  const suit = ['万', '筒', '索'][Math.floor(idx / 9)];
  return `${(idx % 9) + 1}${suit}`;
}

export { findPenchan };
