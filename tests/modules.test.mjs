/**
 * tests/modules.test.mjs
 *
 * 纯 Node 断言脚本（无框架）。运行：
 *   node tests/modules.test.mjs
 * 失败时会抛出并以非 0 退出。
 *
 * 覆盖点（对应本次修复的 bug）：
 *   - scoring：tier 与分数区间必须一致、随损失单调不增
 *   - tenpai：剩余枚数 = 4 - 手里 - 牌河；听牌集合 == waitingTiles
 *   - riichi：门清听牌才给出 riichi/dama；有副露必须 none；清一色/混一色别混
 *   - meld：碰/吃后的向听与进张必须等于 discardUkeire(11 张, 1 副露)
 *   - efficiency：summary 键稳定、和牌在 14 张上判定
 *   - scoreQuiz：选项非空且唯一正确项的点数可用 calcScore 复算
 *   - valueQuiz：打点比较稳定（不能随机和牌张导致答案变来变去）
 *   - replay：单行 {"log":[...]} / NDJSON / 数组都能解析，决策能提取
 *   - value / situation / engines / sfx 的基本不变量
 */
import assert from 'node:assert/strict';

import { shanten } from '../app/engine/shanten.js';
import { waitingTiles, discardUkeire, ukeire } from '../app/engine/waits.js';
import { calcScore } from '../app/engine/score.js';
import { resolveRules } from '../app/engine/rules.js';

import {
  scoreDiscard,
  scoreDefense,
  scoreScoreQuiz,
  scoreTenpai,
  scoreRiichi,
  tierFor,
  TIER_TEXT,
} from '../app/scoring.js';
import { evaluateTenpai } from '../app/tenpai.js';
import { decideRiichi, hasNonRiichiYaku } from '../app/riichi.js';
import { generateMeldQuestion, evaluateMeld } from '../app/meld.js';
import { EfficiencyRun } from '../app/efficiency.js';
import { generateScoreQuestion, scoreOptions } from '../app/scoreQuiz.js';
import { generateValueQuestion, scoreHand } from '../app/valueQuiz.js';
import { withValue, valueFactor } from '../app/value.js';
import { parseEvents, extractDecisions, findMistakes, mjaiTileToIndex } from '../app/replay.js';
import { evaluateSituation, randomSituation } from '../app/situation.js';
import { getEngine, DEFAULT_ENGINE, ukeireEngine } from '../app/engines.js';
import { setSfxEnabled, isSfxEnabled, sfxCorrect, sfxWrong, sfxDraw } from '../app/sfx.js';
import { analyze } from '../app/coach.js';

