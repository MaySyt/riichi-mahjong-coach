// 新增规则测试：天和 / 地和 / 人和、三麻拔北宝牌、杠宝牌翻牌、AI 鸣牌、八连庄 / 西入、顺位结算。
import assert from 'node:assert/strict';
import { SimGame } from '../app/sim.js';
import { parseHand } from '../app/engine/tiles.js';
import { detectYaku } from '../app/engine/yaku.js';
import { resolveRules } from '../app/engine/rules.js';

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failures.push(`${name}: ${e && e.message ? e.message : e}`);
  }
}

/** '123m456p' → 牌索引数组（parseHand 返回的是 34 位计数表） */
function tilesOf(str) {
  const counts = parseHand(str);
  const out = [];
  for (let i = 0; i < counts.length; i++) for (let k = 0; k < counts[i]; k++) out.push(i);
  return out;
}

const WIN14 = '123m456m789m11p234s'; // 14 张
const WIN_TILE = 21; // 4s，在 WIN14 里
const HAND13 = '123m456m789m11p23s'; // 13 张，荣 4s 成 234s

/* ---------------- 天和 / 地和 / 人和 ---------------- */

test('天和：庄家配牌即和', () => {
  const g = new SimGame(4, { sync: true });
  const dealer = g.dealer;
  g.over = false;
  g.turnCount = 0;
  g.callCount = 0;
  g.players[dealer].hand = tilesOf(WIN14);
  g.players[dealer].melds = [];
  g.players[dealer].discardCount = 0;
  const ctx = g.buildContext(dealer, WIN_TILE, true);
  assert.equal(ctx.isTenhou, true, '庄家首摸应当判为天和');
  assert.equal(ctx.isChiihou, false);
  const y = detectYaku(ctx, resolveRules({}));
  assert.ok(y.list.some((x) => x.name === '天和'), '应当检出天和役满');
});

test('地和：闲家首摸即和', () => {
  const g = new SimGame(4, { sync: true });
  const child = (g.dealer + 1) % 4;
  g.over = false;
  g.turnCount = 1;
  g.callCount = 0;
  g.players[child].hand = tilesOf(WIN14);
  g.players[child].melds = [];
  g.players[child].discardCount = 0;
  const ctx = g.buildContext(child, WIN_TILE, true);
  assert.equal(ctx.isChiihou, true);
  assert.equal(ctx.isTenhou, false);
});

test('人和：需要 rules.renhou 打开', () => {
  const make = (renhou) => {
    const g = new SimGame(4, { sync: true, rules: { renhou } });
    const child = (g.dealer + 1) % 4;
    g.over = false;
    g.turnCount = 1;
    g.callCount = 0;
    g.players[child].hand = tilesOf(HAND13);
    g.players[child].melds = [];
    g.players[child].discardCount = 0;
    return g.buildContext(child, WIN_TILE, false);
  };
  const off = make(false);
  assert.equal(off.isRenhou, false, '关掉规则时不应判人和');
  const on = make(true);
  assert.equal(on.isRenhou, true, '打开规则后闲家首次荣和应判人和');
  const y = detectYaku(on, resolveRules({ renhou: true }));
  assert.ok(y.list.some((x) => x.name === '人和'), '应当检出人和');
  assert.equal(y.list.find((x) => x.name === '人和').han, 5);
});

test('人和：庄家不成立', () => {
  const g = new SimGame(4, { sync: true, rules: { renhou: true } });
  const dealer = g.dealer;
  g.turnCount = 1;
  g.callCount = 0;
  g.players[dealer].hand = tilesOf(HAND13);
  g.players[dealer].melds = [];
  const ctx = g.buildContext(dealer, WIN_TILE, false);
  assert.equal(ctx.isRenhou, false);
});

/* ---------------- 三麻拔北宝牌 ---------------- */

