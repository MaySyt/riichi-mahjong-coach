/**
 * 场况判断：根据局面（场次、比分、巡目）给出策略倾向。
 *
 * 这是日麻里最容易被忽略、但对胜率影响很大的一块：
 *   - 南场落后 → 需要打点，宁可慢一点也要做大牌
 *   - 南场领先 → 稳健，别放铳
 *   - 东场 → 均衡
 *   - 尾盘（12 巡后）→ 优先听牌/和牌，别贪
 */
export const SITUATIONS = {
  balanced: {
    name: '均衡',
    advice: '前中盘按牌效走，不刻意贪也不刻意守。',
    doraWeight: 1,
    attackBias: 1,
  },
  chase: {
    name: '落后追分',
    advice: '点数落后，需要打点。可以为了宝牌/役牺牲一点进张，别只顾速度。',
    doraWeight: 1.5,
    attackBias: 1.2,
  },
  protect: {
    name: '领先保分',
    advice: '点数领先，放铳比不和更亏。危险牌早点处理，别硬冲。',
    doraWeight: 0.8,
    attackBias: 0.7,
  },
  lateGame: {
    name: '终盘',
    advice: '巡目已深，优先听牌和和牌。慢一巡可能就没机会了。',
    doraWeight: 1,
    attackBias: 1.3,
  },
};

/**
 * 根据场况决定策略。
 * @param {{round:number, wind:'E'|'S', turn:number, myScore:number, otherScores:number[], rank?:number}} ctx
 */
export function evaluateSituation(ctx) {
  const { round = 1, wind = 'E', turn = 1, myScore = 25000, otherScores = [25000, 25000, 25000] } = ctx;

  // 终盘优先
  if (turn >= 12) return { ...SITUATIONS.lateGame, tag: 'lateGame' };

  const avg = otherScores.reduce((a, b) => a + b, 0) / (otherScores.length || 1);
  const diff = myScore - avg;

  // 南场且落后较多
  if (wind === 'S' && diff <= -4000) return { ...SITUATIONS.chase, tag: 'chase' };
  // 南场且领先
  if (wind === 'S' && diff >= 4000) return { ...SITUATIONS.protect, tag: 'protect' };
  // 东场落后
  if (wind === 'E' && diff <= -8000) return { ...SITUATIONS.chase, tag: 'chase' };

  return { ...SITUATIONS.balanced, tag: 'balanced' };
}

/** 生成一个随机的场况（用于出题） */
export function randomSituation() {
  const wind = Math.random() < 0.55 ? 'E' : 'S';
  const round = 1 + Math.floor(Math.random() * 4);
  const turn = 1 + Math.floor(Math.random() * 14);
  const myScore = 25000;
  // gap = 我和另外三家的平均分之差。以前这里用 [my-spread, my+2000, my+3000]
  // 构造对手分数，平均分变成 my + (5000 - spread)/3，实际差距只有 spread 的 1/3，
  // 导致抽出来的局几乎全被判成「均衡」，出题失去意义。
  const gap = [-12000, -6000, 0, 6000, 12000][Math.floor(Math.random() * 5)];
  const targetAvg = myScore - gap;
  // 三家的分数在平均分附近抖动，且抖动之和为 0，保证平均分精确等于 targetAvg
  const jitter = [-3000, 0, 3000];
  for (let i = jitter.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [jitter[i], jitter[j]] = [jitter[j], jitter[i]];
  }
  const otherScores = jitter.map((j) => targetAvg + j);
  return { wind, round, turn, myScore, otherScores };
}

export function describeSituation(ctx) {
  const windName = ctx.wind === 'E' ? '东' : '南';
  return `${windName}${ctx.round}局 · 第 ${ctx.turn} 巡 · 我 ${ctx.myScore} 点`;
}
