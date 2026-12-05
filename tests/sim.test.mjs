// 模拟对局压力测试：sync 模式让 AI 立即行动，用 AI 的思路替玩家打牌，
// 把成百上千巡跑完，检查是否抛异常、是否卡死、点数与牌数是否守恒。
import { SimGame } from '../app/sim.js';
import { normalizeIndex } from '../app/engine/tiles.js';

const failures = [];
function fail(msg) {
  failures.push(msg);
}

const AKA = new Set([34, 35, 36]);
const norm = (t) => (AKA.has(t) ? normalizeIndex(t) : t);

function handSizesOk(g) {
  for (let i = 0; i < g.playerCount; i++) {
    const p = g.players[i];
    const base = 13 - 3 * p.melds.length;
    const expect14 = g.turnSeat === i && (g.phase === 'discard' || g.phase === 'north') ? base + 1 : base;
    if (g.phase === 'claim' && g.lastDiscard && g.lastDiscard.seat === i) continue;
    if (p.hand.length !== expect14 && p.hand.length !== base) {
      fail(`玩家${i}手牌 ${p.hand.length} 张，期望 ${expect14}（phase=${g.phase} melds=${p.melds.length}）`);
      return false;
    }
  }
  return true;
}

function tileCountsOk(g) {
  const c = new Array(34).fill(0);
  for (const p of g.players) {
    for (const t of p.hand) c[norm(t)] += 1;
    for (const t of p.river) c[norm(t)] += 1;
    for (const m of p.melds) for (const t of m.tiles) c[norm(t)] += 1;
  }
  for (const t of g.wall) c[norm(t)] += 1;
  for (const t of g.deadWall) c[norm(t)] += 1;
  if (g.rinshanPool) for (const t of g.rinshanPool) c[norm(t)] += 1;
  // 岭上牌池是从 deadWall 里 splice 出来的，两边不重复；但 drawRinshan 可能还有残留
  for (let i = 0; i < 34; i++) {
    if (c[i] > 4) {
      fail(`牌 ${i} 出现 ${c[i]} 张（>4）`);
      return false;
    }
  }
  return true;
}

function totalScore(g) {
  return g.players.reduce((s, p) => s + p.score, 0) + g.kyotaku * 1000;
}

function playKyoku(g, tag) {
  const startTotal = totalScore(g);
  let steps = 0;
  try {
    return playKyokuInner(g, tag, startTotal, () => steps++);
  } catch (e) {
    fail(`${tag}: 抛异常 ${e && e.message}`);
    console.log('  状态：phase=' + g.phase + ' turn=' + g.turnSeat + ' over=' + g.over);
    g.players.forEach((p, i) => {
      console.log(`   玩家${i} 手牌${p.hand.length} 副露${p.melds.length} ${JSON.stringify(p.melds)}`);
    });
    return false;
  }
}

function playKyokuInner(g, tag, startTotal, step) {
  while (!g.over) {
    if (step() === 4000) {
      fail(`${tag}: 一局超过 4000 步仍未结束（可能卡死）phase=${g.phase} turn=${g.turnSeat}`);
      return false;
    }
    handSizesOk(g);
    tileCountsOk(g);
    if (g.phase === 'discard' && g.turnSeat === g.me) {
      let t = g.aiPickDiscard ? g.aiPickDiscard(g.me) : g.players[g.me].hand[0];
      if (!g.discard(g.me, t)) {
        const alt = g.players[g.me].hand.find((x) => g.discard(g.me, x));
        if (alt === undefined) {
          fail(`${tag}: 玩家无法打牌，手牌 ${g.players[g.me].hand.join(',')}`);
          return false;
        }
      }
    } else if (g.phase === 'north' && g.turnSeat === g.me) {
      g.doNorth();
    } else if (g.phase === 'claim' && g.pendingClaims) {
      // 一半过牌、一半鸣牌，覆盖副露分支
      const opts = g.pendingClaims.options;
      const pick = Math.random() < 0.5 ? opts.find((o) => o.action === 'pass') : opts.find((o) => o.action !== 'pass');
      g.doClaim(pick || opts[0]);
    } else if (g.phase === 'discard' && g.turnSeat !== g.me) {
      // sync 模式下不该出现：AI 应该已经走了
      fail(`${tag}: AI 回合没有自动推进（phase=${g.phase} turn=${g.turnSeat}）`);
      return false;
    } else {
      fail(`${tag}: 未知卡住状态 phase=${g.phase} turnSeat=${g.turnSeat} over=${g.over}`);
      return false;
    }
  }
  if (!g.finishedBy) fail(`${tag}: 结束但没有 finishedBy`);
  const endTotal = totalScore(g);
  if (endTotal !== startTotal) fail(`${tag}: 点数不守恒 ${startTotal} → ${endTotal}（finishedBy=${g.finishedBy}）`);
  for (const p of g.players) {
    if (!Number.isInteger(p.score)) fail(`${tag}: 点数不是整数 ${p.score}`);
  }
  return true;
}

for (const pc of [4, 3]) {
  const games = 24;
  let rounds = 0;
  for (let n = 0; n < games; n++) {
    const g = new SimGame(pc, { sync: true });
    if (!playKyoku(g, `${pc}人第${n + 1}局`)) break;
    // 连打几局，验证 nextRound
    for (let k = 0; k < 3 && g.finishedBy !== 'end'; k++) {
      g.nextRound();
      rounds++;
      if (!playKyoku(g, `${pc}人第${n + 1}场第${k + 2}局`)) break;
    }
  }
  console.log(`${pc} 人麻将：${games} 场 / ${rounds} 次连庄，检查完成`);
}

if (failures.length) {
  console.log(`\nsim.test.mjs: ${failures.length} 个问题`);
  for (const f of [...new Set(failures)].slice(0, 12)) console.log('  ✗ ' + f);
  process.exit(1);
}
console.log('\nsim.test.mjs: 全部通过');
