/**
 * 题库生成器：随机发 14 张，按目标难度筛选，保证每道题都有区分度。
 */
import { analyze } from './coach.js';
import { shanten } from './engine/shanten.js';
import { doraFromIndicator } from './engine/tiles.js';

const randInt = (n) => Math.floor(Math.random() * n);

/** 最近出过的题（手牌签名），避免短时间内重复 */
const recentHands = [];
const RECENT_LIMIT = 80;

function handSignature(counts) {
  return counts.join(',');
}

function isRecent(counts) {
  return recentHands.includes(handSignature(counts));
}

function rememberHand(counts) {
  recentHands.push(handSignature(counts));
  if (recentHands.length > RECENT_LIMIT) recentHands.shift();
}

/** 按权重随机抽一张牌索引（0-33） */
function randomTile(pool) {
  return pool[randInt(pool.length)];
}

export function buildPool(opts = {}) {
  const { suits = [0, 1, 2], honors = false, redFives = 3 } = opts;
  const pool = [];
  for (const s of suits) for (let r = 0; r < 9; r++) pool.push(s * 9 + r);
  if (honors) for (let z = 0; z < 7; z++) pool.push(27 + z);
  if (!pool.length) pool.push(0);
  return { pool, redFives };
}

/**
 * 生成一道题。
 * difficulty: 'easy' | 'normal' | 'hard'
 *  - easy：一向听，差距明显（最优与次优差 ≥ 3 张）
 *  - normal：随机一向听/二向听
 *  - hard：差距小（≤ 2 张）或同向听多解
 */
export function generateQuestion(opts = {}) {
  const { difficulty = 'normal', suits = [0, 1, 2], honors = false, maxTries = 60 } = opts;
  // 对局信息：宝牌指示牌、场风、自风（默认东一局，你是东家/南家随机）
  const doraIndicator = opts.doraIndicator ?? Math.floor(Math.random() * 34);
  const roundWind = opts.roundWind ?? 27; // 东
  const seatWind = opts.seatWind ?? (Math.random() < 0.25 ? 27 : 28);
  const doraTiles = [doraFromIndicator(doraIndicator)];
  // 场况：随机一个局面（东/南场、巡目、点数）
  const situation = opts.situation ?? (() => {
    const wind = Math.random() < 0.6 ? 'E' : 'S';
    const turn = 1 + Math.floor(Math.random() * 14);
    const spread = [0, 6000, 12000, -6000, -12000][Math.floor(Math.random() * 5)];
    const myScore = 25000;
    return { wind, round: 1 + Math.floor(Math.random() * 4), turn, myScore, otherScores: [myScore - spread, myScore + 2000, myScore + 3000] };
  })();
  const { pool } = buildPool({ suits, honors });
  const counts = new Array(34).fill(0);

  for (let tries = 0; tries < maxTries; tries++) {
    counts.fill(0);
    let dealt = 0;
    let guard = 0;
    while (dealt < 14 && guard++ < 500) {
      const t = randomTile(pool);
      if (counts[t] >= 4) continue;
      counts[t] += 1;
      dealt += 1;
    }
    if (dealt < 14) continue;

    const sh = shanten(counts, 0);
    if (sh < 0 || sh > 2) continue;

    if (isRecent(counts)) continue;
    const res = analyze(counts, 0, { doraTiles, roundWind, seatWind });
    if (!res) continue;
    const best = res.rows[0];
    // 只在「同向听」的打法之间比较，退向的打法不参与难度判定
    const peers = res.rows.filter((r) => r.sameRank && r.discard !== best.discard);
    if (!peers.length) continue;
    const second = peers[0];

    const gap = second.loseTotal;
    if (difficulty === 'easy' && !(sh === 1 && gap >= 3)) continue;
    if (difficulty === 'hard' && !(gap <= 2)) continue;
    if (difficulty === 'normal' && gap > 8) continue;

    rememberHand(counts);
    return {
      hand: counts.slice(),
      handString: res.handString,
      shanten: sh,
      difficulty,
      gap,
      analysis: res,
      doraIndicator,
      doraTiles,
      roundWind,
      seatWind,
      situation,
      seatName: ['东', '南', '西', '北'][seatWind - 27] || '?',
    };
  }
  // 兜底：放宽条件再生成一次
  return generateQuestion({ ...opts, difficulty: 'normal', suits: [0, 1, 2], honors: true });
}

/** 由题面生成一组选项：取最优 + 次优（去重，只取最优向听层的牌），最多 6 个 */
export function questionOptions(question) {
  const bestShanten = question.analysis.rows[0].shanten;
  const rows = question.analysis.rows.filter((r) => r.shanten === bestShanten);
  const picked = [];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.discard)) continue;
    seen.add(r.discard);
    picked.push(r);
    if (picked.length >= 6) break;
  }
  return picked;
}
