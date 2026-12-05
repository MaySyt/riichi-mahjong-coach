// 牌理引擎校验：向听 / 听牌 / 役种 / 符数 / 和牌判定与振听 / 待牌辅助
// ---------------------------------------------------------------------------
// 期望值全部按标准日麻规则给出；默认规则集 = 雀魂四人段位场 `makeRules()`
//   kuitan=true / kiriageMangan=false / renfonPairFu=4 / doubleYakuman=true
//   凡与规则集相关的用例均在断言标签里注明所用规则集。
// 牌索引：0-8=1m-9m, 9-17=1p-9p, 18-26=1s-9s, 27-33=东南西北白发中。
// 运行：node tests/engine.test.mjs
import { parseHand, strToTile, totalTiles, tileToStr } from '../app/engine/tiles.js';
import { shanten, shantenChiitoi, shantenKokushi, shantenStandard } from '../app/engine/shanten.js';
import { waitingTiles, ukeire, discardUkeire } from '../app/engine/waits.js';
import {
  isAgari,
  agariForms,
  decomposeStandard,
  isChiitoi,
  isKokushi,
  isKokushi13Tenpai,
} from '../app/engine/agari.js';
import { detectYaku } from '../app/engine/yaku.js';
import { calcFu, isPinfu } from '../app/engine/fu.js';
import { makeRules } from '../app/engine/rules.js';
import {
  isDiscardFuriten,
  isTemporaryFuriten,
  isRiichiFuriten,
  isFuriten,
  canRon,
  canRonReasons,
} from '../app/engine/furiten.js';
import { isRyanmenWait, ryanmenWaits } from '../app/engine/shape.js';

// ===========================================================================
// 断言框架（收集失败，最后统一打印）
// ===========================================================================
let pass = 0;
const fails = [];

function show(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}
function eq(label, actual, expected) {
  if (Object.is(actual, expected)) {
    pass += 1;
    return;
  }
  fails.push(`${label}: 期望 ${show(expected)}，实际 ${show(actual)}`);
}
function eqList(label, actual, expected) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    pass += 1;
    return;
  }
  fails.push(`${label}: 期望 ${b}，实际 ${a}`);
}
function ok(label, cond, detail = '') {
  if (cond) {
    pass += 1;
    return;
  }
  fails.push(`${label}${detail ? `（${detail}）` : ''}`);
}

// 默认规则集：雀魂四人段位场
const R_SAKURA = makeRules();
// 天凤四人段位战：doubleYakuman=false, kokushiChankanAnkan=false, renfonPairFu=4
const R_TENHOU = makeRules({
  doubleYakuman: false,
  kokushiChankanAnkan: false,
  kiriageMangan: false,
  renfonPairFu: 4,
});

/** 副露构造器 */
const chi = (t) => ({ type: 'chi', tiles: [t, t + 1, t + 2] });
const pon = (t) => ({ type: 'pon', tiles: [t, t, t] });
const minkan = (t) => ({ type: 'minkan', tiles: [t, t, t, t] });
const ankan = (t) => ({ type: 'ankan', tiles: [t, t, t, t] });
const kakan = (t) => ({ type: 'kakan', tiles: [t, t, t, t] });

/**
 * 构造和牌上下文。默认：自家为南家（自风 28）、场风东（27）、非自摸、无副露。
 * 期望值中凡依赖风的都显式传入。
 */
function C(handStr, winStr, over = {}) {
  return {
    hand: parseHand(handStr),
    winTile: strToTile(winStr),
    melds: [],
    isTsumo: false,
    roundWind: 27,
    seatWind: 28,
    ...over,
  };
}

// ===========================================================================
// 1. 向听数
// ===========================================================================
{
  const CASES = [
    ['123m456m789p123s11z', 0, -1, '和牌形（14 张）'],
    ['123m456p789s234s99s', 0, -1, '四面子一雀头'],
    ['123m456m789p123s1z', 0, 0, '单骑听牌'],
    ['123m456m789p1122s', 0, 0, '双碰听牌'],
    ['123m456m789p11s12s', 0, 0, '两面听牌'],
    ['123m456p789s234s9s', 0, 0, '单骑听牌（4 面子完成）'],
    ['123m456m789p55z9s1p', 0, 1, '一向听：3 面子 + 雀头 + 2 孤张'],
    ['123m456p55z12s4s7p1p', 0, 2, '二向听：2 面子 + 雀头 + 1 搭子'],
    ['1122m3344p5566s7z', 0, 0, '七对子听牌'],
    ['11m22m33p44p55s1z2z3z', 0, 1, '七对子一向听（5 对 + 3 孤张）'],
    ['19m19p19s1234567z', 0, 0, '国士十三面听'],
    ['1119m19p19s23456z', 0, 1, '国士一向听（11 种 + 雀头）'],
    ['123m456m789p123s12z', 0, 0, '14 张：切一张即可听牌'],
  ];
  for (const [hand, mc, expected, why] of CASES) {
    eq(`向听 · ${why} [${hand}]`, shanten(parseHand(hand), mc), expected);
  }

  // 副露：和牌形暗牌 = 14 - 3 × 副露数，听牌形暗牌 = 13 - 3 × 副露数
  eq('向听 · 副露 1 组已成和牌形', shanten(parseHand('123p456s789s55z'), 1), -1);
  eq('向听 · 副露 1 组两面听牌（10 张）', shanten(parseHand('456p789p55z12s'), 1), 0);
  eq('向听 · 副露 3 组听牌（4 张）', shanten(parseHand('55z12s'), 3), 0);
  eq('向听 · 副露 1 组一向听（10 张）', shanten(parseHand('456p789p55z9s1p'), 1), 1);

  // 七对子 / 国士不承认副露（返回 Infinity）
  eq('向听 · 七对子不承认副露', shantenChiitoi(parseHand('1122m3344p5566s7z'), 1), Infinity);
  eq('向听 · 国士不承认副露', shantenKokushi(parseHand('19m19p19s1234567z'), 1), Infinity);
  // 取三者最小值：同一手牌七对子 0 向听、标准形 3 向听
  eq('向听 · 取最小（七对子）', shanten(parseHand('1122m3344p5566s7z'), 0), 0);
  eq('向听 · 标准形同手牌为 3 向听', shantenStandard(parseHand('1122m3344p5566s7z'), 0), 3);
}

