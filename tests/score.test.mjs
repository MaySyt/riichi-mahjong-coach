// 引擎得分表校验：用标准日麻点数表核对 calcScore，覆盖庄闲/自摸栄和/满贯以上
import { calcScore, resolveLimit } from '../app/engine/score.js';
import { makeRules } from '../app/engine/rules.js';

const RULES = makeRules({ kiriageMangan: false });

let pass = 0;
const fails = [];

function eq(label, actual, expected) {
  if (actual !== expected) fails.push(`${label}: 期望 ${expected}，实际 ${actual}`);
  else pass += 1;
}

/** 解析 300/500 或 2000-ALL 这样的字符串成数组 */
function pay(payments, isTsumo, isDealer) {
  if (!isTsumo) return [payments.ron];
  if (isDealer) return [payments.all, payments.all, payments.all];
  return [payments.dealer, payments.child, payments.child];
}

/** [han, fu, isDealer, isTsumo, 期望付款数组] */
const CASES = [
  [1, 30, false, false, [1000]],
  [1, 30, true, false, [1500]],
  [1, 30, false, true, [500, 300, 300]],
  [1, 30, true, true, [500, 500, 500]],
  [2, 30, false, false, [2000]],
  [2, 30, true, false, [2900]],
  [2, 30, false, true, [1000, 500, 500]],
  [2, 30, true, true, [1000, 1000, 1000]],
  [3, 30, false, false, [3900]],
  [3, 30, true, false, [5800]],
  [3, 30, false, true, [2000, 1000, 1000]],
  [3, 30, true, true, [2000, 2000, 2000]],
  [1, 40, false, false, [1300]],
  [1, 40, true, false, [2000]],
  [1, 40, false, true, [700, 400, 400]],
  [2, 40, false, false, [2600]],
  [2, 40, true, false, [3900]],
  [2, 40, false, true, [1300, 700, 700]],
  [3, 40, false, false, [5200]],
  [3, 40, true, false, [7700]],
  [3, 40, false, true, [2600, 1300, 1300]],
  [4, 25, false, false, [6400]],
  [4, 25, true, false, [9600]],
  [2, 25, false, false, [1600]],
  [2, 25, false, true, [800, 400, 400]],
  [4, 30, false, false, [7700]],
  [4, 30, true, false, [11600]],
  [5, 30, false, false, [8000]],
  [5, 30, true, false, [12000]],
  [6, 30, false, false, [12000]],
  [7, 40, true, false, [18000]],
  [8, 40, false, false, [16000]],
  [10, 40, true, false, [24000]],
  [11, 30, false, false, [24000]],
  [12, 40, true, false, [36000]],
  [13, 30, false, false, [32000]],
];

for (const [han, fu, isDealer, isTsumo, expected] of CASES) {
  const r = calcScore({ han, fu, isDealer, isTsumo }, RULES);
  const got = pay(r.payments, isTsumo, isDealer);
  eq(`${han}番${fu}符 ${isDealer ? '庄' : '闲'}${isTsumo ? '自摸' : '栄和'}`, got.join('/'), expected.join('/'));
  eq(`  ↳ 合计`, r.total, expected.reduce((a, b) => a + b, 0));
}

// 本场 / 供托
{
  const r = calcScore({ han: 1, fu: 30, isDealer: false, isTsumo: false, honba: 2, riichiSticks: 1 }, RULES);
  eq('1番30符 2本场 1供托', r.total, 1000 + 600 + 1000);
  const t = calcScore({ han: 1, fu: 30, isDealer: false, isTsumo: true, honba: 1 }, RULES);
  eq('自摸 1本场 每家+100', [t.payments.dealer, t.payments.child].join('/'), '600/400');
}

// 役满
{
  const r = calcScore({ han: 13, fu: 30, isDealer: false, isTsumo: false, yakumanCount: 2 }, RULES);
  eq('两倍役满 闲家栄和', r.total, 64000);
  const lim = resolveLimit(13, 30, RULES, 1);
  eq('役满 limit 名', lim.limitName, '役满');
}

// 切上满贯开关
{
  const kiriage = makeRules({ kiriageMangan: true });
  eq('切上满贯 4番30符', calcScore({ han: 4, fu: 30, isDealer: false, isTsumo: false }, kiriage).total, 8000);
  eq('未切上 4番30符', calcScore({ han: 4, fu: 30, isDealer: false, isTsumo: false }, RULES).total, 7700);
}

console.log(`score.test.mjs: ${pass} 通过, ${fails.length} 失败`);
if (fails.length) {
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
