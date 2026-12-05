/**
 * 算点训练：根据和牌牌型 + 条件出题，让玩家答「几番几符多少点」。
 */
import { detectYaku } from './engine/yaku.js';
import { calcScore } from './engine/score.js';
import { resolveRules } from './engine/rules.js';
import { tileName, handToString } from './coach.js';
import { HONOR_START, rankOf, suitOf } from './engine/tiles.js';

const RULES = resolveRules();

/** 随机抽 n 张（允许重复到 4 张） */
function drawTiles(n, maxRank = 9) {
  const out = [];
  const counts = new Map();
  let guard = 0;
  while (out.length < n && guard++ < 2000) {
    const suit = Math.floor(Math.random() * 3);
    const rank = 1 + Math.floor(Math.random() * maxRank);
    const key = suit * 9 + rank - 1;
    if ((counts.get(key) || 0) >= 4) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
    out.push(key);
  }
  return out;
}

/** 生成一个「和牌形」的手牌（14 张，门前清） */
function makeWinningHand() {
  const counts = new Array(34).fill(0);
  const shuntsuTiles = new Set(); // 记录顺子里的牌（用于选择和牌张）
  const push = (t) => {
    if (counts[t] >= 4) return false;
    counts[t] += 1;
    return true;
  };
  // 4 组面子 + 1 对雀头
  let guard = 0;
  let melds = 0;
  while (melds < 4 && guard++ < 300) {
    // 降低刻子概率：顺子更多，平和出现更频繁
    const isTriplet = Math.random() < 0.15;
    if (isTriplet) {
      const suit = Math.floor(Math.random() * 3);
      const rank = 1 + Math.floor(Math.random() * 9);
      const t = suit * 9 + rank - 1;
      if (counts[t] + 3 <= 4) {
        counts[t] += 3;
        melds += 1;
      }
    } else {
      const suit = Math.floor(Math.random() * 3);
      const start = Math.floor(Math.random() * 7); // 0-6
      const ts = [suit * 9 + start, suit * 9 + start + 1, suit * 9 + start + 2];
      if (ts.every((t) => counts[t] < 4)) {
        ts.forEach((t) => {
          counts[t] += 1;
          shuntsuTiles.add(t);
        });
        melds += 1;
      }
    }
  }
  // 雀头
  guard = 0;
  while (guard++ < 300) {
    const suit = Math.floor(Math.random() * 3);
    const rank = 1 + Math.floor(Math.random() * 9);
    const t = suit * 9 + rank - 1;
    if (counts[t] + 2 <= 4) {
      counts[t] += 2;
      break;
    }
  }
  counts._shuntsuTiles = shuntsuTiles;
  return counts;
}

/**
 * 生成一道算点题。
 * 返回 { hand, winTile, isTsumo, isDealer, han, fu, points, yaku:[], handString }
 */
export function generateScoreQuestion() {
  for (let tries = 0; tries < 200; tries++) {
    const hand = makeWinningHand();
    const total = hand.reduce((a, b) => a + b, 0);
    if (total !== 14) continue;
    // 找一张手牌当和牌张
    const owned = [];
    for (let i = 0; i < 34; i++) if (hand[i] > 0) owned.push(i);
    // 优先从顺子中的牌选择和牌张：能形成两面听，平和更容易成立
    const shuntsu = hand._shuntsuTiles || new Set();
    const candidates = owned.filter((t) => shuntsu.has(t));
    const pool = candidates.length >= 4 ? candidates : owned;
    const winTile = pool[Math.floor(Math.random() * pool.length)];
    const isTsumo = Math.random() < 0.4;
    const isDealer = Math.random() < 0.25;
    const isRiichi = Math.random() < 0.6;
    // 注意：这里不能加宝牌。main.js 的算点题界面（renderScoreQuestion）
    // 只显示「和牌张 / 自摸 / 庄闲 / 立直」，没有渲染宝牌指示牌的入口，
    // 加了宝牌会让题目无法作答。所以条件里保持无宝牌。
    const ctx = {
      hand: hand.slice(),
      melds: [],
      winTile,
      isTsumo,
      roundWind: 27,
      seatWind: isDealer ? 27 : 28,
      isRiichi,
      isDoubleRiichi: false,
      isIppatsu: false,
      isChankan: false,
      isRinshan: false,
      isHaitei: false,
      isHoutei: false,
      isTenhou: false,
      isChiihou: false,
      doraIndicators: [],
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
    // 跳过役满 / 累计役满：番数已经封顶，选项之间没有区分度
    if (y.yakumanCount > 0 || y.totalHan >= 13) continue;
    let sc;
    try {
      sc = calcScore({ han: y.totalHan, fu: y.fu, isDealer, isTsumo }, RULES);
    } catch {
      continue;
    }
    // points 统一表示「这手和牌总共收到多少点」：
    // 荣和=放铳者支付；自摸=三家支付合计（庄家/闲家的分账用 display 展示）
    const points = totalPoints(sc, isTsumo, isDealer);
    return {
      hand,
      handString: handToString(hand),
      winTile,
      winTileName: tileName(winTile),
      isTsumo,
      isDealer,
      isRiichi,
      han: y.totalHan,
      fu: y.fu,
      points,
      ronPoints: sc.payments.ron,
      tsumoEach: sc.payments.all || sc.payments.child,
      dealerTsumo: sc.payments.dealer,
      yaku: (y.list || []).map((x) => `${x.name} ${x.han}番`),
      display: describePayment(sc, isTsumo, isDealer),
    };
  }
  return null;
}

/** 一次和牌实际收到的总点数 */
function totalPoints(sc, isTsumo, isDealer) {
  if (!isTsumo) return sc.payments.ron;
  if (isDealer) return sc.payments.all * 3;
  return sc.payments.dealer + sc.payments.child * 2;
}

function describePayment(sc, isTsumo, isDealer) {
  if (!isTsumo) return `${sc.payments.ron} 点`;
  if (isDealer) return `每家 ${sc.payments.all} 点（共 ${sc.payments.all * 3}）`;
  return `庄家 ${sc.payments.dealer} / 闲家 ${sc.payments.child}`;
}

/** 生成算点题的选项（几番几符 × 点数） */
export function scoreOptions(q) {
  const base = {
    han: q.han,
    fu: q.fu,
    points: q.points,
    label: `${q.han} 番 ${q.fu} 符 · ${q.display}`,
    correct: true,
  };
  const opts = [base];
  const variants = [
    { han: q.han, fu: q.fu === 30 ? 40 : 30 },
    { han: q.han + 1, fu: q.fu },
    { han: Math.max(1, q.han - 1), fu: q.fu },
    { han: q.han, fu: q.fu + 10 },
    { han: q.han + 2, fu: q.fu },
    { han: q.han, fu: Math.max(20, q.fu - 10) },
  ];
  for (const v of variants) {
    if (opts.length >= 4) break;
    try {
      const sc = calcScore({ han: v.han, fu: v.fu, isDealer: q.isDealer, isTsumo: q.isTsumo }, RULES);
      const points = totalPoints(sc, q.isTsumo, q.isDealer);
      const label = `${v.han} 番 ${v.fu} 符 · ${describePayment(sc, q.isTsumo, q.isDealer)}`;
      // 番/符完全相同或点数文字完全相同的选项没有区分度，丢掉
      if (opts.some((o) => o.label === label)) continue;
      opts.push({ han: v.han, fu: v.fu, points, label, correct: false });
    } catch {
      /* 无效组合跳过 */
    }
  }
  // 打乱
  for (let i = opts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [opts[i], opts[j]] = [opts[j], opts[i]];
  }
  return opts;
}