// ===========================================================================
// 2. 听牌（waitingTiles / ukeire）
// ===========================================================================
{
  const CASES = [
    ['123m456m789p123s1z', 0, [], [27], '单骑（1z 东）'],
    ['123m456p789s234s7z', 0, [], [33], '单骑（7z 中）'],
    ['123m456m789p11s34s', 0, [], [19, 22], '两面（2s / 5s）'],
    ['123m456m789p11s46s', 0, [], [22], '嵌张（5s）'],
    ['123m456m789p11z12s', 0, [], [20], '边张（3s）'],
    ['123m456m789p11s22z', 0, [], [18, 28], '双碰（1s / 2z 南）'],
    [
      '19m19p19s1234567z',
      0,
      [],
      [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33],
      '国士十三面（13 面）',
    ],
    ['19m19p19s123456z1z', 0, [], [33], '国士单骑（7z 中）'],
    ['234s55z12s', 2, [chi(0), chi(9)], [20], '副露 2 组（3s 边张/两面外）'],
    ['456p789p55z12s', 1, [chi(0)], [20], '副露 1 组（3s）'],
  ];
  for (const [hand, mc, melds, expected, why] of CASES) {
    eqList(`听牌 · ${why} [${hand}]`, waitingTiles(parseHand(hand), mc, melds), expected);
  }
  // 张数不符时返回空数组（waits.js 契约）
  eqList('听牌 · 张数不符返回空', waitingTiles(parseHand('123m456m789p12s'), 0, []), []);

  // 剩余张数（ukeire 只返回能降低向听数的牌 → 听牌手即全部和牌张）
  const rem = (hand, mc = 0, melds = []) =>
    new Map(ukeire(parseHand(hand), mc, melds).map((e) => [e.tile, e.count]));

  const r1 = rem('123m456m789p123s1z');
  eq('剩余张数 · 单骑 1z = 3 张', r1.get(27), 3);

  const r2 = rem('123m456m789p11s34s');
  eq('剩余张数 · 两面 2s = 4 张', r2.get(19), 4);
  eq('剩余张数 · 两面 5s = 4 张', r2.get(22), 4);
  eq('剩余张数 · 听牌手只有 2 种和牌张', r2.size, 2);

  const r3 = rem('123m456m789p11s22z');
  eq('剩余张数 · 双碰 1s = 2 张', r3.get(18), 2);
  eq('剩余张数 · 双碰 2z = 2 张', r3.get(28), 2);

  const r4 = rem('19m19p19s1234567z');
  eq('剩余张数 · 国士十三面共 13 种', r4.size, 13);
  ok(
    '剩余张数 · 国士十三面每种 3 张',
    [...r4.values()].every((n) => n === 3),
    [...r4.values()].join(','),
  );
}

// ===========================================================================
// 3. 役种
// ===========================================================================
function yakuNames(res) {
  return res.list.map((e) => e.name);
}
function checkYaku(label, res, expect = {}) {
  const got = yakuNames(res);
  for (const n of expect.names || []) {
    ok(
      `${label} · 命中「${n}」`,
      got.includes(n),
      `实际役种 ${got.length ? got.join('、') : '无'}`,
    );
  }
  for (const n of expect.notNames || []) {
    ok(`${label} · 不应出现「${n}」`, !got.includes(n), `实际役种 ${got.join('、') || '无'}`);
  }
  if (expect.han !== undefined) eq(`${label} · 番数`, res.han, expect.han);
  if (expect.yakuman !== undefined) eq(`${label} · 役满倍数`, res.yakumanCount, expect.yakuman);
  if (expect.hasYaku !== undefined) eq(`${label} · 起和有役`, res.hasYaku, expect.hasYaku);
  if (expect.listLength !== undefined) eq(`${label} · 役种条数`, res.list.length, expect.listLength);
}

// ---- 立直 / 一发 / 门清自摸 ----
{
  const base = '123m456p789s234s55z';
  let r = detectYaku(C('123m456p789s234s55z', '4s', { isRiichi: true }));
  eqList('立直 · 役种', yakuNames(r).sort(), ['立直']);
  checkYaku('立直', r, { han: 1, hasYaku: true });

  r = detectYaku(C(base, '4s', { isRiichi: true, isIppatsu: true }));
  checkYaku('立直+一发', r, { names: ['立直', '一发'], han: 2 });

  r = detectYaku(C(base, '4s', { isTsumo: true }));
  checkYaku('门清自摸', r, { names: ['门前清自摸和'], han: 1 });

  // 副露后不再有门清自摸 / 立直
  r = detectYaku(C('456m789p11s234s', '4s', { melds: [chi(0)], isTsumo: true }));
  checkYaku('副露自摸不算门清自摸', r, { notNames: ['门前清自摸和'], hasYaku: false });
}

// ---- 平和 / 断幺九 / 一杯口 / 二杯口 ----
{
  let r = detectYaku(C('123m456p789s234s99s', '4s'));
  checkYaku('平和（门清荣和两面）', r, { names: ['平和'], han: 1, hasYaku: true });

  // 嵌张和牌不成立平和
  r = detectYaku(C('123m456p789s234s9s9s', '3s'));
  ok('平和 · 嵌张不成立', !yakuNames(r).includes('平和'), yakuNames(r).join('、'));

  // 役牌雀头破坏平和（55z = 白）
  r = detectYaku(C('123m456p789s234s55z', '4s'));
  ok('平和 · 役牌雀头不成立', !yakuNames(r).includes('平和'), yakuNames(r).join('、'));

  r = detectYaku(C('234m567m345p678s55p', '6m'));
  checkYaku('断幺九', r, { names: ['断幺九'], han: 1 });

  // 一杯口：112233m = 123m × 2
  r = detectYaku(C('112233m456p789s99s', '5p'));
  checkYaku('一杯口', r, { names: ['一杯口'], han: 1, notNames: ['二杯口'] });

  // 二杯口：123m × 2 + 456p × 2（同时是七对子，高点法取 3 番二杯口）
  r = detectYaku(C('112233m445566p99s', '5p'));
  checkYaku('二杯口', r, { names: ['二杯口'], notNames: ['一杯口', '七对子'], han: 3 });
}

