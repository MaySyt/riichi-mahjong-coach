/**
 * 牌谱导入：把 mjai 格式的事件流还原成「某位玩家每次切牌前的 14 张手牌」，
 * 再交给教练层逐打打分，找出打亏的牌。
 *
 * mjai 事件（每行一个 JSON）常用字段：
 *   start_kyoku { tehais:[[13],.], oya, kyoku, dora_marker }
 *   tsumo { actor, pai }
 *   dahai { actor, pai, tsumogiri }
 *   chi/pon/daikminkan { actor, target, pai, consumed }
 *   ankan/kakan { actor, pai, consumed }
 *   reach { actor }  reach_accepted { actor }
 *   hora/ryukyoku/end_kyoku
 *
 * 牌记法："1m".."9m" "1p".."9p" "1s".."9s" "E","S","W","N","P","F","C"，
 * 或 "1z".."7z"、"5mr" 赤牌。
 */
import { HONOR_START, suitOf, rankOf } from './engine/tiles.js';

const SUIT_IDX = { m: 0, p: 1, s: 2, z: 3 };
const HONOR_IDX = { E: 0, S: 1, W: 2, N: 3, P: 4, F: 5, C: 6, H: 5, X: 6 };

/** mjai 牌字符串 → 34 索引；无法识别返回 -1 */
export function mjaiTileToIndex(str) {
  if (typeof str !== 'string') return -1;
  const s = str.trim();
  if (HONOR_IDX[s] !== undefined) return HONOR_START + HONOR_IDX[s];
  // 0m / 0p / 0s 是「赤 5」的另一种写法
  const red = /^0([mps])$/.exec(s);
  if (red) return SUIT_IDX[red[1]] * 9 + 4;
  const m = /^([1-9])([mpsz])(r?)$/.exec(s);
  if (!m) return -1;
  const num = Number(m[1]);
  const suit = SUIT_IDX[m[2]];
  if (suit === 3) {
    if (num < 1 || num > 7) return -1;
    return HONOR_START + num - 1;
  }
  if (num < 1 || num > 9) return -1;
  return suit * 9 + (num - 1); // 赤 5 归一到普通 5
}

/** 34 索引 → mjai 牌字符串 */
export function indexToMjaiTile(idx) {
  if (idx >= HONOR_START) return ['E', 'S', 'W', 'N', 'P', 'F', 'C'][idx - HONOR_START];
  return `${rankOf(idx)}${['m', 'p', 's'][suitOf(idx)]}`;
}

const emptyCounts = () => new Array(34).fill(0);

/**
 * 解析单个 JSON 行数组（已 parse）或原始文本。
 * @returns {Array<object>} 事件数组
 */
export function parseEvents(text) {
  if (Array.isArray(text)) return text;
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  // 1) 整体就是一段 JSON：数组、{"log":[...]}、{"events":[...]}、或单个事件。
  //    以前这里要求「必须含换行且不含 "type"」，导致单行的 {"log":[...]} 永远解析不到。
  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      const obj = JSON.parse(raw);
      if (Array.isArray(obj)) return obj;
      if (obj && typeof obj === 'object') {
        if (Array.isArray(obj.log)) return obj.log;
        if (Array.isArray(obj.events)) return obj.events;
        if (typeof obj.type === 'string') return [obj];
      }
    } catch {
      /* 整体不是合法 JSON，按 NDJSON 继续 */
    }
  }
  // 2) 每行一个 JSON（mjai 常见格式）
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim().replace(/^,/, '').trim();
    if (!t || !t.startsWith('{')) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* 跳过坏行 */
    }
  }
  return out;
}

/**
 * 从事件流里提炼出「自己的打牌决策」。
 *
 * @param {Array<object>} events
 * @param {number} seat 自己座位 0-3
 * @returns {{kyokus:Array, decisions:Array}} 决策列表，每项含 14 张手牌与实打
 */
