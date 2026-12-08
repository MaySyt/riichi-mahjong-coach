// 吃 / 碰 / 杠 / 立直 的规则规格测试。
// 之前 9 组测试只测「引擎函数」和「随机对局不崩」，没有一条验证过鸣牌后的数据结构，
// 所以「暗杠缺张数守卫」「食替范围过宽」「鸣牌座次优先失效」这些 bug 一直没被发现。
//
// 牌索引：1m..9m = 0..8，1p..9p = 9..17，1s..9s = 18..26，东南西北白发中 = 27..33
import { SimGame } from '../app/sim.js';
import { parseHand } from '../app/engine/tiles.js';
import { waitingTiles } from '../app/engine/waits.js';
import { chiCombos, kuikaeForbidden } from '../app/rules/claims.js';

let pass = 0;
const fails = [];
function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) pass++;
  else fails.push(`${label}: 期望 ${b}，实际 ${a}`);
}
function ok(cond, label) {
  if (cond) pass++;
  else fails.push(`${label}: 期望 true，实际 ${cond}`);
}

/** '123m456p789s11z' → [0,1,2,12,...] */
function tilesOf(str) {
  const counts = parseHand(str);
  const out = [];
  for (let i = 0; i < 34; i++) for (let k = 0; k < counts[i]; k++) out.push(i);
  return out;
}
function toCounts(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) c[t]++;
  return c;
}

/** 造一个冻结 AI 的对局：AI 不会自动打牌，方便逐条验证规则 */
function rig(pc = 4, opts = {}) {
  const g = new SimGame(pc, { sync: false, ...opts });
  g.aiDiscard = () => {}; // 冻结 AI，否则牌局会自己往前走
  g.wall = new Array(40).fill(0).map((_, i) => i % 34);
  g.rinshanPool = [0, 0, 1, 1];
  g.deadWall = new Array(10).fill(0).map((_, i) => i % 34);
  g.doraIndicators = [0];
  g.uraIndicators = [1];
  g.kanCount = 0;
  g.kanPlayers = new Set();
  g.callCount = 0;
  g.aiClaims = [];
  g.pendingClaims = null;
  g.over = false;
  g.finishedBy = undefined;
  g.kyotaku = 0;
  g.honba = 0;
  g.firstDiscards = [];
  return g;
}

/** 指定某家的手牌（默认清空副露/牌河/立直状态） */
function setHand(g, seat, str, { drawn = null } = {}) {
  const p = g.players[seat];
  p.hand = tilesOf(str);
  p.melds = [];
  p.river = [];
  p.drawn = drawn;
  p.riichi = false;
  p.riichiDiscardPending = false;
  p.ippatsu = false;
  p.doubleRiichi = false;
  p.score = 25000;
  p.discardCount = 0;
  return p;
}

/** 让 deg 家打出一张牌：需要该家 14 张、轮到该家、phase=discard */
function makeDiscard(g, seat, tile, handStr) {
  setHand(g, seat, handStr, { drawn: tile });
  g.turnSeat = seat;
  g.phase = 'discard';
  return g.discard(seat, tile);
}

/* ---------------- 数据结构 ---------------- */

{
  const g = new SimGame(4);
  const total =
    g.players.reduce((n, p) => n + p.hand.length, 0) + g.wall.length + g.deadWall.length + g.rinshanPool.length;
  // 庄家起手就摸了第 14 张
  eq(g.players.map((p) => p.hand.length), [14, 13, 13, 13], '开局：庄家 14 张、其余 13 张');
  eq(total, 136, '开局：全场 136 张');
  eq(g.rinshanPool.length, 4, '四麻：岭上池 4 张');
  eq(g.deadWall.length, 10, '四麻：王牌区 10 张（表宝 1 + 里宝 1 + 杠宝 8）');
  eq(g.doraIndicators.length, 1, '开局：1 张宝牌指示牌');
  eq(g.uraIndicators.length, 1, '开局：1 张里宝指示牌');

  const g3 = new SimGame(3);
  const t3 =
    g3.players.reduce((n, p) => n + p.hand.length, 0) + g3.wall.length + g3.deadWall.length + g3.rinshanPool.length;
  eq(g3.rinshanPool.length, 8, '三麻：岭上池 8 张');
  eq(t3, 108, '三麻：全场 108 张（去掉 2~8 万）');
}

/* ---------------- 碰 ---------------- */

