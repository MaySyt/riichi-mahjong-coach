/**
 * 好形进张：计算「摸到某张牌后，听牌形是不是两面」。
 *
 * 思路：摸进 t 之后（14 张），对每个可切的牌 d 求出听牌形（13 张），
 * 若存在一个 d 使得听牌之后又有两面听，就算 t 是「好形进张」。
 *
 * 两面听判定：对 13 张听牌手牌 + 和牌张 w，拆解成 4 面子 + 雀头后，
 * 该面子若来自「顺子两端各外扩一张」——即 w 与顺子首尾相差 1 且在花色内，
 * 且和牌张不构成边张（12 等 3 / 89 等 7）。
 */
import { shanten } from './shanten.js';
import { isAgari, decomposeStandard } from './agari.js';
import { normalizeHand, totalTiles, suitOf, isHonor } from './tiles.js';

const inSuit = (a, b) => suitOf(a) === suitOf(b) && !isHonor(a);
const MAX32 = 13;

/** 摸进 w 后和牌，判断 w 是两面听吗 */
export function isRyanmenWait(hand14, w) {
  if (!isAgari(hand14)) return false;
  const forms = decomposeStandard(hand14);
  if (!forms || !forms.length) {
    // 七对子 / 国士：不是两面
    return false;
  }
  for (const form of forms) {
    // 雀头恰好吃掉 w 中的一部分时，w 是单骑
    // 判断是否存在一个顺子，把 w 当两端牌
    for (const m of form.mentsu) {
      if (m.type !== 'shuntsu') continue;
      const [a, , c] = m.tiles;
      if (w !== a && w !== c) continue;
      if (!inSuit(a, c)) continue;
      const left = a % 9; // 0-based
      const right = c % 9;
      // 边张：123 等 3、789 等 7
      if (right === 2 && w === c) continue; // 12 → 3 边张
      if (left === 6 && w === a) continue; // 89 → 7 边张
      return true;
    }
  }
  return false;
}

/** 13 张听牌手牌：返回「两面听的张数」与全部听牌 */
export function ryanmenWaits(hand13) {
  const h = normalizeHand(hand13);
  if (totalTiles(h) !== MAX32) return { ryanmen: 0, total: 0, tiles: [] };
  if (shanten(h, 0) !== 0) return { ryanmen: 0, total: 0, tiles: [] };
  let ryanmen = 0;
  let total = 0;
  const tiles = [];
  for (let w = 0; w < 34; w++) {
    if (h[w] >= 4) continue;
    h[w] += 1;
    const ok = isAgari(h, 0);
    if (ok) {
      total += 1;
      if (isRyanmenWait(h, w)) ryanmen += 1;
      tiles.push({ tile: w, ryanmen: isRyanmenWait(h, w) });
    }
    h[w] -= 1;
  }
  return { ryanmen, total, tiles };
}

/**
 * 某张摸进牌 t 是否「留下后能做成两面听」。
 * 对 14 张手牌逐张试切，只要存在一种切法使听牌且有两面听，就算好形进张。
 */
export function isGoodShapeDraw(hand13, t) {
  const h = normalizeHand(hand13);
  if (totalTiles(h) !== MAX32) return false;
  h[t] += 1;
  let good = false;
  for (let d = 0; d < 34; d++) {
    if (h[d] === 0) continue;
    h[d] -= 1;
    const w = ryanmenWaits(h);
    h[d] += 1;
    if (w.ryanmen > 0) {
      good = true;
      break;
    }
  }
  h[t] -= 1;
  return good;
}

/**
 * 一手 13 张牌的进张明细，附带「好形进张」标记。
 * @returns {Array<{tile:number,count:number,good:boolean}>}
 */
export function ukeireWithShape(hand13) {
  const h = normalizeHand(hand13);
  if (totalTiles(h) !== MAX32) return [];
  const base = shanten(h, 0);
  const out = [];
  for (let t = 0; t < 34; t++) {
    const remain = 4 - h[t];
    if (remain <= 0) continue;
    h[t] += 1;
    const s = shanten(h, 0);
    if (s < base) {
      // 注意：isGoodShapeDraw 内部会把 t 加进去再试切，所以这里先减掉还原成 13 张
      h[t] -= 1;
      const good = isGoodShapeDraw(h, t);
      h[t] += 1;
      out.push({ tile: t, count: remain, good });
    }
    h[t] -= 1;
  }
  out.sort((a, b) => (b.count - a.count) || (a.tile - b.tile));
  return out;
}
