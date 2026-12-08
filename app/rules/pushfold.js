// 押引判断（push / fold）：给 AI 用的纯函数，不依赖对局状态，方便单测。
//
// 真实对局里「要不要继续进攻」看四件事：
//   1. 自己离听牌多远（向听数）
//   2. 和了大概能值多少点（价值）
//   3. 场上有几个人已经听牌/立直（威胁）
//   4. 巡目、点数状况、自己是不是庄家
// 这里用加权打分把这四件事折成一个 0~100 的「进攻意愿」，再按阈值分成三档：
//   push  = 继续按牌效打
//   guard = 不主动推进，但打「相对安全」的牌，能保听牌就保
//   fold  = 弃和，只打安全牌（现物 → 筋 → 字牌）

/** 各向听数大致的和了期望值（点），用于和「押える価値」比较 */
const EXPECT_VALUE = {
  0: 3900, // 听牌
  1: 1300,
  2: 600,
  3: 300,
};

/** 向听数对应的基础进攻意愿 */
function baseByShanten(shanten) {
  if (shanten <= 0) return 62;
  if (shanten === 1) return 44;
  if (shanten === 2) return 24;
  if (shanten === 3) return 10;
  return 0;
}

/**
 * 押引打分。
 * @param {object} p
 * @param {number} p.shanten     当前向听数（-1 表示已经和了）
 * @param {number} [p.value]     手牌期望值（点），不传则按向听估算
 * @param {number} [p.threats]   已经立直/明显听牌的对手数（0~3）
 * @param {number} [p.openThreats] 副露很多的对手数（威胁打折计入）
 * @param {number} [p.turn]      当前巡目（1 起）
 * @param {number} [p.wallLeft]  牌山剩余
 * @param {boolean} [p.isDealer] 是否庄家
 * @param {number} [p.scoreDiff] 与领先者的分差（正数=领先）
 * @returns {{score:number, action:'push'|'guard'|'fold', value:number, reason:string}}
 */
export function pushFold({
  shanten = 2,
  value,
  threats = 0,
  openThreats = 0,
  turn = 8,
  wallLeft = 40,
  isDealer = false,
  scoreDiff = 0,
} = {}) {
  const s = Math.max(-1, Math.min(6, shanten));
  const val = Number.isFinite(value) ? value : EXPECT_VALUE[Math.max(0, Math.min(3, s))] || 300;
  const threatPower = Math.min(3, threats + openThreats * 0.5);

  let score = baseByShanten(s);

  // 价值：满贯以上多给一点，1000 点以下少给一点
  if (val >= 8000) score += 14;
  else if (val >= 3900) score += 8;
  else if (val <= 1000) score -= 6;

  // 威胁：每个立直 -16，副露多的每个 -8（已折半计入 threatPower）
  score -= threatPower * 16;

  // 巡目：有威胁且进入中盘后，越晚越不想押
  if (threats > 0) {
    if (turn >= 13) score -= 14;
    else if (turn >= 9) score -= 8;
    else if (turn <= 6) score += 4; // 序盘还有得打
    if (wallLeft <= 14) score -= 6;
  }

  // 庄家 / 点况：亲家更该进攻，落后很多只能押
  if (isDealer) score += 8;
  if (scoreDiff <= -12000) score += 10;
  else if (scoreDiff <= -6000) score += 5;
  else if (scoreDiff >= 12000) score -= 6; // 大幅领先时别乱放铳

  // 已经听牌且不是完全无役：下限抬高，避免「听牌了还弃和」的怪行为
  // 听牌是硬资产：哪怕两家立直，也至少停在「守备」这一档，不会直接弃和
  if (s === 0) score = Math.max(score, threats > 0 ? 36 : 46);
  score = Math.max(0, Math.min(100, Math.round(score)));

  let action = 'fold';
  if (score >= 52) action = 'push';
  else if (score >= 30) action = 'guard';

  // 已经和了 / 无威胁时不必弃和
  if (s < 0) action = 'push';

  const reason =
    action === 'push'
      ? threats > 0
        ? `向听 ${s >= 0 ? s : 0}、期望 ${val} 点，面对 ${threats} 家立直仍值得推进`
        : `向听 ${s >= 0 ? s : 0}、期望 ${val} 点，场上无威胁，按牌效推进`
      : action === 'guard'
        ? `${threats} 家立直，手牌价值一般（${val} 点），打相对安全的牌、不强求推进`
        : `${threats} 家立直且自己离听牌还远，弃和打安全牌`;

  return { score, action, value: val, reason };
}

/** 安全牌排序：现物 > 字牌 > 筋 > 生张（简化版，仅用于弃和） */
export function safetyRank(tile, river) {
  const t = tile;
  const inRiver = river.includes(t);
  if (inRiver) return 0;
  if (t >= 27) return 1; // 字牌（场上没出现过时按客风处理）
  const suit = Math.floor(t / 9);
  const rank = (t % 9) + 1;
  const sujiTiles = [];
  if (rank >= 4 && rank <= 6) sujiTiles.push((rank === 4 ? 1 : rank === 5 ? 2 : 3) - 1 + suit * 9);
  if (rank === 1 || rank === 4 || rank === 7) sujiTiles.push(3 + suit * 9); // 4 的筋
  const hasSuji = sujiTiles.some((x) => river.includes(x));
  return hasSuji ? 2 : 3;
}
