/**
 * 鸣牌判断：别人打出一张牌，吃/碰/杠/过，哪个选择更快？
 *
 * 做法：把「鸣牌后的手牌」和「不鸣牌的手牌」分别算向听与进张，直接对比。
 * 鸣牌会让手牌少 1 张（副露用掉 3 张，明牌 1 张来自对手），
 * 暗牌从 13 张变成 10 张 + 1 副露（等价于 13 - 3 = 10 张）。
 */
import { shanten } from './engine/shanten.js';
import { discardUkeire, ukeire } from './engine/waits.js';
import { tileName } from './coach.js';
import { rankOf, suitOf, isHonor, HONOR_START } from './engine/tiles.js';

const countTotal = (h) => h.reduce((a, b) => a + b, 0);

/**
 * 生成鸣牌判断题。
 * @returns {{hand:number[], handString:string, tile:number, tileName:string,
 *           options:Array<{action:string,label:string,shanten:number,ukeire:number,discard?:number}>}}
 */
export function generateMeldQuestion() {
  for (let tries = 0; tries < 300; tries++) {
    // 手牌：13 - 3*meld 张暗牌，先做无副露的 13 张
    const counts = new Array(34).fill(0);
    let guard = 0;
    while (countTotal(counts) < 13 && guard++ < 500) {
      const suit = Math.floor(Math.random() * 3);
      const rank = 1 + Math.floor(Math.random() * 9);
      const t = suit * 9 + rank - 1;
      if (counts[t] >= 4) continue;
      counts[t] += 1;
    }
    if (countTotal(counts) !== 13) continue;
    const sh = shanten(counts, 0);
    if (sh < 1 || sh > 3) continue;

    // 找一张可以碰/吃的对手打牌
    const candidates = [];
    for (let t = 0; t < 34; t++) {
      if (counts[t] >= 2) candidates.push({ tile: t, action: 'pon' });
      if (!isHonor(t)) {
        const r = rankOf(t);
        const s = suitOf(t);
        // 两面/嵌张吃：需要 r-1 和 r+1 都在手里
        if (r >= 2 && r <= 8) {
          const left = s * 9 + r - 2;
          const right = s * 9 + r;
          if (counts[left] >= 1 && counts[right] >= 1) {
            // 具体组合交给选项生成时再算
            candidates.push({ tile: t, action: 'chi' });
          }
        }
      }
    }
    if (!candidates.length) continue;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const op = evaluateMeld(counts, pick.tile);
    if (!op) continue;
    return {
      hand: counts,
      handString: '',
      tile: pick.tile,
      tileName: tileName(pick.tile),
      options: op,
    };
  }
  return null;
}

/**
 * 评估「对 tile 这张牌」的各个选择。
 */
export function evaluateMeld(hand13, tile) {
  const base = shanten(hand13, 0);
  const baseUke = ukeire(hand13, 0);
  const baseTotal = baseUke.reduce((a, b) => a + b.count, 0);
  const out = [
    {
      action: 'pass',
      label: '过（不吃不碰）',
      shanten: base,
      ukeire: baseTotal,
      discard: null,
    },
  ];

  // 碰：手里有 2 张
  if (hand13[tile] >= 2) {
    const after = hand13.slice();
    after[tile] -= 2;
    // 碰之后是「11 张暗牌 + 1 副露」。这 11 张正好等于 14 - 3*1，
    // 所以应该用 discardUkeire(after, 1, [meld]) 求「打一张后的最佳 10 张 + 副露」，
    // 这才和不鸣牌的 13 张暗牌是同一等价张数（13 = 10 + 3）。
    if (countTotal(after) === 11) {
      const meld = { type: 'pon', tiles: [tile, tile, tile] };
      const rows = discardUkeire(after, 1, [meld]);
      if (rows.length) {
        const r = rows[0];
        out.push({
          action: 'pon',
          label: `碰 ${tileName(tile)}`,
          shanten: r.shanten,
          ukeire: r.total,
          discard: r.discard,
        });
      }
    }
  }

  // 吃：找出所有合法的吃法（每种都用 2 张暗牌）
  if (!isHonor(tile)) {
    const r = rankOf(tile);
    const s = suitOf(tile);
    const idx = (rank) => s * 9 + rank - 1;
    const combos = [];
    // 中间填：r-1 + r+1
    if (r >= 2 && r <= 8 && hand13[idx(r - 1)] >= 1 && hand13[idx(r + 1)] >= 1) {
      combos.push([r - 1, r + 1]);
    }
    // 用左边两张：r-2 + r-1
    if (r >= 3 && hand13[idx(r - 2)] >= 1 && hand13[idx(r - 1)] >= 1) {
      combos.push([r - 2, r - 1]);
    }
    // 用右边两张：r+1 + r+2
    if (r <= 7 && hand13[idx(r + 1)] >= 1 && hand13[idx(r + 2)] >= 1) {
      combos.push([r + 1, r + 2]);
    }
    for (const c of combos) {
      const after = hand13.slice();
      let ok = true;
      for (const x of c) {
        if (after[idx(x)] < 1) {
          ok = false;
          break;
        }
        after[idx(x)] -= 1;
      }
      if (!ok) continue;
      if (countTotal(after) !== 11) continue;
      const meldTiles = [tile, ...c.map((x) => idx(x))].sort((a, b) => a - b);
      const rows = discardUkeire(after, 1, [{ type: 'chi', tiles: meldTiles }]);
      if (!rows.length) continue;
      const best = rows[0];
      // 鸣牌至少要退向听：如果吃了反而更慢，这一项没有讨论价值
      if (best.shanten <= base) {
        out.push({
          action: 'chi',
          label: `吃 ${tileName(tile)}`,
          shanten: best.shanten,
          ukeire: best.total,
          discard: best.discard,
        });
        break; // 只给一种吃法，避免选项爆炸
      }
    }
  }

  if (out.length < 2) return null;
  // 判断哪个最优：先比向听，再比进张
  out.sort((a, b) => a.shanten - b.shanten || b.ukeire - a.ukeire);
  return out;
}

/** 解释最优选择 */
export function explainMeld(options, meldType) {
  const best = options[0];
  const pass = options.find((o) => o.action === 'pass');
  const lines = [];
  if (best.action === 'pass') {
    lines.push(`最好不吃：鸣牌后进张反而变少，或者会退向。不鸣牌保留更多变化。`);
    if (pass && options[1]) {
      lines.push(`鸣后会变成 ${options[1].shanten} 向听，进张 ${options[1].ukeire} 张；不鸣是 ${pass.shanten} 向听，进张 ${pass.ukeire} 张。`);
    }
  } else {
    lines.push(`可以鸣：鸣牌后 ${best.shanten} 向听，进张 ${best.ukeire} 张，比不鸣更快。`);
    if (pass) lines.push(`不鸣是 ${pass.shanten} 向听，进张 ${pass.ukeire} 张。`);
  }
  return lines;
}