{
  const g = rig();
  ok(makeDiscard(g, 1, 11, '123456789m123p11z'), '碰：打出 3p');
  const p = setHand(g, 2, '33p123m456s789s11z'); // 13 张，有 3p 对子
  const before = p.hand.length;
  const opts = g.findClaimOptions(2, 11, 1);
  ok(Array.isArray(opts) && opts.some((o) => o.action === 'pon'), '碰：给出碰的选项');
  ok(g._applyClaim(2, 1, 11, { action: 'pon', tile: 11 }), '碰：执行成功');
  eq(g.players[2].melds.length, 1, '碰：副露 +1');
  eq(g.players[2].melds[0].type, 'pon', '碰：副露类型 pon');
  eq(g.players[2].melds[0].tiles.length, 3, '碰：副露是 3 张');
  eq(g.players[2].hand.length, before - 2, '碰：手牌 -2');
  eq(g.players[2].drawn, null, '碰：碰完没有摸牌');
  eq(g.turnSeat, 2, '碰：轮到碰牌者');
  eq(g.phase, 'discard', '碰：进入打牌阶段');
  eq(g.callCount, 1, '碰：鸣牌计数 +1');
  eq(g.players[1].river.length, 0, '碰：被碰的牌从牌河移走');
}

{
  const g = rig();
  ok(makeDiscard(g, 1, 11, '123456789m123p11z'), '碰：再打一张 3p');
  setHand(g, 2, '3p123m456s789s11z'); // 13 张，只有 1 张 3p
  eq(g.findClaimOptions(2, 11, 1), null, '碰：只有 1 张时不能碰');
}

/* ---------------- 明杠 / 暗杠 / 加杠 ---------------- */

{
  const g = rig();
  ok(makeDiscard(g, 1, 11, '123456789m123p11z'), '明杠：打出 3p');
  setHand(g, 2, '333p123m456s789s1z'); // 13 张，三张 3p
  const opts = g.findClaimOptions(2, 11, 1);
  ok(Array.isArray(opts) && opts.some((o) => o.action === 'kan'), '明杠：给出杠的选项');
  ok(g._applyClaim(2, 1, 11, { action: 'kan', tile: 11 }), '明杠：执行成功');
  eq(g.players[2].melds[0].type, 'minkan', '明杠：副露类型 minkan');
  eq(g.players[2].melds[0].tiles.length, 4, '明杠：副露是 4 张');
  eq(g.players[2].hand.length, 10, '明杠：补摸前 10 张');
  eq(g.kanCount, 1, '明杠：杠数 +1');
  eq(g.kanPlayers.has(2), true, '明杠：记录杠牌者');
  eq(g.rinshanPool.length, 4, '明杠：补摸前岭上池不动');
  g.drawRinshan(); // 手动补摸（非 sync 模式下 scheduleDraw 是定时器）
  eq(g.players[2].hand.length, 11, '明杠：补摸后 11 张（14-3）');
  eq(g.rinshanPool.length, 3, '明杠：补摸后岭上池 -1');
  eq(g.phase, 'discard', '明杠：补摸后进入打牌阶段');
}

{
  const g = rig();
  setHand(g, 0, '3333p123m456s789s1z', { drawn: 11 }); // 14 张，四张 3p
  g.turnSeat = 0;
  g.phase = 'discard';
  ok(g.doAnkan(11), '暗杠：14 张时可以杠');
  eq(g.players[0].melds[0].type, 'ankan', '暗杠：副露类型 ankan');
  eq(g.players[0].hand.length, 10, '暗杠：补摸前 10 张');
  g.drawRinshan();
  eq(g.players[0].hand.length, 11, '暗杠：补摸后 11 张');
  eq(g.rinshanPool.length, 3, '暗杠：岭上池 -1');

  const g2 = rig();
  setHand(g2, 0, '3333p123m456s789s'); // 13 张，没摸牌
  g2.turnSeat = 0;
  g2.phase = 'discard';
  eq(g2.doAnkan(11), false, '暗杠：13 张（还没摸牌）必须禁止');
}

