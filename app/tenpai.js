/**
 * 听牌质量：打到最后一步，听得宽不宽？
 *
 * 评分依据：
 *   - 听牌张数（剩余枚数，扣掉自己手里和牌河里的）
 *   - 听牌形（两面 > 嵌张/边张 > 单骑/双碰）
 *   - 是否振听（振听的听牌等于无听）
 */
import { waitingTiles } from './engine/waits.js';
import { isDiscardFuriten } from './engine/furiten.js';
import { tileName } from './coach.js';
import { decomposeStandard } from './engine/agari.js';

/** 听牌形分类 */
const RYANMEN = '两面';
const KANCHAN = '嵌张';
const PENCHAN = '边张';
const SHANPON = '双碰';
const TANKI = '单骑';
const TANSHAN = '单钓';

/** 听牌形好坏（越大越好），分类与展示都用同一张表 */
const WAIT_GOODNESS = { [RYANMEN]: 5, [KANCHAN]: 4, [SHANPON]: 3, [PENCHAN]: 2, [TANKI]: 1 };

/**
 * 判断某个等待张属于哪种形。
 * 简化做法：用「和牌拆解」看等待张在面子里扮演什么角色。
 */
function classifyWaitShape(hand13, waitTile) {
  // 方法：把 waitTile 补进手牌成 14 张，枚举所有和牌拆解，
  // 看它落进「顺子两端」「顺子中间」「雀头」「刻子」中的哪一种。
  const h = hand13.slice();
  h[waitTile] = (h[waitTile] || 0) + 1;
  const forms = decomposeStandard(h, 0);
  if (!forms || !forms.length) {
    // 七对子 / 国士：必然是单骑/国士单骑
    return TANKI;
  }
  // 同一张等待牌可能有多种拆解，按「最好的形」取值
  const GOODNESS = WAIT_GOODNESS;
  let best = null;
  let bestScore = -1;
  const consider = (shape) => {
    const sc = GOODNESS[shape] || 0;
    if (sc > bestScore) {
      bestScore = sc;
      best = shape;
    }
  };
  const rank = (i) => (i % 9) + 1;
  for (const form of forms) {
    for (const m of form.mentsu) {
      if (m.type !== 'shuntsu') continue;
      const [a, , c] = m.tiles;
      if (waitTile !== a && waitTile !== c) continue;
      let shape;
      if (rank(waitTile) === 3 && waitTile === c) shape = PENCHAN; // 12 等 3
      else if (rank(waitTile) === 7 && waitTile === a) shape = PENCHAN; // 89 等 7
      else shape = RYANMEN;
      consider(shape);
    }
    if (form.pair === waitTile) consider(TANKI);
    // 刻子里的定牌也考虑（双碰）
    for (const m of form.mentsu) {
      if (m.type === 'koutsu' && m.tiles[0] === waitTile) consider(SHANPON);
    }
  }
  if (best) return best;
  // 落入刻子（双碰的另一种拆法）或嵌张
  const idx = waitTile;
  if (idx >= 27) return hand13[idx] >= 2 ? SHANPON : TANKI;
  const suit = Math.floor(idx / 9);
  const r = rank(idx);
  const has = (rr) => rr >= 1 && rr <= 9 && hand13[suit * 9 + rr - 1] > 0;
  if (has(r - 2) || has(r + 2)) return KANCHAN;
  return waitTile >= 27 ? TANKI : KANCHAN;
}

/**
 * 给「打掉某张后的 13 张手牌」评估听牌质量。
 * @returns 非听牌返回 null
 */
export function evaluateTenpai(hand13, pondTiles = []) {
  const waits = waitingTiles(hand13, 0);
  if (!waits.length) return null;
  const furiten = isDiscardFuriten(hand13, 0, [], pondTiles);

  // 牌河里已经出现的张数也要从剩余枚数里扣掉
  const pondCount = new Map();
  for (const t of pondTiles || []) {
    if (Number.isInteger(t) && t >= 0 && t < 34) pondCount.set(t, (pondCount.get(t) || 0) + 1);
  }

  let total = 0;
  const detail = waits.map((t) => {
    const remain = Math.max(0, 4 - (hand13[t] || 0) - (pondCount.get(t) || 0));
    total += remain;
    return {
      tile: t,
      name: tileName(t),
      remain,
      shape: classifyWaitShape(hand13, t),
    };
  });

  // 形越好，权重越高
  const shapeWeight = { [RYANMEN]: 2.4, [KANCHAN]: 1.2, [PENCHAN]: 1.0, [SHANPON]: 1.1, [TANKI]: 0.8 };
  let weighted = 0;
  for (const d of detail) weighted += d.remain * (shapeWeight[d.shape] || 1);

  // 不要就地排序 detail：waits 的顺序对调用方（main.js 的听牌表格）是有意义的
  const bestShape = [...detail].sort((a, b) => b.remain - a.remain || (WAIT_GOODNESS[b.shape] || 0) - (WAIT_GOODNESS[a.shape] || 0))[0];
  let score = Math.min(100, Math.round(weighted * 1.7));
  if (furiten) score = 0;

  return {
    waits: detail,
    total,
    weighted: +weighted.toFixed(1),
    score,
    furiten,
    shape: bestShape ? bestShape.shape : '-',
    label: describe(total, bestShape ? bestShape.shape : '-', furiten),
  };
}

function describe(total, shape, furiten) {
  if (furiten) return '振听（不能荣和）';
  if (total >= 8) return `好形听牌（${shape}，${total} 张）`;
  if (total >= 5) return `普通听牌（${shape}，${total} 张）`;
  if (total >= 2) return `窄听牌（${shape}，${total} 张）`;
  return `很差听牌（${total} 张）`;
}

/**
 * 牌河（自己打的牌）构造，用于振听判定。
 */
export function makePond(tiles) {
  return tiles.slice();
}