test('三麻：拔北每张算 1 张宝牌', () => {
  const g = new SimGame(3, { sync: true });
  g.turnCount = 6; // 避免误判成天和/地和（役满不吃宝牌）
  g.callCount = 1;
  const seat = (g.dealer + 1) % 3;
  // 777z = 中中中（役牌），234m/567m/789m 三个顺子，55s 雀头
  g.players[seat].hand = tilesOf('777z234m567m789m55s');
  g.players[seat].melds = [];
  g.players[seat].northCount = 2;
  g.doraIndicators = [];
  g.uraIndicators = [];
  const ctx = g.buildContext(seat, 22, true);
  assert.equal(ctx.extraDora, 2);
  const y = detectYaku(ctx, resolveRules({}));
  assert.equal(y.doraHan, 2, `拔北 2 张应当正好 +2 番，实际 ${y.doraHan}`);
});

test('四麻：没有拔北宝牌', () => {
  const g = new SimGame(4, { sync: true });
  const seat = g.me;
  g.players[seat].hand = tilesOf('123m456m789m11p234s');
  g.players[seat].melds = [];
  g.players[seat].northCount = 2;
  g.doraIndicators = [];
  g.uraIndicators = [];
  assert.equal(g.buildContext(seat, 26, true).extraDora, 0);
});

test('三麻：1m 指示牌的宝牌是 9m', () => {
  const g = new SimGame(3, { sync: true });
  g.turnCount = 6;
  g.callCount = 1;
  const seat = (g.dealer + 1) % 3;
  // 777z + 234m/567m/789m + 55s：含一张 9m
  g.players[seat].hand = tilesOf('777z234m567m789m55s');
  g.players[seat].melds = [];
  g.players[seat].northCount = 0;
  g.doraIndicators = [0]; // 1m 指示牌
  g.uraIndicators = [];
  const ctx = g.buildContext(seat, 22, true);
  const y = detectYaku(ctx, resolveRules({}));
  // 9m 一张 → 1 番；若按四麻口径 2m 是宝牌，则 0 番
  assert.equal(y.doraHan, 1, `三麻 1m 指示牌应当让 9m 成为宝牌，实际 ${y.doraHan} 番`);
});

/* ---------------- 杠宝牌 ---------------- */

test('杠宝牌：四次杠能翻出 4 张新指示牌', () => {
  const g = new SimGame(4, { sync: true });
  g.deadWall = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  g.doraIndicators = [0];
  g.uraIndicators = [1];
  for (let i = 0; i < 4; i++) g.flipKanDora();
  assert.equal(g.doraIndicators.length, 5, '应当是 1 张表宝牌 + 4 张杠宝牌');
  assert.equal(g.uraIndicators.length, 5);
  assert.deepEqual(g.doraIndicators.slice(1), [2, 4, 6, 8]);
});

/* ---------------- AI 鸣牌 ---------------- */

test('AI 会在有役路线时鸣牌', () => {
  const g = new SimGame(4, { sync: true });
  g.turnCount = 5;
  g.wall = new Array(20).fill(0);
  const seat = (g.dealer + 1) % 4;
  // 77z（中中）+ 三个顺子 + 55s：1 向听，碰中即听
  g.players[seat].hand = tilesOf('77z234m567m789m5p9p');
  g.players[seat].melds = [];
  g.players[seat].riichi = false;
  const before = g.counts(seat);
  const pick = g.aiPickClaim(seat, 33, g.me, [{ action: 'pon', label: '碰', tile: 33 }]);
  assert.ok(pick && pick.action === 'pon', '碰役牌应当让 AI 鸣牌');
  // 会真的把牌拿走并立起副露
  const ok = g._applyClaim(seat, g.me, 33, pick);
  assert.equal(ok, true);
  assert.equal(g.players[seat].melds.length, 1);
  assert.equal(g.players[seat].melds[0].type, 'pon');
  assert.equal(g.players[seat].hand.length, 11);
  assert.equal(before[33], 2);
});