{
  const g = rig();
  g.turnSeat = 0;
  g.phase = 'discard';
  const p = setHand(g, 0, '3p123m456s789s1z'); // 11 张（副露 1 组 + 摸牌）
  p.melds = [{ type: 'pon', tiles: [11, 11, 11], fromSeat: 3 }];
  ok(g.doKakan(11), '加杠：11 张（刚摸牌）时可以加杠');
  eq(g.players[0].melds[0].type, 'kakan', '加杠：副露变 kakan');
  eq(g.players[0].hand.length, 10, '加杠：手牌 -1（补摸前 10 张）');
  g.drawRinshan();
  eq(g.players[0].hand.length, 11, '加杠：补摸后 11 张');

  const g2 = rig();
  g2.turnSeat = 0;
  g2.phase = 'discard';
  const p2 = setHand(g2, 0, '3p123m45s1z'); // 10 张：副露 1 组、还没摸牌
  p2.melds = [{ type: 'pon', tiles: [11, 11, 11], fromSeat: 3 }];
  eq(g2.doKakan(11), false, '加杠：没摸牌时必须禁止');
}

{
  // 加杠被别人抢杠（枪槓）
  const g = rig();
  g.turnSeat = 0;
  g.phase = 'discard';
  const p = setHand(g, 0, '3p123m456s789s1z');
  p.melds = [{ type: 'pon', tiles: [11, 11, 11], fromSeat: 3 }];
  // 座位 1 听 3p：11 张里凑 13 张等待 3p 的形（用 3p 单骑不好造，这里直接 stub 判定）
  g.checkWin = (seat, tile, isTsumo) => {
    if (seat === 1 && tile === 11 && !isTsumo) {
      return { agari: true, ok: true, han: 2, fu: 30, points: 2000, yaku: ['枪槓'], yakumanCount: 0, paoSeat: -1, isDealer: false, isTsumo: false };
    }
    return { agari: true, ok: false, reason: '无役' };
  };
  ok(g.doKakan(11), '抢杠：有人荣和时也算执行');
  eq(g.finishedBy, 'chankan', '抢杠：结束原因记为 chankan');
  eq(g.over, true, '抢杠：本局结束');
}

/* ---------------- 吃 + 食替 ---------------- */

{
  // 用 2m3m 吃 1m → 123m，食替禁止「1m（现物）」和「4m（同型筋）」
  const g = rig();
  ok(makeDiscard(g, 3, 0, '123456789m123p11z'), '吃：上家打出 1m');
  setHand(g, 0, '2m3m123p456p789p11z'); // 13 张
  const opts = g.findClaimOptions(0, 0, 3) || [];
  const chi = opts.filter((o) => o.action === 'chi');
  ok(chi.length > 0, '吃：能吃到 1m');
  ok(g._applyClaim(0, 3, 0, chi[0]), '吃：执行成功');
  eq(g.players[0].melds[0].type, 'chi', '吃：副露类型 chi');
  eq(g.players[0].hand.length, 11, '吃：手牌 -2');
  eq(Array.from(g.kuikaeForbidden || []).sort((a, b) => a - b), [0, 3], '吃：吃低端时禁 1m 与 4m');
}

{
  // 嵌张 2m4m 吃 3m → 只禁 3m 本身
  const g = rig();
  ok(makeDiscard(g, 3, 2, '123456789m123p11z'), '吃：上家打出 3m');
  setHand(g, 0, '2m4m123p456p789p11z'); // 13 张
  const opts = g.findClaimOptions(0, 2, 3) || [];
  const chi = opts.filter((o) => o.action === 'chi');
  ok(chi.length > 0, '吃：能吃到嵌张 3m');
  ok(g._applyClaim(0, 3, 2, chi[0]), '吃：嵌张执行成功');
  eq(Array.from(g.kuikaeForbidden || []).sort((a, b) => a - b), [2], '吃：嵌张只禁 3m');
}

{
  const g = rig();
  setHand(g, 0, '2m3m123p456p789p11z');
  eq(g.findClaimOptions(0, 2, 1), null, '吃：不能吃下家（只能吃上家）的牌');
  // 字牌不能吃
  setHand(g, 0, '1z2z123p456p789p11z');
  eq(g.findClaimOptions(0, 28, 3), null, '吃：字牌不能吃');
}

{
  const g = rig();
  setHand(g, 0, '2m3m123p456p789p11z');
  g.wall = []; // 海底
  eq(g.findClaimOptions(0, 0, 3), null, '吃：海底牌不能鸣');
}

/* ---------------- 立直 ---------------- */