// ---- 三色同顺 / 一气通贯 / 三色同刻 ----
{
  let r = detectYaku(C('123m123p123s456m99p', '2m'));
  checkYaku('三色同顺', r, { names: ['三色同顺'], han: 2 });

  r = detectYaku(C('123m456m789m456p99s', '5m'));
  checkYaku('一气通贯', r, { names: ['一气通贯'], han: 2 });

  // 副露后降番：三色同顺 1 番
  r = detectYaku(C('123p123s456m99p', '2p', { melds: [chi(0)] }));
  checkYaku('三色同顺（副露 1 番）', r, { names: ['三色同顺'], han: 1 });
}

// ---- 混全带幺九 / 纯全带幺九 ----
{
  let r = detectYaku(C('123m789p123s999s11z', '2m'));
  checkYaku('混全带幺九', r, { names: ['混全带幺九'], han: 2 });

  r = detectYaku(C('123m789m123p789s11s', '2p'));
  checkYaku('纯全带幺九', r, { names: ['纯全带幺九'], notNames: ['混全带幺九'], han: 3 });
}

// ---- 对对和 / 三暗刻 / 四暗刻 ----
{
  // 荣和补成的刻子按明刻计 → 3 暗刻
  let r = detectYaku(C('111m222p333s444s55z', '1m'));
  checkYaku('对对和+三暗刻（荣和）', r, {
    names: ['对对和', '三暗刻'],
    han: 4,
    yakuman: 0,
  });

  r = detectYaku(C('111m222p333s456s55z', '4s'));
  checkYaku('三暗刻', r, { names: ['三暗刻'], han: 2 });

  // 四暗刻：自摸完成刻子 → 单倍役满
  r = detectYaku(C('111m222p333s444s55z', '1m', { isTsumo: true }));
  checkYaku('四暗刻（自摸）', r, { names: ['四暗刻'], yakuman: 1, han: 0, hasYaku: true });

  // 四暗刻单骑：雀魂预设 doubleYakuman=true → 2 倍役满；天凤 → 1 倍
  const tanki = C('111m222p333s444s55z', '5z', { isTsumo: true });
  r = detectYaku(tanki, R_SAKURA);
  checkYaku('四暗刻单骑（雀魂 2 倍）', r, { names: ['四暗刻单骑'], yakuman: 2 });
  r = detectYaku(tanki, R_TENHOU);
  checkYaku('四暗刻单骑（天凤 1 倍）', r, { names: ['四暗刻单骑'], yakuman: 1 });
}

// ---- 混一色 / 清一色 ----
{
  let r = detectYaku(C('123m234m345m678m11z', '4m'));
  checkYaku('混一色', r, { names: ['混一色'], han: 3, notNames: ['清一色'] });

  r = detectYaku(C('123m345m567m789m99m', '4m'));
  checkYaku('清一色', r, { names: ['清一色'], han: 6 });

  // 副露清一色 5 番
  r = detectYaku(C('234m456m567m99m', '6m', { melds: [pon(0)] }));
  checkYaku('清一色（副露 5 番）', r, { names: ['清一色'], han: 5 });
}

// ---- 七对子 / 国士无双 ----
{
  let r = detectYaku(C('1122m3344p5566s77z', '7z'));
  checkYaku('七对子', r, { names: ['七对子'], han: 2, hasYaku: true });
  eq('七对子 · 和牌形判定', r.form, 'chiitoi');
  eq('七对子 · 符数固定 25', r.fu, 25);

  // 国士单骑：手里 12 种 + 雀头，和的是缺的那一种
  r = detectYaku(C('119m19p19s1234567z', '7z'));
  checkYaku('国士无双（单骑）', r, { names: ['国士无双'], yakuman: 1 });

  // 国士十三面：和的是雀头那张 → 雀魂 2 倍 / 天凤 1 倍
  const k13 = C('119m19p19s1234567z', '1m');
  r = detectYaku(k13, R_SAKURA);
  checkYaku('国士十三面（雀魂 2 倍）', r, { names: ['国士无双十三面'], yakuman: 2 });
  r = detectYaku(k13, R_TENHOU);
  checkYaku('国士十三面（天凤 1 倍）', r, { names: ['国士无双十三面'], yakuman: 1 });
}

// ---- 大三元 / 字一色 / 绿一色 / 九莲宝灯 / 小三元 ----
{
  let r = detectYaku(C('234m99m555z666z777z', '3m'));
  checkYaku('大三元', r, { names: ['大三元'], yakuman: 1, han: 0 });

  // 字一色（两风两元，避开大四喜 / 大三元）
  r = detectYaku(C('111z222z555z666z77z', '5z'));
  checkYaku('字一色', r, { names: ['字一色'], yakuman: 1 });

  // 绿一色：234s / 666s / 888s / 22s 全是绿牌
  r = detectYaku(C('234s234s666s888s22s', '2s'));
  checkYaku('绿一色', r, { names: ['绿一色'], yakuman: 1 });

  // 九莲宝灯（非纯正）：和牌张不是「九面听」那张
  r = detectYaku(C('11122345678999m', '3m'));
  checkYaku('九莲宝灯', r, { names: ['九莲宝灯'], notNames: ['纯正九莲宝灯'], yakuman: 1 });

  // 纯正九莲宝灯：和牌前是 1112345678999m 的九面听
  const pure = C('11123456789995m', '5m');
  r = detectYaku(pure, R_SAKURA);
  checkYaku('纯正九莲宝灯（雀魂 2 倍）', r, { names: ['纯正九莲宝灯'], yakuman: 2 });
  r = detectYaku(pure, R_TENHOU);
  checkYaku('纯正九莲宝灯（天凤 1 倍）', r, { names: ['纯正九莲宝灯'], yakuman: 1 });

  // 小三元 = 小三元 2 + 两组三元牌 1+1 = 4 番（避开三暗刻：另一组面子用顺子）
  r = detectYaku(C('555z666z77z234m789p', '3m'));
  checkYaku('小三元', r, { names: ['小三元', '役牌:白', '役牌:發'], han: 4 });
}

