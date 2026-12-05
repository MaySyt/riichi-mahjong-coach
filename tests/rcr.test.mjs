// 对照 EMA RCR（Riichi Competition Rules 2016）做的规则交叉检查。
//
// PDF 原书无法在本环境解析（web_fetch 不支持 application/pdf），
// 因此这里逐条对照的是 RCR 的公开条文摘要：
//   - https://riichi.wiki/index.php?title=EMA_Riichi_Competition_Rules
//   - RCR 2016 EN / CH 版正文（www.mahjong-europe.org）
//   - 「The Riichi becomes active only if the tile you discard when you declare Riichi passes.
//      If another player wins by Ron off of the tile you discarded, the declaration doesn't take effect.」
//   - 「After calling Pon or Chii, any tile may be discarded by the caller.」（RCR 不禁止食替）
//   - 「In a double ron, the riichi sticks and the honba bonus go only to the winner nearest the discarder.」
import { SimGame } from '../app/sim.js';
import { parseHand } from '../app/engine/tiles.js';
import { PINFU_TSUMO_FU, CHIITOI_FU } from '../app/engine/fu.js';

let pass = 0;
const fails = [];
function eq(label, got, want) {
  if (got === want) pass += 1;
  else fails.push(`${label}: 期望 ${want}，实际 ${got}`);
}
function ok(label, cond, extra = '') {
  if (cond) pass += 1;
  else fails.push(`${label}${extra ? '（' + extra + '）' : ''}`);
}
function tilesOf(handStr) {
  const counts = parseHand(handStr);
  const out = [];
  counts.forEach((n, i) => {
    for (let k = 0; k < n; k++) out.push(i);
  });
  return out;
}

/* ---------- 1. 立直的条件（RCR 3.3.1） ---------- */
{
  const g = new SimGame(4, { sync: true });
  g.dealer = 0;
  g.turnSeat = 0;
  g.phase = 'discard';
  g.players[0].hand = tilesOf('123456789m11p23p9s');
  eq('RCR 立直：门清听牌可以立直', g.canDeclareRiichi(0), true);

  // 副露后不能立直
  const g2 = new SimGame(4, { sync: true });
  g2.turnSeat = 0;
  g2.phase = 'discard';
  g2.players[0].hand = tilesOf('123456m11p23p789s9s');
  g2.players[0].melds = [{ type: 'pon', tiles: [27, 27, 27] }];
  eq('RCR 立直：有副露不能立直', g2.canDeclareRiichi(0), false);

  // 点数不足 1000 不能立直
  const g3 = new SimGame(4, { sync: true });
  g3.turnSeat = 0;
  g3.phase = 'discard';
  g3.players[0].hand = tilesOf('123456789m11p23p9s');
  g3.players[0].score = 900;
  eq('RCR 立直：点数不足 1000 不能立直', g3.canDeclareRiichi(0), false);

  // 牌山不足 4 张不能立直
  const g4 = new SimGame(4, { sync: true });
  g4.turnSeat = 0;
  g4.phase = 'discard';
  g4.players[0].hand = tilesOf('123456789m11p23p9s');
  g4.wall = [1, 2, 3];
  eq('RCR 立直：牌山不足 4 张不能立直', g4.canDeclareRiichi(0), false);
}

/* ---------- 2. 立直宣言牌必须保持听牌 + 之后只能摸切 ---------- */
{
  const g = new SimGame(4, { sync: true });
  g.turnSeat = 0;
  g.phase = 'discard';
  const p = g.players[0];
  p.hand = tilesOf('123456789m11p23p9s');
  p.riichi = true;
  p.riichiDiscardPending = true;
  // 打 3p 会拆掉 23p 的搭子 → 不听牌，必须拒绝
  eq('RCR 立直：宣言牌不能让听牌消失', g.discard(0, 11), false);
  eq('RCR 立直：拒绝时给出提示', /听牌/.test(g.message), true);

  // 宣言通过后，下一巡只能摸切
  p.riichiDiscardPending = false;
  p.hand = tilesOf('123456789m11p23p');
  p.drawn = 26; // 摸到 9s
  p.hand.push(26);
  g.turnSeat = 0;
  g.phase = 'discard';
  eq('RCR 立直：不能打手里别的牌', g.discard(0, 25), false);
  eq('RCR 立直：只能打刚摸的牌', g.discard(0, 26), true);
}

/* ---------- 3. 三种振听（RCR 3.3.12） ---------- */
{
  const g = new SimGame(4, { sync: true });
  const p = g.players[0];
  p.hand = tilesOf('123456789m11p23p'); // 听 1p(9) / 4p(12)
  p.river = [9];
  let r = g.checkWin(0, 9, false);
  eq('RCR 舍牌振听：河里出现过的听牌不能荣和', r && r.reason, '舍牌振听');

  p.river = [];
  p.sameTurnMissed = 9;
  r = g.checkWin(0, 9, false);
  eq('RCR 同巡振听：本巡见逃后不能荣和', r && r.reason, '同巡振听');

  p.sameTurnMissed = null;
  p.riichiMissed = [9];
  r = g.checkWin(0, 9, false);
  eq('RCR 立直振听：立直后见逃要一直摸', r && r.reason, '立直振听');
}