{
  const g = rig();
  const hand = tilesOf('123456789m11p123s');
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.turnSeat = 0;
  g.phase = 'discard';
  ok(g.canDeclareRiichi(0), '立直：门清听牌可以立直');
  ok(g.declareRiichi(0), '立直：宣言成功');
  eq(g.players[0].score, 24000, '立直：扣 1000 点');
  eq(g.kyotaku, 1, '立直：供托 +1');
  eq(g.players[0].riichi, true, '立直：标记 riichi');
  eq(g.players[0].riichiDiscardPending, true, '立直：等待打出宣言牌');
  ok(/立直/.test(g.message), '立直：给出宣言提示');

  // 自动挑：打掉后仍听牌的牌 / 破坏听牌的牌
  const counts = toCounts(hand);
  const unique = [...new Set(hand)];
  const keep = unique.filter((t) => {
    const c = counts.slice();
    c[t] -= 1;
    return waitingTiles(c, 0).length > 0;
  });
  const breaks = unique.find((t) => !keep.includes(t));
  ok(keep.length > 0, '立直：存在保持听牌的打法');
  if (breaks !== undefined) {
    const before = g.players[0].hand.length;
    eq(g.discard(0, breaks), false, '立直：打掉会破坏听牌的牌必须拒绝');
    eq(g.players[0].hand.length, before, '立直：被拒绝时手牌不变');
    ok(/听牌/.test(g.message), '立直：拒绝时说明原因');
  }
  ok(g.discard(0, keep[0]), '立直：打出保持听牌的牌可以通过');
  eq(g.players[0].hand.length, 13, '立直：打完后 13 张');
  eq(g.players[0].riichiDiscardPending, false, '立直：宣言牌打完后不再 pending');
}

{
  const g = rig();
  setHand(g, 0, '13579m2468p135s7z'); // 14 张散牌
  g.turnSeat = 0;
  g.phase = 'discard';
  eq(g.canDeclareRiichi(0), false, '立直：打哪张都不能保持听牌时不能立直');
}

{
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.players[0].melds = [{ type: 'pon', tiles: [13, 13, 13], fromSeat: 1 }];
  eq(g.canDeclareRiichi(0), false, '立直：有副露（非门清）不能立直');
}

{
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.players[0].score = 900;
  g.turnSeat = 0;
  g.phase = 'discard';
  eq(g.canDeclareRiichi(0), false, '立直：点数不足 1000 不能立直');
}

{
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.wall = [0, 1, 2];
  g.turnSeat = 0;
  g.phase = 'discard';
  eq(g.canDeclareRiichi(0), false, '立直：牌山不足 4 张不能立直');
}

{
  // 立直后只能摸切
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.turnSeat = 0;
  g.phase = 'discard';
  g.declareRiichi(0);
  const counts = toCounts(g.players[0].hand);
  const keep = [...new Set(g.players[0].hand)].find((t) => {
    const c = counts.slice();
    c[t] -= 1;
    return waitingTiles(c, 0).length > 0;
  });
  g.discard(0, keep);
  // 下一巡：摸到 5s，只能摸切
  const p = g.players[0];
  p.hand = tilesOf('123456789m11p12s');
  p.drawn = 23;
  p.hand.push(23);
  g.turnSeat = 0;
  g.phase = 'discard';
  const other = p.hand.find((t) => t !== 23);
  eq(g.discard(0, other), false, '立直后：不能打手牌（只能摸切）');
  eq(g.discard(0, 23), true, '立直后：可以摸切');
}

{
  // 双立直边界：第一巡（turnCount 0~3）成立，第二巡（4）不成立
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.turnSeat = 0;
  g.phase = 'discard';
  g.turnCount = 3;
  g.declareRiichi(0);
  eq(g.players[0].doubleRiichi, true, '双立直：turnCount=3 仍然成立');

  const g2 = rig();
  setHand(g2, 0, '123456789m11p123s', { drawn: 20 });
  g2.turnSeat = 0;
  g2.phase = 'discard';
  g2.turnCount = 4;
  g2.declareRiichi(0);
  eq(!!g2.players[0].doubleRiichi, false, '双立直：turnCount=4（第二巡）不成立');
}

{
  const g = rig();
  setHand(g, 0, '123456789m11p123s', { drawn: 20 });
  g.players[0].riichi = true;
  eq(g.findClaimOptions(0, 11, 1), null, '立直后：不能鸣牌');
}

/* ---------------- 座次优先 / 副露上限 ---------------- */