// ---- 役牌（三元牌 / 场风 / 自风 / 连风）----
{
  let r = detectYaku(C('123m456m789p11s555z', '1s'));
  checkYaku('役牌 · 白', r, { names: ['役牌:白'], han: 1 });

  r = detectYaku(C('123m456m789p11s666z', '1s'));
  checkYaku('役牌 · 發', r, { names: ['役牌:發'], han: 1 });

  r = detectYaku(C('123m456m789p11s777z', '1s'));
  checkYaku('役牌 · 中', r, { names: ['役牌:中'], han: 1 });

  // 东场：东是场风；自家南家 → 东不是自风
  r = detectYaku(C('123m456m789p11s111z', '1s', { roundWind: 27, seatWind: 28 }));
  checkYaku('役牌 · 场风（东场）', r, { names: ['役牌:场风'], notNames: ['役牌:自风'], han: 1 });

  // 南家：南是自风，不是场风（仍是东场）
  r = detectYaku(C('123m456m789p11s222z', '1s', { roundWind: 27, seatWind: 28 }));
  checkYaku('役牌 · 自风（南家）', r, { names: ['役牌:自风'], notNames: ['役牌:场风'], han: 1 });

  // 连风刻子：东场东家 → 场风 + 自风 各 1 番 = 2 番
  r = detectYaku(C('123m456m789p11s111z', '1s', { roundWind: 27, seatWind: 27 }));
  checkYaku('役牌 · 连风刻子 2 番', r, { names: ['役牌:场风', '役牌:自风'], han: 2 });
}

// ---- 海底 / 河底 / 岭上 / 抢杠（用无役副露手隔离）----
{
  const openHand = '456m789p11s234s';
  const openMelds = [chi(0)];

  let r = detectYaku(C(openHand, '4s', { melds: openMelds, isTsumo: true, isHaitei: true }));
  checkYaku('海底摸月', r, { names: ['海底摸月'], han: 1, hasYaku: true });

  r = detectYaku(C(openHand, '4s', { melds: openMelds, isHoutei: true }));
  checkYaku('河底捞鱼', r, { names: ['河底捞鱼'], han: 1 });

  r = detectYaku(C(openHand, '4s', { melds: openMelds, isTsumo: true, isRinshan: true }));
  checkYaku('岭上开花', r, { names: ['岭上开花'], han: 1 });

  r = detectYaku(C(openHand, '4s', { melds: openMelds, isChankan: true }));
  checkYaku('抢杠', r, { names: ['抢槓'], han: 1 });

  // 同手牌无偶然役 → 无役
  r = detectYaku(C(openHand, '4s', { melds: openMelds }));
  checkYaku('无役副露手（起和不可）', r, { hasYaku: false, listLength: 0, han: 0 });
  eq('无役副露手 · 荣和判定', canRon(C(openHand, '4s', { melds: openMelds, pond: [] })), false);
}

// ---- 天和 / 地和 ----
{
  let r = detectYaku(C('123m456p789s234s11z', '4s', { isTsumo: true, isTenhou: true }));
  checkYaku('天和', r, { names: ['天和'], yakuman: 1, han: 0 });

  r = detectYaku(C('123m456p789s234s11z', '4s', { isTsumo: true, isChiihou: true }));
  checkYaku('地和', r, { names: ['地和'], yakuman: 1 });

  // 副露后不成立天和（门清限定）
  r = detectYaku(C('456m789p11s234s', '4s', { melds: [chi(0)], isTsumo: true, isTenhou: true }));
  checkYaku('副露手不成天和', r, { notNames: ['天和'], hasYaku: false });
}

// ---- 流局满贯 ----
{
  const c = C('123m456p789s123s11z', '2s', { isNagashiMangan: true });
  let r = detectYaku(c, R_SAKURA);
  checkYaku('流局满贯', r, { names: ['流局满贯'], han: 5, hasYaku: true });
  eq('流局满贯 · form', r.form, 'nagashi');
  eq('流局满贯 · isNagashi', r.isNagashi, true);

  // 规则关闭后按普通和牌判定（本手闭门无役）
  r = detectYaku(c, makeRules({ nagashiMangan: false }));
  eq('流局满贯 · 规则关闭后不成立', r.isNagashi, false);
  eq('流局满贯 · 规则关闭后本手无役', r.hasYaku, false);
}

// ---- 宝牌 / 里宝牌 / 赤宝牌 / 役满不与宝牌复合 ----
{
  // 手牌 123m456p789s234s55s：dora 指示牌 4s → 宝牌 5s（手中有 2 张）；
  // 里宝牌指示牌 1m → 里宝牌 2m（手中 1 张）；赤牌 1 张。总和 4 番。
  const doraCtx = C('123m456p789s234s55s', '4s', {
    isRiichi: true,
    doraIndicators: [strToTile('4s')],
    uraIndicators: [strToTile('1m')],
    redCount: 1,
  });
  let r = detectYaku(doraCtx, R_SAKURA);
  checkYaku('立直+宝牌', r, { names: ['立直', '平和'], han: 2, hasYaku: true });
  eq('宝牌 · 宝牌+里宝牌+赤 = 4 番', r.doraHan, 4);
  eq('宝牌 · 合计番数 2+4', r.totalHan, 6);

  // 未立直时里宝牌不计
  r = detectYaku({ ...doraCtx, isRiichi: false }, R_SAKURA);
  eq('宝牌 · 未立直不计里宝牌 = 3 番', r.doraHan, 3);
  eq('宝牌 · 未立直时合计番数 1+3', r.totalHan, 4);
  checkYaku('宝牌 · 未立直仅平和', r, { names: ['平和'], notNames: ['立直'], han: 1 });

  // 役满不与宝牌复合：本手 3 张宝牌 + 2 张赤 → 应全部作废
  const yakumanCtx = C('234m99m555z666z777z', '3m', {
    doraIndicators: [strToTile('5z')], // 白指示 → 宝牌 发（手中 3 张）
    redCount: 2,
  });
  r = detectYaku(yakumanCtx, R_SAKURA);
  checkYaku('役满不与宝牌复合', r, { names: ['大三元'], yakuman: 1, han: 0 });
  eq('役满 · 宝牌番数归零', r.doraHan, 0);
  eq('役满 · 总番数 = 13 × 役满倍数', r.totalHan, 13);
}

