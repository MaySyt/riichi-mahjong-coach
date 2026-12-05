/**
 * 单巡评分：给一次打牌打一个 0-100 的分，并判定优劣等级。
 *
 * 评分依据（按优先级）：
 *   1. 退向（打出后向听比最优差）→ 重罚
 *   2. 进张差 → 按差距折算
 *   3. 好形差 → 小幅扣分
 *
 * 等级：
 *   S  100        与最优完全一致
 *   A  85-99      并列或差距极小（≤1 张）
 *   B  70-84      略有差距（2-4 张）
 *   C  50-69      明显劣手（5-9 张）
 *   D  <50        严重劣手（≥10 张或退向）
 */
export const TIER_TEXT = {
  S: '最优',
  A: '正着',
  B: '小劣',
  C: '劣手',
  D: '重失误',
};

/**
 * 分数 → 等级。所有评分函数都必须经过这里，保证「档位」和「分数区间」
 * 永远和文件头的评价标准一致（S=100 / A=85-99 / B=70-84 / C=50-69 / D<50），
 * 不会出现「A 档却只有 60 分」这种自相矛盾的结论。
 */
export function tierFor(score) {
  if (!Number.isFinite(score)) return 'D';
  if (score >= 100) return 'S';
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

/** 根据一次打牌结果算分 */
export function scoreDiscard(chosen, best) {
  if (!chosen) {
    return { score: 0, tier: tierFor(0), reason: '没有记录你的选择' };
  }
  if (!best) {
    return { score: 0, tier: tierFor(0), reason: '没有最优解可比较' };
  }
  const isBestDiscard = chosen.discard === best.discard && chosen.shanten === best.shanten;
  const sameShanten = chosen.shanten === best.shanten;

  // 退向
  if (!sameShanten && chosen.shanten > best.shanten) {
    const gapShanten = chosen.shanten - best.shanten;
    const regretScore = Math.max(0, 32 - gapShanten * 12);
    return {
      score: regretScore,
      tier: tierFor(regretScore),
      reason: `退向：打 ${chosen.discardName} 后是 ${chosen.shanten} 向听，最优 ${best.discardName} 是 ${best.shanten} 向听`,
      isBest: false,
      regress: true,
      loseTotal: 0,
    };
  }

  const lose = Math.max(0, best.total - chosen.total);
  const loseGood = Math.max(0, (best.goodTotal || 0) - (chosen.goodTotal || 0));

  if (isBestDiscard) {
    return { score: 100, tier: tierFor(100), reason: '与最优一致', isBest: true, loseTotal: 0 };
  }

  // 打点惩罚：打掉宝牌 / 拆掉役牌对子
  const doraLost = Math.max(0, (best.doraCount || 0) - (chosen.doraCount || 0));
  const yakuLost = Math.max(0, (best.yakuCount || 0) - (chosen.yakuCount || 0));
  const valuePenalty = doraLost * 8 + yakuLost * 6;
  const valueNote = [];
  if (doraLost) valueNote.push(`打掉 ${doraLost} 张宝牌`);
  if (yakuLost) valueNote.push(`拆了 ${yakuLost} 组役牌`);
  const valueStr = valueNote.length ? '，' + valueNote.join('，') : '';

  if (lose <= 0) {
    const sc = Math.max(60, 97 - valuePenalty);
    return {
      score: sc,
      tier: tierFor(sc),
      reason: `进张与最优相同（${chosen.total} 张）${valueStr || '，并列正着'}`,
      isBest: false,
      equivalent: valuePenalty <= 8,
      loseTotal: 0,
      valuePenalty,
    };
  }
  if (lose <= 1) {
    const sc = Math.max(55, 94 - valuePenalty);
    return {
      score: sc,
      tier: tierFor(sc),
      reason: `只少 ${lose} 张进张${valueStr}`,
      isBest: false,
      equivalent: valuePenalty <= 8,
      loseTotal: lose,
      valuePenalty,
    };
  }
  if (lose <= 4) {
    const sc = 86 - lose;
    return {
      score: sc,
      tier: tierFor(sc),
      reason: `少 ${lose} 张进张${loseGood ? `，好形少 ${loseGood}` : ''}`,
      isBest: false,
      loseTotal: lose,
    };
  }
  if (lose <= 9) {
    const sc = Math.max(50, 72 - (lose - 5) * 3);
    return {
      score: sc,
      tier: tierFor(sc),
      reason: `少 ${lose} 张进张，明显劣手`,
      isBest: false,
      loseTotal: lose,
    };
  }
  const sc = Math.max(5, 40 - (lose - 10));
  return {
    score: sc,
    tier: tierFor(sc),
    reason: `少 ${lose} 张进张，严重劣手`,
    isBest: false,
    loseTotal: lose,
  };
}

/** 给防守题评分 */
export function scoreDefense(chosenTile, ranked) {
  const list = Array.isArray(ranked) ? ranked : [];
  const best = list[0];
  if (!best) return { score: 0, tier: tierFor(0), reason: '没有可比较的安全牌' };
  const chosen = list.find((r) => r.tile === chosenTile);
  if (!chosen) return { score: 0, tier: tierFor(0), reason: '无效选择' };
  const diff = chosen.level - best.level;
  if (diff <= 0) return { score: 100, tier: tierFor(100), reason: '选到了最安全的牌', isBest: true };
  if (diff === 1) {
    return {
      score: 82,
      tier: tierFor(82),
      reason: `比最安全差一档：你选「${chosen.label}」，最优「${best.label}」`,
      isBest: false,
    };
  }
  if (diff === 2) return { score: 58, tier: tierFor(58), reason: `危险度高：${chosen.label}`, isBest: false };
  return { score: 22, tier: tierFor(22), reason: `很危险：${chosen.label}`, isBest: false };
}

/** 给算点题评分（答对 100，答错 0，但区分番/符/点） */
export function scoreScoreQuiz(chosen, q) {
  if (!chosen) return { score: 0, tier: tierFor(0), reason: '没有记录你的选择', isBest: false };
  if (!q) return { score: 0, tier: tierFor(0), reason: '缺少题目信息', isBest: false };
  if (chosen.correct) return { score: 100, tier: tierFor(100), reason: '完全正确', isBest: true };
  const hanOk = chosen.han === q.han;
  const fuOk = chosen.fu === q.fu;
  if (hanOk && fuOk) return { score: 90, tier: tierFor(90), reason: '番符对，点数算错', isBest: false };
  if (hanOk) return { score: 55, tier: tierFor(55), reason: '番数对，符数错', isBest: false };
  if (fuOk) return { score: 50, tier: tierFor(50), reason: '符数对，番数错', isBest: false };
  return { score: 15, tier: tierFor(15), reason: '番符都错', isBest: false };
}


/**
 * 听牌题评分：答错也按「离正确答案多近」给分。
 * @param {object} chosen 玩家选的选项 {label, guessTotal}
 * @param {object} tenpai 真实听牌信息
 */
export function scoreTenpai(chosen, tenpai) {
  if (!chosen || !tenpai) {
    return { score: 0, tier: tierFor(0), reason: '缺少听牌信息', isBest: false };
  }
  const real = tenpai.total;
  const guess = chosen.guessTotal;
  if (chosen.correct) {
    return { score: 100, tier: tierFor(100), reason: `完全正确：听 ${real} 张（${tenpai.shape}）`, isBest: true };
  }
  if (guess === 0) {
    // 答「还没听牌」但实际听了
    return { score: 10, tier: tierFor(10), reason: `这手已经听牌了，不是没听`, isBest: false };
  }
  const diff = Math.abs(guess - real);
  if (diff === 1) return { score: 88, tier: tierFor(88), reason: `很接近：实际听 ${real} 张，你答 ${guess} 张`, isBest: false };
  if (diff <= 3) return { score: 68, tier: tierFor(68), reason: `差 ${diff} 张：实际听 ${real} 张，你答 ${guess} 张`, isBest: false };
  const sc = Math.max(10, 45 - diff);
  return { score: sc, tier: tierFor(sc), reason: `差得远：实际听 ${real} 张，你答 ${guess} 张`, isBest: false };
}

/**
 * 立直题评分：答错但理由充分也能得分。
 * 立直 vs 暗听 本身有灰色地带，按「听牌宽度」给分。
 */
export function scoreRiichi(chosen, decision, tenpai) {
  if (!decision) return { score: 0, tier: tierFor(0), reason: '缺少立直判断结果', isBest: false };
  const recommend = decision.recommend;
  const ok = chosen === recommend;
  if (ok) return { score: 100, tier: tierFor(100), reason: '与建议一致', isBest: true };
  // 答错：如果两种选择差距不大（听牌 3~5 张的灰色地带），给部分分
  const total = tenpai ? tenpai.total : 0;
  const isGray = total >= 3 && total <= 5;
  if (isGray) {
    return {
      score: 62,
      tier: tierFor(62),
      reason: `这是灰色地带（听 ${total} 张），两种选择都说得通，但更推荐${recommend === 'riichi' ? '立直' : '暗听'}`,
      isBest: false,
    };
  }
  return {
    score: 35,
    tier: tierFor(35),
    reason: `建议${recommend === 'riichi' ? '立直' : '暗听'}：${decision.reason}`,
    isBest: false,
  };
}