export function extractDecisions(events, seat = 0) {
  const decisions = [];
  let kyoku = null;
  let hand = emptyCounts();
  let lastDrawn = -1;
  let myRiichi = false;

  const startKyoku = (ev) => {
    hand = emptyCounts();
    const tehais = ev.tehais || ev.tehai;
    const mine = Array.isArray(tehais) ? tehais[seat] : null;
    if (Array.isArray(mine)) {
      for (const t of mine) {
        const idx = mjaiTileToIndex(t);
        if (idx >= 0) hand[idx] += 1;
      }
    }
    kyoku = {
      bakaze: ev.bakaze,
      kyoku: ev.kyoku,
      honba: ev.honba || 0,
    };
    myRiichi = false;
    lastDrawn = -1;
    return { hand: hand.slice(), kyoku };
  };

  const takeTile = (t) => {
    const idx = mjaiTileToIndex(t);
    if (idx < 0) return false;
    hand[idx] += 1;
    return true;
  };

  const hasHand = () => hand.reduce((a, b) => a + b, 0) === 14;

  for (const ev of events) {
    const type = ev && ev.type;
    if (!type) continue;

    if (type === 'start_kyoku') {
      startKyoku(ev);
      continue;
    }
    if (type === 'tsumo') {
      if (ev.actor === seat) {
        takeTile(ev.pai);
        lastDrawn = mjaiTileToIndex(ev.pai);
      }
      continue;
    }
    if (type === 'dahai') {
      const pai = mjaiTileToIndex(ev.pai);
      if (ev.actor === seat) {
        if (hasHand() && pai >= 0 && hand[pai] > 0) {
          decisions.push({
            kyoku: kyoku ? { ...kyoku } : null,
            hand: hand.slice(),
            discard: pai,
            tsumogiri: !!ev.tsumogiri,
            riichi: myRiichi,
          });
        }
        if (pai >= 0 && hand[pai] > 0) hand[pai] -= 1;
      } else if (pai >= 0) {
        // 别人打出的牌，自己不跟则不影响手牌
      }
      lastDrawn = -1;
      continue;
    }
    if (type === 'chi' || type === 'pon' || type === 'daiminkan') {
      if (ev.actor === seat) {
        const consumed = ev.consumed || [];
        if (Array.isArray(consumed) && consumed.length) {
          for (const c of consumed) {
            const idx = mjaiTileToIndex(c);
            if (idx >= 0 && hand[idx] > 0) hand[idx] -= 1;
          }
        } else {
          // 没给 consumed 时按缺张推断：pai 两张 + 一张非法，直接跳过副露
        }
      }
      lastDrawn = -1;
      continue;
    }
    if (type === 'ankan') {
      if (ev.actor === seat) {
        for (const c of ev.consumed || []) {
          const idx = mjaiTileToIndex(c);
          if (idx >= 0 && hand[idx] > 0) hand[idx] -= 1;
        }
      }
      continue;
    }
    if (type === 'kakan') {
      if (ev.actor === seat) {
        const idx = mjaiTileToIndex(ev.pai);
        if (idx >= 0 && hand[idx] > 0) hand[idx] -= 1;
      }
      continue;
    }
    if (type === 'reach') {
      if (ev.actor === seat) myRiichi = true;
      continue;
    }
    if (type === 'hora' || type === 'ryukyoku' || type === 'end_kyoku') {
      continue;
    }
  }

  return { decisions };
}

/**
 * 把决策交给评分函数批量找错。
 * @param {Array} decisions
 * @param {(hand14:number[]) => object|null} analyzeFn
 * @param {number} minLoss 进张差多少算「打亏了」
 */
export function findMistakes(decisions, analyzeFn, minLoss = 3) {
  const out = [];
  let idx = 0;
  for (const d of decisions) {
    idx += 1;
    // 只评估 14 张、非副露后的决策（副露信息不完整时会跳过副露手）
    const total = d.hand.reduce((a, b) => a + b, 0);
    if (total !== 14) continue;
    const res = analyzeFn(d.hand);
    if (!res) continue;
    const chosen = res.rows.find((r) => r.discard === d.discard);
    if (!chosen) continue;
    const best = res.rows[0];
    // 关键：先比向听，再比进张。向听多退一档就是实打实的损失，不能只看进张数。
    let loss;
    if (chosen.isEquivalent) {
      loss = 0;
    } else if (chosen.shanten > best.shanten) {
      // 退向：按“损失一手”折算，给一个显著的分数
      loss = Math.max(minLoss, best.total);
    } else {
      loss = Math.max(0, best.total - chosen.total);
    }
    if (loss >= minLoss) {
      out.push({
        seq: idx,
        kyoku: d.kyoku,
        hand: res.handString,
        played: chosen.discardName,
        playedIdx: chosen.discard,
        best: best.discardName,
        bestIdx: best.discard,
        loss,
        gain: chosen.total,
        bestTotal: best.total,
        bestGood: best.goodTotal,
        chosenGood: chosen.goodTotal,
        bestShanten: best.shanten,
        chosenShanten: chosen.shanten,
        regress: chosen.shanten > best.shanten,
        riichi: d.riichi,
      });
    }
  }
  out.sort((a, b) => b.loss - a.loss);
  return out;
}