// ---- 食断（kuitan）负例 ----
{
  // 副露全带中张：断幺九只在有食断时成立
  const hand = C('234m678p345s55s', '3m', { melds: [pon(4)] }); // 碰 5m
  let r = detectYaku(hand, R_SAKURA);
  checkYaku('食断 · 有食断时断幺九成立', r, { names: ['断幺九'], han: 1, hasYaku: true });

  const noKuitan = makeRules({ kuitan: false });
  r = detectYaku(hand, noKuitan);
  checkYaku('食断 · 无食断规则下不成立断幺九', r, {
    notNames: ['断幺九'],
    hasYaku: false,
    listLength: 0,
    han: 0,
  });
  eq('食断 · 无食断时不能荣和', canRon(hand, noKuitan), false);

  // 门清时断幺九始终成立（与 kuitan 无关）
  r = detectYaku(C('234m567m345p678s55p', '6m'), noKuitan);
  checkYaku('食断 · 门清断幺九不受 kuitan 影响', r, { names: ['断幺九'], han: 1 });
}

// ---- 食下番数（open hand 降番）与门清限定役 ----
{
  // 食下：三色同顺 1 番（已在上面覆盖），此处补齐其余降番役
  let r = detectYaku(C('123m456m789m55z', '3m', { melds: [chi(9)] }));
  checkYaku('食下 · 一气通贯 1 番', r, { names: ['一气通贯'], han: 1 });

  r = detectYaku(C('123m789m999p11z', '1z', { melds: [chi(18)] }));
  checkYaku('食下 · 混全带幺九 1 番', r, { names: ['混全带幺九'], han: 1 });

  r = detectYaku(C('123m789m999p11p', '1p', { melds: [chi(18)] }));
  checkYaku('食下 · 纯全带幺九 2 番', r, { names: ['纯全带幺九'], han: 2 });

  r = detectYaku(C('456m789m234m11z', '4m', { melds: [chi(0)] }));
  checkYaku('食下 · 混一色 2 番（+一气 1 番）', r, {
    names: ['混一色', '一气通贯'],
    han: 3,
  });

  r = detectYaku(C('456m789m234m11m', '4m', { melds: [chi(0)] }));
  checkYaku('食下 · 清一色 5 番（+一气 1 番）', r, {
    names: ['清一色', '一气通贯'],
    han: 6,
  });

  // 一杯口门清限定：同一手牌副露后既无一杯口也无其它役（起和不可）
  r = detectYaku(C('123m123m789s55z', '3m', { melds: [chi(12)] }));
  checkYaku('门清限定 · 副露不成一杯口', r, {
    notNames: ['一杯口'],
    hasYaku: false,
    listLength: 0,
  });

  r = detectYaku(C('123m123m789s55z456p', '3m'));
  checkYaku('门清限定 · 门清成立一杯口', r, { names: ['一杯口'], han: 1 });

  // 立直门清限定：副露手即便传 isRiichi 也不成立立直（且无役）
  r = detectYaku(
    C('456p789p55z234s', '4s', { melds: [chi(0)], isRiichi: true, isIppatsu: true }),
  );
  checkYaku('门清限定 · 副露不成立直/一发', r, {
    notNames: ['立直', '一发'],
    hasYaku: false,
    listLength: 0,
  });
}

// ---- 无役门清手 ----
{
  const c = C('123m456m789p234s11z', '4s');
  const r = detectYaku(c, R_SAKURA);
  checkYaku('无役门清手', r, { hasYaku: false, listLength: 0, han: 0, totalHan: 0 });
}

// ---- 双立直 / 人和 / 混老头 / 清老头 ----
{
  let r = detectYaku(C('123m456p789s234s55z', '4s', { isDoubleRiichi: true, isIppatsu: true }));
  checkYaku('双立直 + 一发', r, { names: ['两立直', '一发'], han: 3 });

  // 人和 5 番：默认预设关闭（renhou=false），显式开启后成立
  const renhouCtx = C('123m456p789s234s55z', '4s', { isRenhou: true });
  r = detectYaku(renhouCtx);
  checkYaku('人和 · 默认预设关闭', r, { notNames: ['人和'], hasYaku: false });
  r = detectYaku(renhouCtx, makeRules({ renhou: true }));
  checkYaku('人和 · 开启后 5 番', r, { names: ['人和'], han: 5, hasYaku: true });

  // 混老头 2 番：对对和 2 + 三暗刻 2 + 混老头 2 + 白 1 = 7 番
  r = detectYaku(C('111m999m111p11z555z', '1m'));
  checkYaku('混老头', r, { names: ['混老头', '对对和', '三暗刻'], han: 7 });

  // 清老头：单倍役满（与四暗刻单骑复合 = 3 倍；荣和补成明刻则该面不算暗刻）
  r = detectYaku(C('111m999m111p999p11s', '1s'));
  checkYaku('清老头 + 四暗刻单骑 = 3 倍', r, {
    names: ['清老头', '四暗刻单骑'],
    yakuman: 3,
    han: 0,
  });
  r = detectYaku(C('111m999m111p999p11s', '9m'));
  checkYaku('清老头（荣和刻子）= 1 倍', r, { names: ['清老头'], yakuman: 1, han: 0 });
}