/* ---------- 4. 途中流局（RCR 4.x）：四家立直 ---------- */
{
  const g = new SimGame(4, { sync: true });
  for (const p of g.players) p.riichi = true;
  const fired = g.checkSuuchaRiichi();
  eq('RCR 四家立直：流局', fired, true);
  eq('RCR 四家立直：状态', g.finishedBy, 'ryuukyoku');
  eq('RCR 四家立直：记为途中流局（连庄）', g.abortive, true);
}

/* ---------- 5. 荒牌流局 + 不听罚符 3000（RCR 4.2） ---------- */
{
  const g = new SimGame(4, { sync: true });
  g.players[0].hand = tilesOf('123456789m11p23p'); // 听牌
  g.players[1].hand = tilesOf('147m147p147s1z2z'); // 不听
  g.players[2].hand = tilesOf('258m258p258s3z4z');
  g.players[3].hand = tilesOf('369m369p369s5z6z');
  const before = g.players.map((p) => p.score);
  g.ryuukyoku('荒牌流局');
  const after = g.players.map((p) => p.score);
  eq('RCR 荒牌流局：听牌者 +3000', after[0] - before[0], 3000);
  eq('RCR 荒牌流局：每个不听者 -1000', after[1] - before[1], -1000);
  eq('RCR 荒牌流局：点数守恒', after.reduce((a, b) => a + b, 0), before.reduce((a, b) => a + b, 0));
  eq('RCR 荒牌流局：记为流局', g.finishedBy, 'ryuukyoku');
}

/* ---------- 6. 符数特例（RCR 附录「平和 20 符 / 七对子 25 符」） ---------- */
{
  eq('RCR 平和自摸 20 符', PINFU_TSUMO_FU, 20);
  eq('RCR 七对子 25 符', CHIITOI_FU, 25);
}

/* ---------- 7. 本实现的刻意差异（RCR 允许、本项目禁止） ---------- */
{
  const g = new SimGame(4, { sync: true });
  const p = g.players[0];
  p.hand = tilesOf('123456789m11p23p9s');
  g.turnSeat = 0;
  g.phase = 'discard';
  g.kuikaeForbidden = [4]; // 赤 5 的普通牌 5
  eq('差异①RCR 允许食替，本项目禁止（与雀魂/天凤一致）', g.discard(0, 4), false);
  ok('差异①提示文案', /食替/.test(g.message), g.message);
}

{
  // RCR 4.1：双响时放铳者分别与每位和牌者结算，本场点数每家都算；
  // 立直棒「和牌者若是立直方拿回自己那根，剩下的归离放铳者最近的赢家」。
  // 本项目与此一致（天凤 / WRC 是头跳，只剩最近的一家，见 README 的差异表）
  const g = new SimGame(4, { sync: true });
  g.dealer = 0;
  g.turnSeat = 1;
  g.phase = 'discard';
  g.players[1].hand = tilesOf('147m147p147s1z2z9s');
  g.kyotaku = 2;
  g.players[0].score = 25000;
  g.players[2].score = 25000;
  g.players[1].score = 25000;
  g.checkWin = (seat) => (seat === 0 || seat === 2
    ? { agari: true, ok: true, han: 3, fu: 30, points: 3900, yaku: ['立直 1番'], yakumanCount: 0, isDealer: seat === g.dealer, isTsumo: false, paoSeat: -1 }
    : null);
  const before = g.players.map((p) => p.score);
  g.discard(1, 26);
  // 放铳者是 seat 1，从下家方向数 2 → 3 → 0，最近的赢家是 seat 2
  eq('双响：两位赢家都结算（RCR 允许多数和牌）', g.players[0].score - before[0], 3900);
  eq('双响：最近的赢家拿供托', g.players[2].score - before[2], 3900 + 2000);
  eq('双响：供托清空', g.kyotaku, 0);
  eq('双响：放铳者分别付两家', g.players[1].score - before[1], -7800);
}

{
  // RCR 4.1：立直过的和牌者先拿回自己的立直棒，剩下的才归最近的赢家
  const g = new SimGame(4, { sync: true });
  g.dealer = 0;
  g.turnSeat = 1;
  g.phase = 'discard';
  g.players[1].hand = tilesOf('147m147p147s1z2z9s');
  g.kyotaku = 2;
  g.players.forEach((p) => { p.score = 25000; });
  g.players[0].riichi = true; // 远家也立直了，且这次和牌
  g.checkWin = (seat) => (seat === 0 || seat === 2
    ? { agari: true, ok: true, han: 2, fu: 30, points: 2000, yaku: ['立直 1番', '断幺九 1番'], yakumanCount: 0, isDealer: seat === g.dealer, isTsumo: false, paoSeat: -1 }
    : null);
  const before = g.players.map((p) => p.score);
  g.discard(1, 26);
  eq('双响：立直的和牌者拿回自己的立直棒', g.players[0].score - before[0], 2000 + 1000);
  eq('双响：剩下的立直棒归最近的赢家', g.players[2].score - before[2], 2000 + 1000);
  eq('双响：立直棒清空', g.kyotaku, 0);
}

console.log(`rcr.test.mjs: ${pass} 通过, ${fails.length} 失败`);
for (const f of fails) console.log('  ✗ ' + f);
if (fails.length) process.exitCode = 1;
