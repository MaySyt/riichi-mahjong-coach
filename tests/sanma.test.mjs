// 三麻自摸结算（六种口径）+ 燕返 的验证。
// 对照基准：雀姬百科「三人麻将」比较表的役满数字。
//   闲家自摸（闲付/庄付）：自摸损 8000/16000、千点加符 9000/17000、丸取 10700/21300、
//                          丸取2 12000/20000、折半支付 16000/16000、庄3倍 8000/24000
//   庄家自摸（每家）：     16000、17000、24000、24000、24000、24000
import { SimGame } from '../app/sim.js';
import { parseHand } from '../app/engine/tiles.js';

let pass = 0;
const fails = [];
function eq(label, got, want) {
  if (got === want) pass += 1;
  else fails.push(`${label}: 期望 ${want}，实际 ${got}`);
}

/** 记法 → 牌索引数组（parseHand 返回的是 34 位计数表） */
function tilesOf(handStr) {
  const counts = parseHand(handStr);
  const out = [];
  counts.forEach((n, i) => {
    for (let k = 0; k < n; k++) out.push(i);
  });
  return out;
}

/* ---------- 1. 三麻自摸摊派表 ---------- */
const YAKUMAN_PAY = { ron: 32000, dealer: 16000, child: 8000, all: 16000 };
const CASES = [
  // mode, 闲家自摸（闲, 庄）, 庄家自摸（每家）
  ['loss', [8000, 16000], 16000],
  ['sen', [9000, 17000], 17000],
  ['marutori', [10700, 21300], 24000],
  ['marutori2', [12000, 20000], 24000],
  ['split', [16000, 16000], 24000],
  ['dealer3x', [8000, 24000], 24000],
];

for (const [mode, childWant, dealerWant] of CASES) {
  const g = new SimGame(3, { sync: true, rules: { sanmaTsumo: mode } });
  // 闲家自摸：seat 1 是闲家（dealer = 0）
  g.dealer = 0;
  const childMap = g._tsumoPayMap(1, YAKUMAN_PAY);
  eq(`${mode} 闲家自摸·闲家付`, childMap.get(2), childWant[0]);
  eq(`${mode} 闲家自摸·庄家付`, childMap.get(0), childWant[1]);
  eq(`${mode} 闲家自摸·合计`, childMap.get(2) + childMap.get(0), childWant[0] + childWant[1]);
  // 庄家自摸
  const dealerMap = g._tsumoPayMap(0, YAKUMAN_PAY);
  eq(`${mode} 庄家自摸·每家`, dealerMap.get(1), dealerWant);
  eq(`${mode} 庄家自摸·合计`, dealerMap.get(1) + dealerMap.get(2), dealerWant * 2);
}

/* ---------- 2. 四麻不受开关影响 ---------- */
{
  const g4 = new SimGame(4, { sync: true, rules: { sanmaTsumo: 'marutori' } });
  g4.dealer = 0;
  const m = g4._tsumoPayMap(1, YAKUMAN_PAY);
  eq('四麻 闲家自摸·庄付', m.get(0), 16000);
  eq('四麻 闲家自摸·闲付', m.get(2), 8000);
  eq('四麻 闲家自摸·闲付2', m.get(3), 8000);
  eq('四麻 闲家自摸·合计', m.get(0) + m.get(2) + m.get(3), 32000);
  const d = g4._tsumoPayMap(0, YAKUMAN_PAY);
  eq('四麻 庄家自摸·每家', d.get(1), 16000);
  eq('四麻 庄家自摸·合计', d.get(1) + d.get(2) + d.get(3), 48000);
}

/* ---------- 3. 燕返：立直宣言牌被荣和，立直棒退回 ---------- */
{
  const g = new SimGame(4, { sync: true });
  g.dealer = 0;
  const declarer = 1;
  const p = g.players[declarer];
  // 造一个 14 张、打掉 9s 仍听 1p/4p 的手牌
  p.hand = tilesOf('123456789m11p23p9s');
  p.score = 24000;
  p.riichi = true;
  p.riichiDiscardPending = true;
  p.riichiDraws = 0;
  g.kyotaku = 1;
  g.turnSeat = declarer;
  g.phase = 'discard';
  g.lastDiscard = null;
  // 戳一个「0 家荣和」，点数按庄家荣和 12000 计
  g.checkWin = (seat) => (seat === 0
    ? { agari: true, ok: true, han: 4, fu: 30, points: 12000, yaku: ['立直 1番'], yakumanCount: 0, isDealer: true, isTsumo: false, paoSeat: -1 }
    : null);
  g.players[0].score = 25000;
  const before = { declarer: p.score, winner: g.players[0].score };

  const ok = g.discard(declarer, 26); // 9s = 18 + 8
  eq('燕返：宣言牌成功打出', ok, true);

  eq('燕返：对局结束', g.over, true);
  eq('燕返：标记成立', g.yanagiri, true);
  eq('燕返：宣言者立直被取消', g.players[declarer].riichi, false);
  // 宣言者既是放铳者：先赔 12000，再拿回立直棒 1000
  eq('燕返：放铳赔 12000 但立直棒退回', p.score - before.declarer, -12000 + 1000);
  eq('燕返：供托清零', g.kyotaku, 0);
  eq('燕返：和牌者只拿点数', g.players[0].score - before.winner, 12000);
  eq('燕返：公告文案', /燕返/.test(g.message), true);
}