// ===========================================================================
// 4. 符数
// ===========================================================================
{
  /** 标准形符数：取 decomposeStandard 的首个拆解（下列手牌拆解唯一） */
  function fuOf(handStr, winStr, over = {}, rules) {
    const ctx = C(handStr, winStr, over);
    const decom = decomposeStandard(ctx.hand, ctx.melds.length)[0];
    if (!decom) throw new Error(`拆解失败：${handStr}`);
    return calcFu(ctx, decom, rules);
  }
  function fuCase(label, handStr, winStr, over, expectedFu, expectedRaw, rules) {
    const r = fuOf(handStr, winStr, over, rules);
    eq(`符 · ${label}`, r.fu, expectedFu);
    if (expectedRaw !== undefined) eq(`符 · ${label}（原始合计）`, r.raw, expectedRaw);
    return r;
  }

  // (1) 平和自摸固定 20 符（舍弃自摸 2 符）
  let r = fuCase('平和自摸 = 20', '123m456p789s234s99s', '4s', { isTsumo: true }, 20, 22);
  eq('符 · 平和自摸 isFixed', r.isFixed, true);

  // (2) 七对子固定 25 符（decom = null）
  const chiitoiCtx = C('1122m3344p5566s77z', '7z');
  r = calcFu(chiitoiCtx, null, R_SAKURA);
  eq('符 · 七对子 = 25', r.fu, 25);
  eq('符 · 七对子 isFixed', r.isFixed, true);

  // (3) 门清荣和：副底 20 + 门清荣和 10 = 30
  r = fuCase('门清平和荣和 = 30', '123m456p789s234s99s', '4s', {}, 30, 30);
  eq('符 · 门清荣和 isFixed=false', r.isFixed, false);

  // (4) 嵌张 +2：20 + 10 + 2 = 32 → 切上 40
  fuCase('门清荣和嵌张 = 40', '123m456p789s234s99s', '3s', {}, 40, 32);

  // (5) 单骑 +2：20 + 10 + 2 = 32 → 40（客风雀头 2z 不破坏平和判定之外的加成）
  fuCase('门清荣和单骑 = 40', '123m456p789s234s22z', '2z', { seatWind: 29 }, 40, 32);

  // (6) 役牌雀头（白）+2：20 + 10 + 2 = 32 → 40
  fuCase('役牌雀头（白）+2 → 40', '123m456p789s234s55z', '4s', {}, 40, 32);

  // (7) 连风雀头 4 符（雀魂 / 天凤口径）：20 + 10 + 4 = 34 → 40
  r = fuCase(
    '连风雀头 4 符（renfonPairFu=4）',
    '123m456p789s234s11z',
    '4s',
    { roundWind: 27, seatWind: 27 },
    40,
    34,
  );
  // 连风雀头破坏平和
  const renfonCtx = C('123m456p789s234s11z', '4s', { roundWind: 27, seatWind: 27 });
  eq(
    '符 · 连风雀头不成立平和',
    isPinfu(renfonCtx, decomposeStandard(renfonCtx.hand, 0)[0]),
    false,
  );
  // 少数线下规则 renfonPairFu=2 → 20 + 10 + 2 = 32 → 40
  fuCase(
    '连风雀头 2 符（renfonPairFu=2）',
    '123m456p789s234s11z',
    '4s',
    { roundWind: 27, seatWind: 27 },
    40,
    32,
    makeRules({ renfonPairFu: 2 }),
  );

  // (8) 副露无符自摸：20 + 2 + 2(白雀头) = 24 → 抬到 30
  fuCase('副露自摸最低 30 符', '123m456p789s234s55z', '4s', { isTsumo: true }, 30, 30);

  // (9) 暗刻（中张）4 符：20 + 10 + 4 = 34 → 40
  fuCase('门清荣和暗刻(中张) = 40', '333m456p789s234s99s', '4s', {}, 40, 34);

  // (10) 副露明刻（白，幺九刻）4 符 + 单骑 2：20 + 4 + 2 = 26 → 30
  fuCase(
    '副露明刻幺九 + 单骑 = 30',
    '123m456p789s11s',
    '1s',
    { melds: [pon(31)] },
    30,
    30,
  );

  // (11) 暗槓（中张）16 符：20 + 10(门清荣和，暗杠不破门清) + 16 + 2(单骑) = 48 → 50
  fuCase(
    '暗槓中张 16 符 = 50',
    '123p456p789p11s',
    '1s',
    { melds: [ankan(4)] },
    50,
    48,
  );

  // (12) 明槓（幺九 1m）16 符：20 + 16 + 2 = 38 → 40
  fuCase(
    '明槓幺九 16 符 = 40',
    '123p456p789p11s',
    '1s',
    { melds: [minkan(0)] },
    40,
    38,
  );

  // (13) 暗槓（幺九）32 符：20 + 10 + 32 + 2 = 64 → 70
  fuCase(
    '暗槓幺九 32 符 = 70',
    '123p456p789p11s',
    '1s',
    { melds: [ankan(0)] },
    70,
    64,
  );

  // (14) 加槓按明槓计 16 符：20 + 16 + 2 = 38 → 40
  fuCase(
    '加槓按明槓 16 符 = 40',
    '123p456p789p11s',
    '1s',
    { melds: [kakan(0)] },
    40,
    38,
  );

  // (15) 明槓（中张 5m）8 符：20 + 8 + 2(单骑) = 30
  fuCase(
    '明槓中张 8 符 = 30',
    '123p456p789p11s',
    '1s',
    { melds: [minkan(4)] },
    30,
    30,
  );

  // (16) 自摸 +2（非平和形：暗刻中张 4 符）：20 + 2 + 4 = 26 → 抬到 30
  fuCase('门清自摸 +2 = 30', '333m456p789s234s99s', '3m', { isTsumo: true }, 30, 30);

  // (17) 副露平和形荣和：20 符 → 抬到 30
  fuCase(
    '副露平和形荣和 = 30（最低符）',
    '456p789s234s99s',
    '4s',
    { melds: [chi(0)] },
    30,
    30,
  );

  // (18) 副露平和形自摸：22 → 30
  fuCase(
    '副露平和形自摸 = 30（最低符）',
    '456p789s234s99s',
    '4s',
    { melds: [chi(0)], isTsumo: true },
    30,
    30,
  );

  // (19) 门清荣和 + 边张 + 单役牌雀头：20 + 10 + 2(边张) + 2(白雀头) = 34 → 40
  fuCase('边张 + 役牌雀头 = 40', '123m456p789s123s55z', '3s', {}, 40, 34);

  // (20) 役满不参与符计算
  const ykCtx = C('234m99m555z666z777z', '3m');
  const ykFu = calcFu(ykCtx, decomposeStandard(ykCtx.hand, 0)[0], R_SAKURA);
  // 未传 yakumanCount 时按普通形算：20 + 10(门清荣和) + 3×8(三元暗刻 555z/666z/777z) + 0(雀头 99m) = 54 → 60
  eq('符 · 未标役满时按普通形算', ykFu.fu, 60);
  const ykFu2 = calcFu({ ...ykCtx, yakumanCount: 1 }, decomposeStandard(ykCtx.hand, 0)[0], R_SAKURA);
  eq('符 · 役满固定 0 符', ykFu2.fu, 0);
  eq('符 · 役满 isFixed', ykFu2.isFixed, true);
}