{
  // 座位 2 离放铳者（座位 1）最近，座位 0 最远；两边都能碰 3p
  const g = rig();
  const p1 = setHand(g, 1, '123456789m123p11z', { drawn: 11 }); // 14 张，含 3p
  setHand(g, 2, '33p123m456789s11z'); // 13 张，能碰
  setHand(g, 0, '33p123m456789s22z'); // 13 张，也能碰
  g.aiPickClaim = () => ({ action: 'pon', tile: 11 });
  g.turnSeat = 1;
  g.phase = 'discard';
  ok(g.discard(1, 11), '座次优先：打出 3p');
  eq(g.pendingClaims, null, '座次优先：更近的 AI 要碰时，不再问我');
  eq(g.players[2].melds.length, 1, '座次优先：碰落在座位 2');
  eq(g.players[0].melds.length, 0, '座次优先：我（座位 0）没有鸣到');
}

{
  const g = rig();
  setHand(g, 2, '33p123m456789s11z');
  g.players[2].melds = [0, 1, 2, 3].map(() => ({ type: 'pon', tiles: [0, 0, 0], fromSeat: 3 }));
  eq(g.findClaimOptions(2, 11, 1), null, '四副露后：不能再鸣牌');
}

/* ---------------- 不变量随机跑 ---------------- */

{
  const g = new SimGame(4);
  let bad = 0;
  for (let step = 0; step < 400; step++) {
    if (g.over) break;
    const seat = g.turnSeat;
    const p = g.players[seat];
    const base = 13 - 3 * p.melds.length;
    if (p.hand.length !== base && p.hand.length !== base + 1) bad++;
    if (seat === g.me && g.phase === 'discard' && g.players[seat].hand.length === base + 1) {
      const tile = g.aiPickDiscard(seat);
      if (!g.discard(seat, tile)) g.nextTurn();
    } else {
      g.aiDiscard(seat);
    }
    if (g.players.some((x) => x.hand.length > 14)) bad++;
  }
  eq(bad, 0, '不变量：手牌张数始终在 13-3m / 14-3m 之间');
}

/* ---------------- 纯规则函数（app/rules/claims.js） ---------------- */

{
  eq(chiCombos(2, toCounts([0, 1])), [[1, 2]], 'chiCombos：3m 用 1m2m 吃（高端）');
  eq(chiCombos(1, toCounts([0, 2])), [[1, 3]], 'chiCombos：2m 用 1m3m 吃（嵌张）');
  eq(chiCombos(0, toCounts([1, 2])), [[2, 3]], 'chiCombos：1m 用 2m3m 吃（低端）');
  eq(chiCombos(8, toCounts([7, 6])), [[7, 8]], 'chiCombos：9m 用 7m8m 吃');
  eq(chiCombos(0, toCounts([1])), [], 'chiCombos：只有 2m 不能吃 1m');
  eq(chiCombos(27, toCounts([28, 29])), [], 'chiCombos：字牌不能吃');

  const f1 = kuikaeForbidden(0, [1, 2]); // 2m3m 吃 1m
  eq(f1.slice().sort((a, b) => a - b), [0, 3], 'kuikae：吃低端禁 1m 与 4m');
  const f2 = kuikaeForbidden(2, [1, 3]); // 2m4m 吃 3m
  eq(f2, [2], 'kuikae：嵌张只禁 3m');
  const f3 = kuikaeForbidden(5, [3, 4]); // 4m5m 吃 6m
  eq(f3.slice().sort((a, b) => a - b), [2, 5], 'kuikae：吃高端禁 6m 与 3m');
  eq(kuikaeForbidden(5, [3, 4]).length, 2, 'kuikae：同一花色不会越界');
}

/* ---------------- 途中流局与鸣牌的优先级 ---------------- */

{
  const g = rig(4);
  // 座位 0 立直中，摸切 1m；座位 1 手里有一对 1m，本来可以碰
  setHand(g, 0, '123456789m123p11s', { drawn: 0 });
  g.players[0].riichi = true;
  g.players[0].riichiDiscardPending = false;
  setHand(g, 1, '11m123456789p12s');
  for (let i = 1; i < 4; i++) g.players[i].riichi = true;
  g.turnSeat = 0;
  g.phase = 'discard';
  const ret = g.discard(0, 0);
  ok(ret === true, '四家立直：discard 正常返回');
  ok(g.finishedBy === 'ryuukyoku', '四家立直：立即流局（不会被别人的碰吞掉）');
  ok(g.abortive === true, '四家立直：标记为途中流局（连庄）');
  ok(g.over === true, '四家立直：对局结束');
  ok(g.players[1].melds.length === 0, '四家立直：没有发生碰');
}

