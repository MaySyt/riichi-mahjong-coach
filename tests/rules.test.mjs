// 规则纯函数单测：立直 / 杠 / 吃 / 食替。这些是「不依赖状态机」的那部分，
// 出问题会直接导致对局规则错，所以单独拉出来测。
import { parseHand } from '../app/engine/tiles.js';
import { chiCombos, kuikaeForbidden } from '../app/rules/claims.js';
import { riichiBlocker, hasRiichiKeepingDiscard, discardKeepsTenpai, isDoubleRiichi } from '../app/rules/riichi.js';
import { ankanBlocker, kakanBlocker, sameWaits } from '../app/rules/kan.js';

let pass = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) pass++;
  else fails.push(msg);
}
function eq(a, b, msg) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`);
}

/* ---------------- 吃的三种取法 ---------------- */

{
  // 3m 被打出：1m2m / 2m4m / 4m5m 三种吃法都要能识别
  const c = parseHand('123456m');
  eq(chiCombos(2, c), [[1, 2], [2, 4], [4, 5]], '3m 的三种吃法');
  // 1m 只有一种（没有 rank-2）
  const c2 = parseHand('123m');
  eq(chiCombos(0, c2), [[2, 3]], '1m 只能 2m3m 吃');
  // 9m 只有一种
  const c3 = parseHand('789m');
  eq(chiCombos(8, c3), [[7, 8]], '9m 只能 7m8m 吃');
  // 字牌不能吃
  eq(chiCombos(27, parseHand('1123456789m')), [], '字牌不能吃');
  // 手里没有相邻牌 → 空
  eq(chiCombos(4, parseHand('11m')), [], '凑不出顺子时没有吃法');
}

/* ---------------- 食替 ---------------- */

{
  // 2m3m 吃 1m：禁 1m（现物替）和 4m（筋替）
  eq(kuikaeForbidden(0, [1, 2]), [0, 3], '吃低端禁 1m 和 4m');
  // 4m5m 吃 6m：禁 6m 和 3m
  eq(kuikaeForbidden(5, [3, 4]), [5, 2], '吃高端禁 6m 和 3m');
  // 1m3m 吃 2m（嵌张）：只禁 2m，不误禁 4m
  eq(kuikaeForbidden(1, [0, 2]), [1], '嵌张只禁吃进的那张');
  // 字牌兜底
  eq(kuikaeForbidden(27, [28, 29]), [27], '字牌只禁本身');
}

/* ---------------- 立直 ---------------- */

{
  ok(riichiBlocker({ riichi: true, meldCount: 0, handSize: 14, score: 25000, wallCount: 40 }) !== null, '已立直不能再宣');
  ok(riichiBlocker({ riichi: false, meldCount: 1, handSize: 14, score: 25000, wallCount: 40 }) !== null, '有副露不能立直');
  ok(riichiBlocker({ riichi: false, meldCount: 0, handSize: 13, score: 25000, wallCount: 40 }) !== null, '没摸牌不能立直');
  ok(riichiBlocker({ riichi: false, meldCount: 0, handSize: 14, score: 900, wallCount: 40 }) !== null, '不足 1000 点不能立直');
  ok(riichiBlocker({ riichi: false, meldCount: 0, handSize: 14, score: 25000, wallCount: 3 }) !== null, '牌山剩 3 张不能立直');
  ok(riichiBlocker({ riichi: false, meldCount: 0, handSize: 14, score: 25000, wallCount: 4 }) === null, '牌山刚好 4 张可以立直');

  // 4p = 12，5p = 13（万 0-8，筒 9-17）
  const counts = parseHand('123456789m123p45p');
  ok(hasRiichiKeepingDiscard(counts) === true, '打掉 4p 能听牌 → 可以立直');
  ok(discardKeepsTenpai(counts, 12, 0) === true, '打 4p 保持听牌（单骑 5p）');
  ok(discardKeepsTenpai(counts, 13, 0) === true, '打 5p 保持听牌（单骑 4p）');
  ok(discardKeepsTenpai(counts, 33, 0) === false, '手里没有的牌返回 false');
  const broken = parseHand('1357z1234m5678p99s'); // 14 张，怎么打都不听
  ok(hasRiichiKeepingDiscard(broken) === false, '打不成听牌就不能立直');
}

/* ---------------- 双立直边界 ---------------- */

{
  ok(isDoubleRiichi(0, 4) === true, '第 0 张打牌 → 双立直');
  ok(isDoubleRiichi(3, 4) === true, '第 3 张打牌（第一巡最后一家）→ 双立直');
  ok(isDoubleRiichi(4, 4) === false, '第 4 张打牌（第二巡）→ 普通立直');
  ok(isDoubleRiichi(2, 3) === true, '三麻第 2 张打牌 → 双立直');
  ok(isDoubleRiichi(3, 3) === false, '三麻第 3 张打牌 → 普通立直');
}

/* ---------------- 暗杠 / 加杠 ---------------- */

{
  ok(ankanBlocker({ handSize: 13, meldCount: 0, count: 4, riichi: false, waitsUnchanged: true }) !== null, '没摸牌不能暗杠');
  ok(ankanBlocker({ handSize: 14, meldCount: 0, count: 3, riichi: false, waitsUnchanged: true }) !== null, '只有 3 张不能暗杠');
  ok(ankanBlocker({ handSize: 14, meldCount: 0, count: 4, riichi: true, waitsUnchanged: false }) !== null, '立直后改变听牌型不能暗杠');
  ok(ankanBlocker({ handSize: 14, meldCount: 0, count: 4, riichi: true, waitsUnchanged: true }) === null, '立直后听牌型不变可以暗杠');
  // 有 1 副露时手牌应是 11 张
  ok(ankanBlocker({ handSize: 11, meldCount: 1, count: 4, riichi: false, waitsUnchanged: true }) === null, '副露后 11 张可以暗杠');
  ok(ankanBlocker({ handSize: 13, meldCount: 1, count: 4, riichi: false, waitsUnchanged: true }) !== null, '副露后张数不对不能暗杠');

  ok(kakanBlocker({ handSize: 13, meldCount: 0, count: 1, hasPon: true }) !== null, '没摸牌不能加杠');
  ok(kakanBlocker({ handSize: 14, meldCount: 0, count: 0, hasPon: true }) !== null, '手里没有第 4 张不能加杠');
  ok(kakanBlocker({ handSize: 14, meldCount: 0, count: 1, hasPon: false }) !== null, '没碰过不能加杠');
  ok(kakanBlocker({ handSize: 14, meldCount: 0, count: 1, hasPon: true }) === null, '摸到第 4 张且碰过 → 可以加杠');

  ok(sameWaits(new Set([1, 2]), new Set([2, 1])) === true, '等待集合相同（顺序无关）');
  ok(sameWaits(new Set([1, 2]), new Set([1, 3])) === false, '等待集合不同');
  ok(sameWaits(new Set(), new Set()) === true, '空集相等');
}

console.log(`\nrules.test.mjs: ${pass} 通过, ${fails.length} 失败`);
for (const f of fails) console.log('  ✗ ' + f);
if (fails.length) process.exitCode = 1;