// ===========================================================================
// 5. 和牌判定与振听
// ===========================================================================
{
  // ---- isAgari ----
  eq('和牌判定 · 标准形', isAgari(parseHand('123m456m789p123s11z')), true);
  eq('和牌判定 · 七对子', isAgari(parseHand('1122m3344p5566s77z')), true);
  eq('和牌判定 · 国士', isAgari(parseHand('119m19p19s1234567z')), true);
  eq('和牌判定 · 副露 1 组的 11 张', isAgari(parseHand('123p456s789s55z'), 1), true);
  eq('和牌判定 · 13 张不是和牌形', isAgari(parseHand('123m456m789p123s1z')), false);
  eq('和牌判定 · 14 张但形状不成立', isAgari(parseHand('123m456m789p123s12z')), false);
  eq('和牌判定 · 一张在手四张在外的假形', isAgari(parseHand('1111m2222p3333s55z')), false);

  const forms = agariForms(parseHand('1122m3344p5566s77z'));
  eq('和牌形分类 · 七对子', forms.chiitoi, true);
  // standard 是「标准形拆解方案数组」，七对子手没有标准拆解 → 空数组
  eq('和牌形分类 · 七对子无标准拆解', forms.standard.length, 0);
  ok('和牌形分类 · 标准形有拆解', agariForms(parseHand('123m456m789p123s11z')).standard.length > 0);
  ok('和牌形分类 · 非国士', forms.kokushi === false, String(forms.kokushi));
  eq('和牌形分类 · 国士', agariForms(parseHand('119m19p19s1234567z')).kokushi, true);
  eq('国士十三面听判定', isKokushi13Tenpai(parseHand('19m19p19s1234567z')), true);
  eq('国士十三面听判定 · 单骑形不是', isKokushi13Tenpai(parseHand('119m19p19s123456z')), false);
  eq('isChiitoi', isChiitoi(parseHand('1122m3344p5566s77z')), true);
  eq('isKokushi', isKokushi(parseHand('119m19p19s1234567z')), true);

  // ---- 舍牌振听 / 同巡振听 / 立直振听 ----
  // 注意：123m456p789s234s9s 除 9s 单骑外，6s 可用 6s7s8s + 99s 成和 → 双面等待 {6s, 9s}
  const hand13 = parseHand('123m456p789s234s9s');
  eq('听牌 · 单骑 9s（含 6s 派生等待）', waitingTiles(hand13, 0, []).join(','), '23,26');
  eq('舍牌振听 · 河里有 9s', isDiscardFuriten(hand13, 0, [], [26]), true);
  eq('舍牌振听 · 河里无和牌张', isDiscardFuriten(hand13, 0, [], [25]), false);
  eq('同巡振听 · 刚摸切 9s（放弃和牌）', isTemporaryFuriten(hand13, 0, [], [], 26), true);
  eq('同巡振听 · 刚打出 8s', isTemporaryFuriten(hand13, 0, [], [], 25), false);
  eq('立直振听 · 立直+见逃', isRiichiFuriten({ isRiichi: true, riichiFuriten: true }), true);
  eq('立直振听 · 立直但未见逃', isRiichiFuriten({ isRiichi: true }), false);
  eq('立直振听 · 未见逃但标记无效', isRiichiFuriten({ riichiFuriten: true }), false);

  // ---- canRon：和牌形 + 有役 + 非振听 ----
  const ronBase = {
    hand: parseHand('123m456p789s234s99s'),
    winTile: 26, // 9s
    melds: [],
    isTsumo: false,
    roundWind: 27,
    seatWind: 28,
    isRiichi: true, // 立直提供起和役，隔离“无役”干扰
  };
  let res = canRonReasons({ ...ronBase, pond: [] }, R_SAKURA);
  eq('荣和 · 立直门清无振听可荣和', res.ok, true);

  res = canRonReasons({ ...ronBase, pond: [26] }, R_SAKURA);
  eq('荣和 · 舍牌振听（河中 9s）', res.isFuriten, true);
  eq('荣和 · 舍牌振听不能荣和', res.ok, false);
  ok(
    '荣和 · 振听理由可见',
    res.reasons.some((s) => s.includes('振听')),
    res.reasons.join(' / '),
  );

  res = canRonReasons({ ...ronBase, pond: [], riichiFuriten: true }, R_SAKURA);
  eq('荣和 · 立直后振听', res.ok, false);
  eq('荣和 · 立直后振听标记', res.isFuriten, true);

  res = canRonReasons({ ...ronBase, pond: [], passedWin: true }, R_SAKURA);
  eq('荣和 · 见逃后同巡振听', res.ok, false);

  // 自摸不受振听限制
  eq(
    '荣和 · 自摸不受振听限制',
    canRon({ ...ronBase, isTsumo: true, pond: [26] }, R_SAKURA),
    true,
  );

  // 无役不能荣和（且与牌形无关）
  eq(
    '荣和 · 无役不能和',
    canRon(
      {
        hand: parseHand('123m456m789p234s11z'),
        winTile: strToTile('4s'),
        melds: [],
        isTsumo: false,
        roundWind: 27,
        seatWind: 28,
      },
      R_SAKURA,
    ),
    false,
  );

  // ---- 国士十三面振听口径（kokushi13Furiten）----
  const k13hand = parseHand('19m19p19s1234567z');
  eq('国士十三面 · 河里有幺九牌 → 全振听（天凤口径）', isFuriten({ hand13: k13hand, pond: [0] }, R_SAKURA), true);
  eq(
    '国士十三面 · 规则关闭时只有现物振听（9p 可和）',
    isFuriten({ hand13: k13hand, pond: [0], winTile: 17 }, makeRules({ kokushi13Furiten: false })),
    false,
  );
  eq(
    '国士十三面 · 规则关闭时现物仍振听',
    isFuriten({ hand13: k13hand, pond: [0], winTile: 0 }, makeRules({ kokushi13Furiten: false })),
    true,
  );
}

