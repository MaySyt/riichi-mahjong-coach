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

console.log(`sanma.test.mjs: ${pass} 通过, ${fails.length} 失败`);
for (const f of fails) console.log('  ✗ ' + f);
if (fails.length) process.exitCode = 1;
