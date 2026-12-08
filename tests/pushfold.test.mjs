// 押引判断（app/rules/pushfold.js）的规格测试
import { pushFold, safetyRank } from '../app/rules/pushfold.js';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass++;
  else fails.push(name);
}
function eq(actual, expected, name) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass++;
  else fails.push(`${name}（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`);
}

/* ---------- 基本分档 ---------- */
{
  const far = pushFold({ shanten: 3, threats: 1, turn: 12 });
  ok(far.action === 'fold', '离听牌很远 + 有人立直 → 弃和');
  ok(far.score < 30, '弃和分数低于守备线');

  const tenpaiOpen = pushFold({ shanten: 0, threats: 0, turn: 5 });
  ok(tenpaiOpen.action === 'push', '听牌且无威胁 → 推进');

  const mid = pushFold({ shanten: 1, threats: 1, turn: 5 });
  ok(mid.action === 'guard', '一向听 + 一家立直 → 守备');
  const far2 = pushFold({ shanten: 2, threats: 1, turn: 8 });
  ok(far2.action === 'fold', '两向听 + 一家立直 → 弃和');
}

/* ---------- 单调性 ---------- */
{
  const noThreat = pushFold({ shanten: 1, threats: 0 }).score;
  const oneThreat = pushFold({ shanten: 1, threats: 1 }).score;
  const twoThreat = pushFold({ shanten: 1, threats: 2 }).score;
  ok(noThreat > oneThreat && oneThreat > twoThreat, '威胁越多，进攻意愿越低');

  const s0 = pushFold({ shanten: 0, threats: 1 }).score;
  const s1 = pushFold({ shanten: 1, threats: 1 }).score;
  const s2 = pushFold({ shanten: 2, threats: 1 }).score;
  ok(s0 > s1 && s1 > s2, '越接近听牌，进攻意愿越高');

  const early = pushFold({ shanten: 2, threats: 1, turn: 4 }).score;
  const late = pushFold({ shanten: 2, threats: 1, turn: 15 }).score;
  ok(early > late, '同样牌型，越晚越不想押');

  const dealer = pushFold({ shanten: 1, threats: 1, isDealer: true }).score;
  const child = pushFold({ shanten: 1, threats: 1, isDealer: false }).score;
  ok(dealer > child, '庄家更倾向推进');

  const behind = pushFold({ shanten: 1, threats: 1, scoreDiff: -15000 }).score;
  const even = pushFold({ shanten: 1, threats: 1, scoreDiff: 0 }).score;
  ok(behind > even, '大比分落后时更该押');
}

/* ---------- 听牌下限 ---------- */
{
  const t = pushFold({ shanten: 0, threats: 2, turn: 16, wallLeft: 6 });
  ok(t.score >= 36, '已经听牌时至少停在守备档');
  ok(t.action !== 'fold', '听牌面对两家立直也不直接弃和（至少守备）');
}

/* ---------- 价值影响 ---------- */
{
  const cheap = pushFold({ shanten: 1, threats: 1, value: 800 }).score;
  const rich = pushFold({ shanten: 1, threats: 1, value: 12000 }).score;
  ok(rich > cheap, '和了价值越高越值得押');
}

/* ---------- 已和了 ---------- */
{
  eq(pushFold({ shanten: -1, threats: 3 }).action, 'push', '已经和了 → 直接推进');
}

/* ---------- 理由文案 ---------- */
{
  const r = pushFold({ shanten: 3, threats: 2, turn: 14 });
  ok(typeof r.reason === 'string' && r.reason.includes('弃和'), '理由里说明弃和');
  const p = pushFold({ shanten: 0, threats: 0 });
  ok(p.reason.includes('推进'), '理由里说明推进');
}

/* ---------- 安全牌排序 ---------- */
{
  const river = [4, 8, 12, 27]; // 5m 9m 4p 东
  eq(safetyRank(4, river), 0, '现物最安全（rank 0）');
  eq(safetyRank(30, river), 1, '字牌次之（rank 1）');
  ok(safetyRank(1, river) >= 2, '生张最危险');
  const sujiRivers = [0, 9]; // 1m 4m 现过 → 4m/7m 一线
  ok(safetyRank(6, sujiRivers) === 3, '没现过、没筋的中张是生张');
  eq(safetyRank(3, [0]), 2, '1m 现物成立 4m 的筋 → rank 2');
}

/* ---------- 边界 ---------- */
{
  const weird = pushFold({ shanten: 99, threats: 99, turn: 0, wallLeft: 0 });
  ok(Number.isFinite(weird.score) && weird.score >= 0 && weird.score <= 100, '异常参数下分数仍在 0~100');
  ok(['push', 'guard', 'fold'].includes(weird.action), '异常参数下 action 合法');
}

/* ---------- 接进对局：AI 真的会弃和 ---------- */
{
  const { SimGame } = await import('../app/sim.js');
  const { parseHand } = await import('../app/engine/tiles.js');
  const tilesOf = (s) => {
    const c = parseHand(s);
    const out = [];
    c.forEach((n, i) => {
      for (let k = 0; k < n; k++) out.push(i);
    });
    return out;
  };
  const g = new SimGame(4, { sync: true });
  g.me = 0;
  g.turnSeat = 2;
  g.turnCount = 40; // 第 11 巡：晚巡
  g.phase = 'discard';
  g.players[1].riichi = true;
  g.players[1].river = [4]; // 5m 现物
  g.players[2].hand = tilesOf('13579m13579p1357s'); // 6 向听，离听牌很远
  g.players[2].drawn = 0;
  const tile = g.aiPickDiscard(2);
  eq(g.lastAiNote.action, 'fold', '晚巡 + 一家立直 + 六向听 → 弃和');
  eq(tile, 4, '弃和时打威胁者牌河里的现物 5m');
}

console.log(`\npushfold.test.mjs: ${pass} 通过, ${fails.length} 失败`);
for (const f of fails) console.log('  ✗ ' + f);
if (fails.length) process.exitCode = 1;