// ===========================================================================
// 6. 待牌辅助（shape / discardUkeire）
// ===========================================================================
{
  const agari14 = parseHand('123m456p789s234s99s');
  eq('两面判定 · 4s 为两面', isRyanmenWait(agari14, strToTile('4s')), true);
  eq('两面判定 · 3s 为嵌张', isRyanmenWait(agari14, strToTile('3s')), false);
  eq(
    '两面判定 · 单骑不算两面',
    isRyanmenWait(parseHand('123m456p789s234s11z'), 27),
    false,
  );
  eq(
    '两面判定 · 边张不算两面（789 等 7）',
    isRyanmenWait(parseHand('123m456p789m789s99s'), strToTile('7s')),
    false,
  );

  // ryanmenWaits：3/4s + 5s 雀头 → 2s / 5s 都是两面
  const rw = ryanmenWaits(parseHand('123m456p789s34s55s'));
  eq('两面听牌 · 和牌张数 2', rw.total, 2);
  eq('两面听牌 · 两面张数 2', rw.ryanmen, 2);
  eqList('两面听牌 · 和牌张', rw.tiles.map((t) => t.tile), [19, 22]);

  // 单骑听牌：两面张数 0
  const rw2 = ryanmenWaits(parseHand('123m456p789s123s1z'));
  eq('单骑听牌 · 和牌张数 1', rw2.total, 1);
  eq('单骑听牌 · 两面张数 0', rw2.ryanmen, 0);

  // ---- discardUkeire ----
  const h14 = parseHand('123m456p789s234s99s');
  const du = discardUkeire(h14, 0, []);
  ok('打牌进张 · 非空', du.length > 0, `条数 ${du.length}`);

  // 每一项：进张合计 == sum(明细)，且切牌后是合法 13 张听牌形
  let invariantOk = true;
  let invariantMsg = '';
  for (const entry of du) {
    const sum = entry.ukeire.reduce((a, e) => a + e.count, 0);
    if (sum !== entry.total) {
      invariantOk = false;
      invariantMsg = `切 ${tileToStr(entry.discard)}：total=${entry.total} ≠ sum=${sum}`;
      break;
    }
    if (entry.shanten !== 0) {
      invariantOk = false;
      invariantMsg = `切 ${tileToStr(entry.discard)}：shanten=${entry.shanten}`;
      break;
    }
    const h13 = h14.slice();
    h13[entry.discard] -= 1;
    if (totalTiles(h13) !== 13) {
      invariantOk = false;
      invariantMsg = `切 ${tileToStr(entry.discard)} 后 ${totalTiles(h13)} 张`;
      break;
    }
    for (const w of entry.ukeire) {
      const h14b = h13.slice();
      h14b[w.tile] += 1;
      if (!isAgari(h14b)) {
        invariantOk = false;
        invariantMsg = `切 ${tileToStr(entry.discard)} 后进 ${tileToStr(w.tile)} 不成和`;
        break;
      }
    }
    if (!invariantOk) break;
  }
  ok('打牌进张 · sum(明细)==total 且切后 13 张、进张即和牌', invariantOk, invariantMsg);

  // 切 2s：3/4s 两面 + 9s 雀头 → 等 2s(3 张) / 5s(4 张)
  const cut2s = du.find((e) => e.discard === strToTile('2s'));
  ok('打牌进张 · 切 2s 存在', Boolean(cut2s));
  if (cut2s) {
    eq('打牌进张 · 切 2s 进张合计 7', cut2s.total, 7);
    const map = new Map(cut2s.ukeire.map((e) => [e.tile, e.count]));
    eq('打牌进张 · 切 2s 后等 5s 4 张', map.get(22), 4);
    eq('打牌进张 · 切 2s 后等 2s 3 张（手里还有 1 张）', map.get(19), 3);
  }

  // 切 9s（雀头拆一张）：78s 等 6s / 9s；9s 剩余 = 4 - 3（切牌前手牌 3 张）= 1
  const cut9s = du.find((e) => e.discard === strToTile('9s'));
  ok('打牌进张 · 切 9s 存在', Boolean(cut9s));
  if (cut9s) {
    const map = new Map(cut9s.ukeire.map((e) => [e.tile, e.count]));
    eq('打牌进张 · 切 9s 后等 6s 4 张', map.get(23), 4);
    eq('打牌进张 · 切 9s 后等 9s 仅 1 张', map.get(26), 1);
    eq('打牌进张 · 切 9s 进张合计 5', cut9s.total, 5);
  }

  // 张数不符时返回空
  eqList('打牌进张 · 张数不符返回空', discardUkeire(parseHand('123m456m789p123s1z'), 0, []), []);
}

// ===========================================================================
// 汇总
// ===========================================================================
console.log(`engine.test.mjs: ${pass} 通过, ${fails.length} 失败`);
if (fails.length) {
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
