/**
 * 可插拔的「决策评估引擎」接口。
 *
 * 目的：让「确定性进张引擎」和「机器学习模型（Mortal 等）」共用同一套
 * 上层逻辑（讲解、找错、统计），将来换引擎不用改界面。
 *
 * 统一返回结构（EngineResult）：
 * {
 *   engine: 'ukeire' | 'mortal' | ...,
 *   rows: [{
 *     discard: number,        // 34 索引
 *     shanten: number,
 *     goodTotal: number,      // 好形进张（确定性引擎有，模型引擎可为 0）
 *     total: number,          // 进张总数（模型引擎可用一致性代替）
 *     score: number,          // 相对最优的分数，越大越好；模型引擎给一致率
 *     isBest: boolean,
 *     sameRank: boolean,
 *     isEquivalent: boolean,
 *   }],
 *   handString: string,
 * }
 */
import { analyze } from './coach.js';

/** 确定性引擎：基于向听 / 进张 / 好形 */
export const ukeireEngine = {
  id: 'ukeire',
  name: '进张引擎',
  analyze(hand14) {
    const r = analyze(hand14, 0);
    if (!r) return null;
    return {
      engine: 'ukeire',
      handString: r.handString,
      rows: r.rows.map((x) => ({
        discard: x.discard,
        discardName: x.discardName,
        shanten: x.shanten,
        goodTotal: x.goodTotal,
        total: x.total,
        score: -x.loseTotal,
        isBest: x.isBest,
        sameRank: x.sameRank,
        isEquivalent: x.isEquivalent,
        loseTotal: x.loseTotal,
        lost: x.lost,
        gained: x.gained,
        category: x.category,
      })),
    };
  },
};

/**
 * Mortal（机器学习模型）适配层 —— 占位实现。
 *
 * 为什么先留空：
 *   Mortal 是 Rust + PyTorch 训练的模型，权重需要单独获取，
 *   推理在桌面/服务器端跑（mjai 协议），不适合塞进手机 APK。
 *   真要用，正确做法是：手机把 mjai 事件发到本地/远程服务，
 *   服务返回每个候选动作的 q 值，再由本适配层映射成 EngineResult。
 *
 * 接入时需要补的只有下面 analyze() 的实现：
 *   1. 把 hand14 转成 mjai 事件流（可复用 replay.js 里的记法）
 *   2. POST 到 Mortal 服务，拿到 {pai, meta.q_values}
 *   3. 按 q 值排序映射成 rows
 */
export const mortalEngine = {
  id: 'mortal',
  name: 'Mortal（未接通）',
  available: false,
  endpoint: null,
  setEndpoint(url) {
    this.endpoint = url;
    this.available = !!url;
  },
  async analyze(_hand14) {
    if (!this.available) {
      throw new Error('Mortal 引擎未配置服务地址');
    }
    // TODO: 接入真实推理服务后实现
    throw new Error('Mortal 引擎适配层尚未实现推理逻辑');
  },
};

const registry = new Map([
  [ukeireEngine.id, ukeireEngine],
  [mortalEngine.id, mortalEngine],
]);

export function getEngine(id) {
  return registry.get(id) || ukeireEngine;
}

export function listEngines() {
  return [...registry.values()].map((e) => ({ id: e.id, name: e.name }));
}

/** 首次使用的默认引擎 */
export const DEFAULT_ENGINE = ukeireEngine.id;