test('AI 不会为了无役的面子鸣牌', () => {
  const g = new SimGame(4, { sync: true });
  g.turnCount = 5;
  g.wall = new Array(20).fill(0);
  const seat = (g.dealer + 1) % 4;
  // 有幺九牌 → 断幺九无望；碰 1s 也没有役
  g.players[seat].hand = tilesOf('11s234m567m789m5p9p');
  g.players[seat].melds = [];
  g.players[seat].riichi = false;
  const pick = g.aiPickClaim(seat, 18, g.me, [{ action: 'pon', label: '碰', tile: 18 }]);
  assert.equal(pick, null, '无役路线时不应该鸣牌');
});

test('AI 不鸣会破坏听牌的牌 / 立直后不鸣', () => {
  const g = new SimGame(4, { sync: true });
  const seat = (g.me + 1) % 4;
  g.over = false;
  g.wall = new Array(20).fill(0);
  g.players[seat].hand = tilesOf('123m456m789m11p234s');
  g.players[seat].melds = [];
  g.players[seat].riichi = true;
  const opts = g.findClaimOptions(seat, 4, g.me);
  assert.equal(opts, null, '立直后不能鸣牌');
});

/* ---------------- 八连庄 / 西入 ---------------- */

test('八连庄：庄家连续和牌 8 次即终局', () => {
  const g = new SimGame(4, { sync: true });
  g.over = false;
  g.finishedBy = 'tsumo';
  g.winner = g.dealer;
  g.renchanCount = 7;
  g.phase = 'over';
  const cont = g.nextRound();
  assert.equal(cont, false);
  assert.equal(g.finishedBy, 'end');
  assert.ok(/八连庄/.test(g.message), g.message);
});

test('西入：南场结束无人达 30000 点时进入西场', () => {
  const g = new SimGame(4, { sync: true });
  g.over = false;
  g.tonpuu = false;
  g.extendMode = false;
  g.roundWind = 2; // 南场已打完
  g.roundNumber = 0;
  g.players.forEach((p) => { p.score = 25000; });
  g.finishedBy = 'ryuukyoku';
  g.abortive = false;
  g.startKyoku = () => {}; // 不让它真的发牌
  const cont = g.nextRound();
  assert.equal(g.extendMode, true, '应当进入西入');
  assert.equal(cont, true, '西入后应当继续');
});

test('西入：有人达到 30000 点则终局', () => {
  const g = new SimGame(4, { sync: true });
  g.over = false;
  g.tonpuu = false;
  g.extendMode = false;
  g.roundWind = 2;
  g.roundNumber = 0;
  g.players.forEach((p, i) => { p.score = i === 0 ? 32000 : 22000; });
  g.finishedBy = 'ryuukyoku';
  g.abortive = false;
  const cont = g.nextRound();
  assert.equal(cont, false);
  assert.equal(g.finishedBy, 'end');
});

/* ---------------- 顺位结算 ---------------- */

test('顺位：四麻 uma 与千点换算', () => {
  const g = new SimGame(4, { sync: true });
  const scores = [40000, 30000, 20000, 10000];
  g.players.forEach((p, i) => { p.score = scores[i]; });
  const rows = g.standings();
  assert.deepEqual(rows.map((r) => r.score), [40000, 30000, 20000, 10000]);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4]);
  assert.deepEqual(rows.map((r) => r.uma), [15, 5, -5, -15]);
  // (40000-30000)/1000 + 15 = 25
  assert.equal(rows[0].pt, 25);
  assert.equal(rows[3].pt, -35);
});

test('顺位：三麻 uma 为 +15/+5/-15', () => {
  const g = new SimGame(3, { sync: true });
  g.players.forEach((p, i) => { p.score = [45000, 40000, 25000][i]; });
  const rows = g.standings();
  assert.deepEqual(rows.map((r) => r.uma), [15, 5, -15]);
  assert.equal(rows[0].pt, 20); // (45000-40000)/1000 + 15
});

/* ---------------- 汇总 ---------------- */

console.log(`rules-extra.test.mjs: ${passed} 通过, ${failures.length} 失败`);
if (failures.length) {
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
}