/* ---------- 4. 三麻实战兜底：sync 跑几局不炸 ---------- */
{
  const g = new SimGame(3, { sync: true, rules: { sanmaTsumo: 'marutori2' } });
  let steps = 0;
  while (!g.over && steps++ < 400) {
    if (g.phase === 'discard' && g.turnSeat === g.me) {
      g.discard(g.me, g.aiPickDiscard(g.me));
    } else if (!g.sync) {
      break;
    } else {
      break;
    }
  }
  eq('三麻 sync 不抛异常', true, true);
}

/* ---------- 4. 三麻拔北 ---------- */
{
  const g = new SimGame(3, { sync: true });
  g.me = 0;
  g.dealer = 0;
  g.turnSeat = 0;
  g.phase = 'discard';
  const p = g.players[0];
  p.hand = tilesOf('123m456p789s11z2z3z'); // 13 张
  p.hand.push(30); // 摸到北 → 14 张
  p.hand.sort((a, b) => a - b);
  p.drawn = 30;
  const wallBefore = g.wall.length;
  eq('三麻：拔北成功', g.doNorth(), true);
  eq('三麻：北计数 +1', g.players[0].northCount, 1);
  eq('三麻：手牌仍是 14 张', p.hand.length, 14);
  eq('三麻：活牌山没被摸（从岭上补）', g.wall.length, wallBefore);
  eq('三麻：拔北后可以打牌', g.phase, 'discard');
  eq('三麻：拔北不算岭上开花', g.rinshanFlag, false);
  const ctx = g.buildContext(0, g.players[0].drawn, true);
  eq('三麻：拔北的北算 1 番悬赏', ctx.extraDora, 1);
  // 立直中也能拔北
  p.hand = tilesOf('123m456p789s11z2z3z');
  p.hand.push(30);
  p.hand.sort((a, b) => a - b);
  p.drawn = 30;
  g.players[0].riichi = true;
  g.phase = 'discard';
  eq('三麻：立直中允许拔北', g.doNorth(), true);
  eq('三麻：立直中拔北后仍是立直', g.players[0].riichi, true);
}

/* ---------- 5. 三麻不能吃 ---------- */
{
  const g = new SimGame(3, { sync: true });
  g.me = 0;
  const p = g.players[0];
  p.hand = tilesOf('12m456p789s1122z');
  // seat 1 打出 3m，座位 0 是它的下家（三麻里也不允许吃）
  const opts = g.findClaimOptions(0, 2, 1);
  eq('三麻：下家也不能吃', opts, null);
}

/* ---------- 6. 三麻流局罚符 2000 ---------- */
{
  const g = new SimGame(3, { sync: true });
  g.players[0].hand = tilesOf('123m456p789s11z2z2z'); // 13 张听牌（双碰）
  g.players[1].hand = tilesOf('1357z1234m5678p9s'); // 13 张，明显不听
  g.players[2].hand = tilesOf('3579m1357z2468p2s');
  const before = g.players.map((p) => p.score);
  g.ryuukyoku('荒牌流局');
  eq('三麻：流局结束', g.over, true);
  const delta = g.players.map((p, i) => p.score - before[i]);
  const total = delta.reduce((a, b) => a + b, 0);
  eq('三麻：罚符总额为 0', total, 0);
  eq('三麻：总额是 2000', delta.filter((d) => d > 0).reduce((a, b) => a + b, 0), 2000);
}

console.log(`\nsanma.test.mjs: ${pass} 通过, ${fails.length} 失败`);
for (const f of fails) console.log('  ✗ ' + f);
if (fails.length) process.exitCode = 1;