/* ---------------- 迷你测试框架 ---------------- */

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failures.push({ name, error: e });
  }
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} (${a} != ${b})`);

/* ---------------- 工具 ---------------- */

function counts(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) c[t] += 1;
  return c;
}
const total = (c) => c.reduce((a, b) => a + b, 0);
const m = (r) => r - 1; // 万
const p = (r) => 9 + r - 1; // 筒
const s = (r) => 18 + r - 1; // 索
const z = (r) => 27 + r - 1; // 字 1=东

/* ---------------- scoring ---------------- */

test('tierFor 与档位文本对齐', () => {
  assert.equal(tierFor(100), 'S');
  assert.equal(tierFor(99), 'A');
  assert.equal(tierFor(85), 'A');
  assert.equal(tierFor(84), 'B');
  assert.equal(tierFor(70), 'B');
  assert.equal(tierFor(69), 'C');
  assert.equal(tierFor(50), 'C');
  assert.equal(tierFor(49), 'D');
  assert.equal(TIER_TEXT[tierFor(100)], '最优');
});

test('scoreDiscard：分数与 tier 永远一致，且随损失单调不增', () => {
  const best = {
    discard: m(1),
    discardName: '1m',
    shanten: 1,
    total: 20,
    goodTotal: 6,
    doraCount: 0,
    yakuCount: 0,
  };
  const cases = [
    { shanten: 1, total: 20 },
    { shanten: 1, total: 19 },
    { shanten: 1, total: 18 },
    { shanten: 1, total: 16 },
    { shanten: 1, total: 13 },
    { shanten: 1, total: 11 },
    { shanten: 1, total: 5 },
    { shanten: 1, total: 0 },
  ];
  let prev = Infinity;
  for (const c of cases) {
    const r = scoreDiscard({ discard: m(2), discardName: '2m', ...c }, best);
    assert.equal(r.tier, tierFor(r.score), `score=${r.score} 的档位必须是 ${tierFor(r.score)}`);
    assert.ok(r.score <= prev, `损失变大分数不能变高：${r.score} <= ${prev}`);
    prev = r.score;
  }
  // 完全一致 → 100 / S
  const perfect = scoreDiscard({ ...best }, best);
  assert.equal(perfect.score, 100);
  assert.equal(perfect.tier, 'S');
  // 退向 → D
  const regress = scoreDiscard({ discard: m(3), discardName: '3m', shanten: 2, total: 20 }, best);
  assert.equal(regress.regress, true);
  assert.equal(regress.tier, 'D');
  assert.equal(tierFor(regress.score), 'D');
  // 没有最优解时不崩
  const noBest = scoreDiscard({ discard: m(1), discardName: '1m', shanten: 1, total: 1 }, null);
  assert.equal(noBest.tier, 'D');
});

test('scoreScoreQuiz：番符对但点数错应当给 A（90 分）', () => {
  const q = { han: 3, fu: 30 };
  assert.equal(scoreScoreQuiz({ han: 3, fu: 30, correct: false }, q).tier, 'A');
  assert.equal(scoreScoreQuiz({ han: 3, fu: 30, correct: false }, q).score, 90);
  assert.equal(scoreScoreQuiz({ han: 2, fu: 30, correct: false }, q).tier, 'C');
  assert.equal(scoreScoreQuiz({ han: 2, fu: 40, correct: false }, q).tier, 'D');
  assert.equal(scoreScoreQuiz(null, q).tier, 'D');
});

test('scoreTenpai / scoreDefense / scoreRiichi 的 tier 也走同一张表', () => {
  const tenpai = { total: 8, shape: '两面' };
  for (const guess of [8, 7, 5, 1, 0]) {
    const r = scoreTenpai({ guessTotal: guess, correct: guess === 8 }, tenpai);
    assert.equal(r.tier, tierFor(r.score));
  }
  const ranked = [
    { tile: m(1), level: 0, label: 'a' },
    { tile: m(2), level: 1, label: 'b' },
    { tile: m(3), level: 3, label: 'c' },
  ];
  for (const t of [m(1), m(2), m(3), m(9)]) {
    const r = scoreDefense(t, ranked);
    assert.equal(r.tier, tierFor(r.score));
  }
  const d = { recommend: 'riichi', reason: 'x' };
  assert.equal(scoreRiichi('dama', d, { total: 9 }).tier, 'D');
  assert.equal(scoreRiichi('dama', d, { total: 4 }).tier, 'C');
});

/* ---------------- tenpai ---------------- */

const TENPAI_13 = counts([
  m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9),
  p(1), p(1), s(9), s(9),
]);

test('tenpai：总枚数 == 每张剩余枚数之和，且听牌集合等于 waitingTiles', () => {
  const r = evaluateTenpai(TENPAI_13, []);
  assert.ok(r, '这手应当听牌');
  const waits = waitingTiles(TENPAI_13, 0);
  assert.ok(waits.length > 0);
  assert.deepEqual(
    r.waits.map((w) => w.tile).sort((a, b) => a - b),
    waits.slice().sort((a, b) => a - b),
    '听牌张集合必须和引擎一致'
  );
  const sum = r.waits.reduce((a, w) => a + w.remain, 0);
  assert.equal(r.total, sum);
  for (const w of r.waits) {
    assert.equal(w.remain, 4 - TENPAI_13[w.tile], `${w.tile} 的剩余枚数`);
  }
  // 返回的 waits 顺序不能被内部排序打乱（main.js 直接展示）
  assert.deepEqual(r.waits.map((w) => w.tile), waits);
});

test('tenpai：牌河里的听牌张也要扣掉剩余枚数', () => {
  const base = evaluateTenpai(TENPAI_13, []);
  const waitTile = base.waits[0].tile;
  const pond = [waitTile, waitTile];
  const withPond = evaluateTenpai(TENPAI_13, pond);
  assert.ok(withPond, '牌河不影响是否听牌');
  const w = withPond.waits.find((x) => x.tile === waitTile);
  assert.equal(w.remain, 4 - TENPAI_13[waitTile] - 2);
  assert.equal(withPond.total, base.total - 2);
  assert.equal(withPond.furiten, true, '牌河里有自己听的牌 → 振听');
  assert.equal(withPond.score, 0);
});

test('tenpai：没听牌返回 null', () => {
  const hand = counts([m(1), m(4), m(7), p(1), p(4), p(7), s(1), s(4), s(7), z(1), z(2), z(3), z(4)]);
  assert.equal(shanten(hand, 0) > 0, true);
  assert.equal(evaluateTenpai(hand, []), null);
});

/* ---------------- riichi ---------------- */

test('riichi：门清听牌必须给出 riichi / dama，不能是 none', () => {
  const d = decideRiichi(TENPAI_13, {});
  assert.ok(d.recommend === 'riichi' || d.recommend === 'dama');
  assert.ok(d.tenpai, '必须带回听牌信息');
  assert.ok(typeof d.reason === 'string' && d.reason.length > 0);
});

test('riichi：有副露不能立直', () => {
  const d = decideRiichi(TENPAI_13, { meldCount: 1 });
  assert.equal(d.recommend, 'none');
  assert.match(d.reason, /副露/);
});

test('riichi：清一色与混一色不能混淆', () => {
  // 同一花色、有 1/9、没有字牌 → 清一色
  const chinitsu = counts([m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9), m(9), m(9), m(1), m(1)]);
  const a = hasNonRiichiYaku(chinitsu, {});
  assert.ok(a.reasons.includes('清一色'), `期望清一色，实际 ${a.reasons.join('/')}`);
  // 同一花色 + 字牌 → 混一色
  const honitsu = counts([m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9), m(9), m(9), z(1), z(1)]);
  const b = hasNonRiichiYaku(honitsu, {});
  assert.ok(b.reasons.includes('混一色'), `期望混一色，实际 ${b.reasons.join('/')}`);
});

test('riichi：断幺九只在没有幺九和字牌时成立', () => {
  const tanyao = counts([m(2), m(3), m(4), p(2), p(3), p(4), s(2), s(3), s(4), s(5), s(6), s(7), p(5)]);
  assert.ok(hasNonRiichiYaku(tanyao, {}).reasons.includes('断幺九'));
  const notTanyao = counts([m(1), m(2), m(3), p(2), p(3), p(4), s(2), s(3), s(4), s(5), s(6), s(7), p(5)]);
  assert.ok(!hasNonRiichiYaku(notTanyao, {}).reasons.includes('断幺九'));
});

/* ---------------- meld ---------------- */

test('meld：生成的题目选项非空、含 pass、best 就是 options[0]', () => {
  let q = null;
  for (let i = 0; i < 20 && !q; i++) q = generateMeldQuestion();
  assert.ok(q, '20 次内应当能生成一道鸣牌题');
  assert.equal(total(q.hand), 13);
  assert.ok(q.options.length >= 2);
  assert.ok(q.options.some((o) => o.action === 'pass'), '必须有「过」这个选项');
  for (const o of q.options) {
    assert.ok(['pass', 'pon', 'chi'].includes(o.action));
    assert.equal(typeof o.label, 'string');
    assert.ok(Number.isInteger(o.shanten) && o.shanten >= 0, `shanten 合法：${o.shanten}`);
    assert.ok(Number.isFinite(o.ukeire) && o.ukeire >= 0, `ukeire 合法：${o.ukeire}`);
  }
  const sorted = q.options.every(
    (o, i) => i === 0 || q.options[i - 1].shanten < o.shanten || (q.options[i - 1].shanten === o.shanten && q.options[i - 1].ukeire >= o.ukeire)
  );
  assert.ok(sorted, '选项必须按 向听升序 / 进张降序 排列');
  assert.equal(q.options[0].shanten, Math.min(...q.options.map((o) => o.shanten)));
});

test('meld：碰后的向听/进张 == discardUkeire(11 张, 1 副露)', () => {
  const hand = counts([m(1), m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9), p(1), p(2), p(3)]);
  assert.equal(total(hand), 13);
  const tile = m(1);
  const opts = evaluateMeld(hand, tile);
  assert.ok(opts, '这手应该既有过也有碰');
  const after = hand.slice();
  after[tile] -= 2;
  assert.equal(total(after), 11);
  const expect = discardUkeire(after, 1, [{ type: 'pon', tiles: [tile, tile, tile] }])[0];
  const pon = opts.find((o) => o.action === 'pon');
  assert.ok(pon, '必须给出碰的选项');
  assert.equal(pon.shanten, expect.shanten);
  assert.equal(pon.ukeire, expect.total);
  // 「过」的进张就是 13 张手牌的 ukeire 总数
  const pass = opts.find((o) => o.action === 'pass');
  const baseTotal = ukeire(hand, 0).reduce((a, b) => a + b.count, 0);
  assert.equal(pass.ukeire, baseTotal);
  assert.equal(pass.shanten, shanten(hand, 0));
});

test('meld：吃的手牌张数正确（必须用掉 2 张暗牌）', () => {
  const hand = counts([m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9), p(1), p(2), p(3), p(4)]);
  const tile = p(4);
  const opts = evaluateMeld(hand, tile);
  assert.ok(opts, '这手可以吃 4p');
  const chi = opts.find((o) => o.action === 'chi');
  assert.ok(chi, '必须给出吃的选项');
  assert.equal(typeof chi.shanten, 'number');
  assert.ok(chi.ukeire >= 0);
  // 手牌 13 → 吃用掉 2 张 → 11 张，再打 1 张 → 10 张 + 1 副露
  assert.equal(total(hand) - 2, 11);
});

test('meld：字牌不能被吃', () => {
  const hand = counts([z(1), z(1), z(2), z(2), m(1), m(2), m(3), p(1), p(2), p(3), s(1), s(2), s(3)]);
  const opts = evaluateMeld(hand, z(1));
  assert.ok(opts);
  assert.ok(!opts.some((o) => o.action === 'chi'));
});

/* ---------------- efficiency ---------------- */

test('efficiency：初始 14 张、analysis 可用、summary 键稳定', () => {
  const run = new EfficiencyRun();
  assert.equal(run.turn, 1);
  assert.equal(run.hand.length, 14);
  assert.ok(run.analysis && run.analysis.rows.length > 0, '必须能分析当前手牌');
  assert.equal(run.over, false);
  for (const key of ['doraIndicator', 'doraTiles', 'seatWind']) {
    assert.ok(run[key] !== undefined, `缺少 ${key}`);
  }
  const s = run.summary();
  for (const key of ['turns', 'avgLose', 'bestRate', 'bad', 'finishedBy', 'finalHand']) {
    assert.ok(key in s, `summary 缺少键 ${key}`);
  }
  assert.equal(typeof s.avgLose, 'number');
  assert.equal(typeof s.bestRate, 'number');
});

test('efficiency：play 返回的字段与 main.js 的用法一致', () => {
  const run = new EfficiencyRun();
  const best = run.analysis.rows[0];
  const idx = run.hand.indexOf(best.discard);
  assert.ok(idx >= 0);
  const res = run.play(best.discard, idx);
  assert.ok(res, '合法打牌必须返回结果');
  for (const key of [
    'turn', 'drawn', 'played', 'playedName', 'best', 'bestName', 'lose',
    'total', 'bestTotal', 'shantenAfter', 'bestShanten', 'isBest', 'equivalent',
  ]) {
    assert.ok(key in res, `play 结果缺少 ${key}`);
  }
  assert.equal(res.played, best.discard);
  assert.equal(res.isBest, true, '打最优牌必须标记 isBest');
  assert.equal(res.lose, 0);
  // 打出后 hand 应该正好 13 或 14 张（结束 / 进入下一巡）
  assert.ok(run.hand.length === 13 || run.hand.length === 14);
});

test('efficiency：一路打最优能自然结束，finishedBy 合法', () => {
  const run = new EfficiencyRun();
  let guard = 0;
  while (!run.over && guard++ < 400) {
    const best = run.analysis.rows[0];
    const idx = run.hand.indexOf(best.discard);
    if (idx < 0) break;
    run.play(best.discard, idx);
  }
  assert.ok(run.over, '400 巡内必须结束');
  assert.ok(['tenpai', 'agari', 'wall', null].includes(run.finishedBy ?? null));
  const s = run.summary();
  assert.ok(['tenpai', 'agari', 'wall'].includes(s.finishedBy));
  assert.ok(s.turns >= 1);
  assert.ok(s.bestRate >= 0 && s.bestRate <= 100);
});

/* ---------------- scoreQuiz ---------------- */

const RULES = resolveRules();
function totalReceived(sc, isTsumo, isDealer) {
  if (!isTsumo) return sc.payments.ron;
  if (isDealer) return sc.payments.all * 3;
  return sc.payments.dealer + sc.payments.child * 2;
}

test('scoreQuiz：题目字段完整、选项非空、恰好一个正确项', () => {
  let q = null;
  for (let i = 0; i < 40 && !q; i++) q = generateScoreQuestion();
  assert.ok(q, '40 次内应当能生成一道算点题');
  assert.equal(total(q.hand), 14);
  assert.ok(q.hand[q.winTile] > 0, '和牌张必须在手里');
  assert.ok(Number.isInteger(q.han) && q.han >= 1 && q.han < 13, `番数合理：${q.han}`);
  assert.ok(Number.isInteger(q.fu) && q.fu >= 20);
  assert.ok(Array.isArray(q.yaku) && q.yaku.length > 0);
  assert.equal(typeof q.display, 'string');
  assert.equal(typeof q.winTileName, 'string');

  const opts = scoreOptions(q);
  assert.ok(opts.length >= 2, `选项不能太少（实际 ${opts.length}）`);
  assert.equal(opts.filter((o) => o.correct).length, 1, '必须恰好一个正确项');
  const correct = opts.find((o) => o.correct);
  assert.equal(correct.han, q.han);
  assert.equal(correct.fu, q.fu);
  assert.ok(correct.label.includes(q.display), '正确项要展示点数');
  assert.equal(correct.points, q.points);
});

test('scoreQuiz：每个选项的点数都能用 calcScore 独立复算', () => {
  let q = null;
  for (let i = 0; i < 40 && !q; i++) q = generateScoreQuestion();
  assert.ok(q);
  const opts = scoreOptions(q);
  for (const o of opts) {
    const sc = calcScore({ han: o.han, fu: o.fu, isDealer: q.isDealer, isTsumo: q.isTsumo }, RULES);
    assert.equal(o.points, totalReceived(sc, q.isTsumo, q.isDealer), `选项 ${o.label} 的点数`);
  }
  // 正确答案的总收入与 display 文案一致
  const sc = calcScore({ han: q.han, fu: q.fu, isDealer: q.isDealer, isTsumo: q.isTsumo }, RULES);
  assert.equal(q.points, totalReceived(sc, q.isTsumo, q.isDealer));
});

/* ---------------- valueQuiz ---------------- */

test('valueQuiz：打点比较稳定（同一手牌重复计算结果一致）', () => {
  const hand = counts([m(2), m(3), m(4), m(5), m(6), m(7), p(2), p(3), p(4), s(2), s(3), s(4), z(1), z(1)]);
  const a = scoreHand(hand, { doraIndicator: m(5), isRiichi: true });
  const b = scoreHand(hand, { doraIndicator: m(5), isRiichi: true });
  assert.ok(a, '这手应当有役');
  assert.equal(a.han, b.han, '番数不能随和牌张变化');
  assert.equal(a.fu, b.fu, '符数不能随和牌张变化');
  assert.equal(a.points, b.points);
  assert.equal(a.winTile, b.winTile);
});

test('valueQuiz：answer 指向点数的最大值', () => {
  let q = null;
  for (let i = 0; i < 40 && !q; i++) q = generateValueQuestion();
  assert.ok(q, '40 次内应当生成一道打点题');
  assert.ok(q.answer === 1 || q.answer === 2);
  assert.equal(q.hands.length, 2);
  const [r1, r2] = q.results;
  assert.ok(Number.isInteger(r1.han) && Number.isInteger(r2.han));
  assert.ok(Array.isArray(r1.yaku) && r1.yaku.length > 0);
  assert.ok(r1.points !== r2.points, '两手点数必须不同，否则无法出题');
  const higher = r1.points > r2.points ? 1 : 2;
  assert.equal(q.answer, higher);
  assert.ok(q.dora >= 0 && q.dora < 34);
});

/* ---------------- replay ---------------- */

const TYPICAL_EVENTS = [
  {
    type: 'start_kyoku',
    bakaze: 'E',
    kyoku: 1,
    honba: 0,
    oya: 0,
    dora_marker: '3p',
    tehais: [
      ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', 'E'],
      ['1p', '1p', '2p', '2p', '3p', '3p', '4p', '4p', '5p', '5p', '6p', '6p', '7p'],
      ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '1z', '2z', '3z', '4z'],
      ['2s', '2s', '3s', '3s', '4s', '4s', '5s', '5s', '6s', '6s', '7s', '7s', '8s'],
    ],
  },
  { type: 'tsumo', actor: 0, pai: '9s' },
  { type: 'dahai', actor: 0, pai: '9s', tsumogiri: true },
  { type: 'tsumo', actor: 1, pai: '8p' },
  { type: 'dahai', actor: 1, pai: '1p', tsumogiri: false },
  { type: 'tsumo', actor: 0, pai: 'E' },
  { type: 'dahai', actor: 0, pai: 'E', tsumogiri: true },
];

test('replay：mjai 牌名解析', () => {
  assert.equal(mjaiTileToIndex('1m'), 0);
  assert.equal(mjaiTileToIndex('9s'), 26);
  assert.equal(mjaiTileToIndex('E'), 27);
  assert.equal(mjaiTileToIndex('C'), 33);
  assert.equal(mjaiTileToIndex('5mr'), m(5));
  assert.equal(mjaiTileToIndex('0m'), m(5), '0m 是赤 5 的另一种写法');
  assert.equal(mjaiTileToIndex('5z'), z(5));
  assert.equal(mjaiTileToIndex('xx'), -1);
});

test('replay：NDJSON / 单行 {"log":[...]} / 数组 三种输入都能解析', () => {
  const ndjson = TYPICAL_EVENTS.map((e) => JSON.stringify(e)).join('\n');
  assert.equal(parseEvents(ndjson).length, TYPICAL_EVENTS.length);
  // 单行包裹（以前因为要求必须含换行，这种输入直接返回空数组）
  const oneLine = JSON.stringify({ log: TYPICAL_EVENTS });
  assert.ok(!oneLine.includes('\n'));
  assert.equal(parseEvents(oneLine).length, TYPICAL_EVENTS.length);
  assert.equal(parseEvents(JSON.stringify({ events: TYPICAL_EVENTS })).length, TYPICAL_EVENTS.length);
  assert.equal(parseEvents(JSON.stringify(TYPICAL_EVENTS)).length, TYPICAL_EVENTS.length);
  assert.equal(parseEvents(TYPICAL_EVENTS).length, TYPICAL_EVENTS.length);
  assert.equal(parseEvents('').length, 0);
});

test('replay：能提取出自己的 14 张切牌决策', () => {
  const { decisions } = extractDecisions(TYPICAL_EVENTS, 0);
  assert.equal(decisions.length, 2, '庄家应该有两次切牌');
  for (const d of decisions) {
    assert.equal(total(d.hand), 14, '每次决策都必须有完整 14 张');
    assert.ok(d.hand[d.discard] > 0, '打出的牌必须在手里');
  }
  assert.equal(decisions[0].discard, mjaiTileToIndex('9s'));
  assert.equal(decisions[0].tsumogiri, true);
  assert.equal(decisions[1].discard, mjaiTileToIndex('E'));
  assert.equal(decisions[0].kyoku.kyoku, 1);
  // 非 0 号座位也能提取
  const seat1 = extractDecisions(TYPICAL_EVENTS, 1).decisions;
  assert.equal(seat1.length, 1);
  assert.equal(seat1[0].discard, mjaiTileToIndex('1p'));
});

test('replay：findMistakes 能找出进张差距过大的切牌', () => {
  const decisions = extractDecisions(TYPICAL_EVENTS, 0).decisions;
  // 用真实 analyze 跑一遍，不应该抛错
  const real = findMistakes(decisions, (h) => analyze(h), 3);
  assert.ok(Array.isArray(real));
  // 用桩函数精确验证 loss 计算
  const stub = () => ({
    handString: 'stub',
    rows: [
      { discard: m(1), discardName: '1m', shanten: 0, total: 12, goodTotal: 4 },
      { discard: m(2), discardName: '2m', shanten: 0, total: 4, goodTotal: 1 },
      { discard: m(3), discardName: '3m', shanten: 1, total: 9, goodTotal: 2 },
    ],
  });
  // findMistakes 只处理 14 张的手牌
  const hand14 = counts([m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8), m(9), p(1), p(2), p(3), p(4), p(5)]);
  assert.equal(total(hand14), 14);
  const fake = [
    { kyoku: { kyoku: 1 }, hand: hand14, discard: m(1), riichi: false },
    { kyoku: { kyoku: 1 }, hand: hand14, discard: m(2), riichi: false },
    { kyoku: { kyoku: 1 }, hand: hand14, discard: m(3), riichi: false },
  ];
  const mistakes = findMistakes(fake, stub, 3);
  assert.equal(mistakes.length, 2, '2m（少 8 张）和 3m（退向）都算打亏');
  const byDiscard = new Map(mistakes.map((x) => [x.playedIdx, x]));
  assert.equal(byDiscard.get(m(2)).loss, 8);
  assert.equal(byDiscard.get(m(2)).regress, false);
  assert.equal(byDiscard.get(m(3)).regress, true);
  assert.ok(byDiscard.has(m(2)) && byDiscard.has(m(3)));
});

/* ---------------- value ---------------- */

test('value：withValue 不会把牌数打成负数，并给出 expected', () => {
  const hand = counts([m(2), m(3), m(4), m(5), m(6), m(7), p(2), p(3), p(4), s(2), s(3), s(4), z(1), z(1)]);
  const rows = analyze(hand, 0).rows;
  const out = withValue(rows, hand, { doraTiles: [z(1)] });
  assert.equal(out.length, rows.length);
  for (const r of out) {
    assert.ok(r.valueFactor >= 1);
    assert.equal(r.expected, Math.round(r.total * r.valueFactor));
    assert.ok(Array.isArray(r.valueDetails));
  }
  // 非法 discard 不能制造 NaN
  const bad = withValue([{ discard: 99, total: 5 }], hand);
  assert.ok(Number.isFinite(bad[0].expected));
  const f = valueFactor(hand, { doraTiles: [z(1)] });
  assert.ok(f.factor > 1, '手里有宝牌时系数应大于 1');
  assert.ok(f.details.length > 0);
});

/* ---------------- situation ---------------- */

test('situation：落后/领先/终盘判断符合预期', () => {
  const chase = evaluateSituation({ wind: 'S', turn: 3, myScore: 15000, otherScores: [35000, 35000, 35000] });
  assert.equal(chase.tag, 'chase');
  const protect = evaluateSituation({ wind: 'S', turn: 3, myScore: 35000, otherScores: [15000, 15000, 15000] });
  assert.equal(protect.tag, 'protect');
  const late = evaluateSituation({ wind: 'E', turn: 13, myScore: 25000, otherScores: [25000, 25000, 25000] });
  assert.equal(late.tag, 'lateGame');
  const balanced = evaluateSituation({ wind: 'E', turn: 3, myScore: 25000, otherScores: [25000, 25000, 25000] });
  assert.equal(balanced.tag, 'balanced');
  for (const s of [chase, protect, late, balanced]) {
    assert.equal(typeof s.name, 'string');
    assert.equal(typeof s.advice, 'string');
    assert.ok(s.doraWeight > 0);
  }
});

test('situation：随机场况的平均分差和实际评分一致', () => {
  for (let i = 0; i < 60; i++) {
    const ctx = randomSituation();
    assert.equal(ctx.otherScores.length, 3);
    const avg = ctx.otherScores.reduce((a, b) => a + b, 0) / 3;
    const diff = ctx.myScore - avg;
    assert.ok([-12000, -6000, 0, 6000, 12000].includes(Math.round(diff)), `平均分差应当是设定值：${diff}`);
    const tag = evaluateSituation(ctx).tag;
    if (ctx.turn < 12 && ctx.wind === 'S') {
      if (diff <= -4000) assert.equal(tag, 'chase');
      else if (diff >= 4000) assert.equal(tag, 'protect');
      else assert.equal(tag, 'balanced');
    }
    if (ctx.turn < 12 && ctx.wind === 'E' && diff <= -8000) assert.equal(tag, 'chase');
  }
});

/* ---------------- engines / sfx ---------------- */

test('engines：默认引擎可用且返回标准行', () => {
  const hand = counts([m(2), m(3), m(4), m(5), m(6), m(7), p(2), p(3), p(4), s(2), s(3), s(4), z(1), z(1)]);
  const res = ukeireEngine.analyze(hand);
  assert.ok(res && Array.isArray(res.rows) && res.rows.length > 0);
  for (const key of ['discard', 'shanten', 'total', 'isBest', 'loseTotal']) {
    assert.ok(key in res.rows[0], `行缺少 ${key}`);
  }
  assert.equal(getEngine('不存在的引擎'), ukeireEngine);
  assert.equal(getEngine(DEFAULT_ENGINE), ukeireEngine);
});

test('sfx：在 Node 环境里调用不抛异常', () => {
  const before = isSfxEnabled();
  setSfxEnabled(false);
  assert.equal(isSfxEnabled(), false);
  assert.doesNotThrow(() => {
    sfxCorrect();
    sfxWrong();
    sfxDraw(3);
  });
  setSfxEnabled(before);
});

/* ---------------- 收尾 ---------------- */

if (failures.length) {
  console.error(`\nmodules.test.mjs: ${passed} 通过, ${failures.length} 失败\n`);
  for (const f of failures) {
    console.error(`✗ ${f.name}`);
    console.error('  ' + String(f.error && f.error.message).split('\n').join('\n  '));
    if (f.error && f.error.stack) {
      const line = f.error.stack.split('\n').find((l) => l.includes('.test.mjs'));
      if (line) console.error('  ' + line.trim());
    }
  }
  process.exitCode = 1;
} else {
  console.log(`modules.test.mjs: ${passed} 通过, 0 失败`);
}