/* ---------------- 玩家荣和 / 见逃 ---------------- */

{
  const g = rig(4);
  // 座位 1 打出 5p，座位 0（我）听 5p 且点数够和
  setHand(g, 0, '123m456m789m123s5p');
  setHand(g, 1, '234567m234s55p11z');
  g.players[0].hand = tilesOf('123m456m789m123s55p'); // 听 5p 的对倒？改成明确听 5p
  g.players[0].hand = tilesOf('123m456m789m123s5p');
  g.turnSeat = 1;
  g.phase = 'discard';
  g.turnCount = 6;
  g.callCount = 1; // 避免被判天和/地被
  g.ronPrompt = true;
  g.discard(1, 13); // 5p
  ok(g.phase === 'claim', '荣和询问：进入响应阶段');
  ok(g.pendingClaims && g.pendingClaims.kind === 'ron', '荣和询问：pendingClaims.kind === ron');
  ok(/荣和/.test(g.message), '荣和询问：提示里写明可以荣和');
  g.doClaim({ action: 'ron' });
  ok(g.over === true, '荣和询问：点荣和就对局结束');
  ok(g.finishedBy === 'ron', '荣和询问：结束原因 ron');
  ok(g.winner === 0, '荣和询问：和牌者是我');
}

{
  const g = rig(4);
  setHand(g, 0, '123m456m789m123s5p');
  setHand(g, 1, '234567m234s55p11z');
  g.players[0].hand = tilesOf('123m456m789m123s5p');
  g.turnSeat = 1;
  g.phase = 'discard';
  g.turnCount = 6;
  g.callCount = 1;
  g.ronPrompt = true;
  g.discard(1, 13);
  const okClaim = g.doClaim({ action: 'pass' });
  ok(okClaim === true, '见逃：doClaim 正常返回');
  ok(g.over === false, '见逃：对局继续');
  ok(g.players[0].sameTurnMissed === 13, '见逃：记为同巡振听');
  ok(g.players[0].riichiMissed.length === 0, '见逃：没立直就不记立直振听');
}

/* ---------------- 立直后的暗杠限制 ---------------- */

{
  const g = rig(4);
  // 会改变听牌型（2m 双碰 → 5z 单骑）
  setHand(g, 0, '1111m234m567m789m5z');
  g.players[0].riichi = true;
  g.turnSeat = 0;
  g.phase = 'discard';
  ok(g.doAnkan(0) === false, '立直后暗杠：会改变听牌型时必须拒绝');
  // 听牌型不变时应当允许（1111m 当暗杠，剩 234p/567p/789s + 5z 单骑）
  setHand(g, 0, '1111m234p567p789s5z');
  g.players[0].riichi = true;
  ok(g.doAnkan(0) === true, '立直后暗杠：听牌型不变时允许');
}

/* ---------------- 三麻拔北 ---------------- */

{
  const g = rig(3, { sync: true });
  setHand(g, 0, '234m567m234p55s11z');
  g.players[0].hand = tilesOf('234m567m234p55s1z');
  g.players[0].hand.push(30); // 摸到北
  g.players[0].drawn = 30;
  g.players[0].riichi = true;
  g.players[0].ippatsu = true;
  g.turnSeat = 0;
  g.phase = 'north';
  const before = g.players[0].hand.length;
  const rinshan = g.rinshanPool.length;
  ok(g.doNorth() === true, '拔北：可以执行');
  ok(g.players[0].northCount === 1, '拔北：计数 +1（结算时算 1 张宝牌）');
  ok(g.players[0].hand.length === before - 1 + 1, '拔北：少一张北、补摸一张');
  ok(g.rinshanPool.length === rinshan - 1, '拔北：补摸从岭上池取');
  ok(g.players[0].ippatsu === false, '拔北：破坏一发');
  ok(g.callCount >= 1, '拔北：计入鸣牌次数（不能算天和）');
}

console.log(`\nsim-claims.test.mjs: ${pass} 通过, ${fails.length} 失败`);
if (fails.length) {
  for (const f of fails) console.log('  ✗ ' + f);
  process.exitCode = 1;
}
