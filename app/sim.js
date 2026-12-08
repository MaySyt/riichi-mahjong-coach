/**
 * 模拟对局 —— 日麻规则实现（三人 / 四人）。
 *
 * 【已实现】
 *   - 配牌、摸打、吃碰杠（三麻不能吃）、三麻拔北
 *   - 立直（锁牌、一发、双立直、扣 1000 点进供托、剩余可摸牌≥4、点数≥1000）
 *   - 振听（舍牌 / 同巡）
 *   - 赤宝牌（四麻 3 枚、三麻 1 枚即赤5索）、表宝牌、里宝牌、杠宝牌
 *   - 和牌（自摸 / 荣和 / 多家和牌全部结算，场供归头跳）
 *   - 本场（四麻 300/根、三麻 200/根）、供托、连庄、轮庄、终局、顺位
 *   - 荒牌流局 + 不听罚符（四麻 3000、三麻 2000）
 *   - 四风连打（仅四麻）
 *   - 食替禁止
 *   - 三麻宝牌特例（1m→9m、9m→1m）
 *   - 九种九牌（途中流局）
 *   - 海底牌不可鸣
 *
 * 【未实现】（规则存在但本实现不做）
 *   - 四家立直、四杠散了
 *   - 抢杠、燕返（立直宣言牌放铳）
 *   - 流局满贯
 *   - 包牌（大三元 / 大四喜责任支付）
 *   - 独立岭上牌池（现从主牌山补摸）
 *   - 三麻自摸损的精确算法
 *   - 立直后暗杠的听牌型限制
 */

import { shanten } from './engine/shanten.js';
import { waitingTiles } from './engine/waits.js';
import { isAgari } from './engine/agari.js';
import { detectYaku } from './engine/yaku.js';
import { calcScore } from './engine/score.js';
import { resolveRules, SANMA_TSUMO } from './engine/rules.js';
import { doraFromIndicator } from './engine/tiles.js';
import { analyze } from './coach.js';
import { rankDefense } from './defense.js';
import { tileName } from './coach.js';
import { chiCombos, kuikaeForbidden } from './rules/claims.js';
import { pushFold, safetyRank } from './rules/pushfold.js';
import { riichiBlocker, hasRiichiKeepingDiscard, discardKeepsTenpai, isDoubleRiichi } from './rules/riichi.js';
import { ankanBlocker, kakanBlocker, sameWaits } from './rules/kan.js';

const RULES = resolveRules();
const RED_5M = 34, RED_5P = 35, RED_5S = 36;
const RED_VARIANTS = new Set([RED_5M, RED_5P, RED_5S]);

/** 构造牌山（三麻去掉 2~8 万） */
function buildWall(playerCount) {
  const wall = [];
  for (let t = 0; t < 34; t++) {
    if (playerCount === 3 && t >= 1 && t <= 7) continue;
    for (let k = 0; k < 4; k++) wall.push(t);
  }
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}

/** 赤宝牌：每种 5 各取一张标为赤 */
function makeRedSet(playerCount) {
  return new Set([RED_5M, RED_5P, RED_5S]);
}

export class SimGame {
  constructor(playerCount = 4, opts = {}) {
    this.playerCount = playerCount;
    this.sync = !!opts.sync;
    // 桌面上要问玩家「荣和 / 见逃」；无头对局（测试、自动跑局）默认直接和
    this.ronPrompt = !!opts.ronPrompt;
    this._pendingRon = null;
    this.debug = !!opts.debug || (typeof process !== 'undefined' && !!process.env.SIM_DEBUG); // 同步模式：AI 立即行动（测试用）
    this.rules = { ...RULES, ...(opts.rules || {}) };
    // AI 思考时间（毫秒），由设置页的「AI 出牌速度」换算
    this.aiDelay = Math.max(0, Number(opts.aiDelay ?? 20));
    // 场次设置
    this.tonpuu = playerCount === 3; // 三麻默认打东风战（简化）
    this.players = [];
    for (let i = 0; i < playerCount; i++) {
      this.players.push({
        hand: [], melds: [], river: [], riichi: false, riichiTurn: -1,
        ippatsu: false, doubleRiichi: false, score: playerCount === 3 ? 35000 : 25000,
        drawn: null, riichiSticks: 0, pao: null,
      });
    }
    this.dealer = 0;
    this.roundWind = 0; // 0=东 1=南 2=西（西入延长时）
    this.roundNumber = 0; // 第几局（0 起）
    this.honba = 0; // 本场
    this.kyotaku = 0; // 供托
    this.renchanCount = 0; // 庄家连续和牌次数（八连庄用）
    this.extendMode = false; // 是否已进入西入（延长战）
    this.me = 0;
    this.turnCount = 0;
    this.log = [];
    this.over = false;
    this.finishedBy = '';
    this.result = null;
    // 一局相关
    this.startKyoku();
  }

  /* ============ 开局 ============ */

  startKyoku() {
    this.wall = buildWall(this.playerCount);
    this.doraIndicators = [];
    this.uraIndicators = [];
    this.kanCount = 0;
    this.kanPlayers = new Set();
    this.pendingClaims = null;
    this.firstRound = true;
    this.firstDiscards = [];
    this.lastDrawn = null;
    this.eventLog = [];
    // 局内状态必须逐局清空，否则会漏到下一局
    this.turnCount = 0;
    this.kuikaeForbidden = null;
    this.kuikaeSeat = -1;
    this._pendingRon = null;
    this.callCount = 0; // 本局鸣牌次数（吃碰杠拔北），天和/地和/人和判定用
    this.aiClaims = [];
    this.rinshanFlag = false;
    this.chankanFlag = false;
    this.abortive = null;
    this.winner = null;
    this.paoApplied = false;
    this.yanagiri = false;
    this.yanagiriSeat = -1;
    this._yanagiriSeat = -1;
    this._lastTsumoPay = null;
    // 重置每家
    for (const p of this.players) {
      p.hand = [];
      p.melds = [];
      p.river = [];
      p.riichi = false;
      p.riichiTurn = -1;
      p.riichiDiscardPending = false;
      p.riichiDraws = 0;
      p.ippatsu = false;
      p.doubleRiichi = false;
      p.drawn = null;
      p.northCount = 0;
      p.discardCount = 0;
      p.pao = null;
      p.sameTurnMissed = null;
      p.riichiMissed = [];
    }
    // 王牌：留 14 张（4 人）或 14 张（3 人）
    const deadCount = 14;
    this.deadWall = this.wall.splice(0, deadCount);
    // 岭上牌池（三麻 8 张，四麻 4 张），从王牌尾部取
    this.rinshanPool = this.deadWall.splice(-(this.playerCount === 3 ? 8 : 4));
    // 宝牌指示牌
    this.doraIndicators.push(this.deadWall[0]);
    this.uraIndicators.push(this.deadWall[1]);
    // 赤宝牌：四麻 5万/5筒/5索 各 1 张
    // 三麻没有 5万（2~8 万全部剔除），只剩赤 5筒 / 赤 5索
    // 映射：5万(4)→34, 5筒(13)→35, 5索(22)→36
    const RED_MAP = { 4: RED_5M, 13: RED_5P, 22: RED_5S };
    const redTargets = this.playerCount === 3 ? [13, 22] : [4, 13, 22];
    const reded = new Set();
    for (let i = 0; i < this.wall.length; i++) {
      const t = this.wall[i];
      if (redTargets.includes(t) && !reded.has(t)) {
        reded.add(t);
        this.wall[i] = RED_MAP[t];
      }
    }
    // 发牌
    for (let i = 0; i < 13; i++) {
      for (let p = 0; p < this.playerCount; p++) {
        this.players[p].hand.push(this.wall.pop());
      }
    }
    this.players.forEach((p) => p.hand.sort((a, b) => a - b));
    // 庄家先摸
    this.turnSeat = this.dealer;
    this.phase = 'draw';
    this.message = `第 ${this.roundLabel()} 开始`;
    this.over = false;
    this.finishedBy = '';
    this.result = null;
    this.draw();
  }

  roundLabel() {
    const winds = ['东', '南', '西', '北'];
    return `${winds[this.roundWind]}${this.roundNumber + 1}局`;
  }

  seatWind(seat) {
    return 27 + (seat - this.dealer + this.playerCount) % this.playerCount;
  }

  /** 调试用：检查每家手牌张数是否合法（SIM_DEBUG=1 时启用） */
  _check(tag) {
    if (!this.debug) return;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const base = 13 - 3 * p.melds.length;
      const n = p.hand.length;
      if (n !== base && n !== base + 1) {
        throw new Error(`HANDSIZE@${tag} seat=${i} hand=${n} base=${base} melds=${p.melds.length} phase=${this.phase} turnSeat=${this.turnSeat} over=${this.over}`);
      }
    }
  }

  /* ============ 摸牌 ============ */

  /** 摸岭上牌（杠/拔北后） */
  drawRinshan() {
    if (this.over) return;
    if (!this.rinshanPool || !this.rinshanPool.length) {
      // 岭上牌用完，退回普通摸牌
      this.draw();
      return;
    }
    const p = this.players[this.turnSeat];
    const t = this.rinshanPool.pop();
    p.hand.push(t);
    p.hand.sort((a, b) => a - b);
    p.drawn = t;
    this.phase = 'discard';
    this.message = this.turnSeat === this.me ? '岭上摸牌，请打出一张' : `${this.seatName(this.turnSeat)}岭上摸牌`;
    this._check('drawRinshan');
    const tsumo = this.checkWin(this.turnSeat, t, true);
    if (tsumo && tsumo.ok) {
      this.finishTsumo(this.turnSeat, tsumo);
      return;
    }
    if (this.turnSeat !== this.me) {
      if (this.sync) this.aiDiscard(this.turnSeat);
      else this._later(() => this.aiDiscard(this.turnSeat), this.aiDelay);
    }
  }

  draw() {
    if (this.over) return;
    if (!this.wall.length) {
      this.ryuukyoku('荒牌流局');
      return;
    }
    const p = this.players[this.turnSeat];
    // 同巡振听：轮到自己摸牌时解除
    p.sameTurnMissed = null;
    // 一发：立直后经过一次自己的摸牌即失效（这次摸牌仍有效）
    if (p.riichi && p.ippatsu) {
      p.riichiDraws = (p.riichiDraws || 0) + 1;
      if (p.riichiDraws > 1) p.ippatsu = false;
    }
    const t = this.wall.pop();
    p.hand.push(t);
    p.hand.sort((a, b) => a - b);
    p.drawn = t;
    this.phase = 'discard';
    this.message = this.turnSeat === this.me ? '你摸牌了，请打出一张' : `${this.seatName(this.turnSeat)}摸牌`;
    this._check('draw');

    // 三麻：摸到北可拔北
    if (this.playerCount === 3 && t === 30 && this.turnSeat === this.me) {
      this.phase = 'north';
      this.message = '你摸到北，可以拔北';
      return;
    }

    // 自摸判定
    const tsumo = this.checkWin(this.turnSeat, t, true);
    if (tsumo && tsumo.ok) {
      this.finishTsumo(this.turnSeat, tsumo);
      return;
    }
    // AI 自动打牌
    if (this.turnSeat !== this.me) {
      if (this.sync) this.aiDiscard(this.turnSeat);
      else this._later(() => this.aiDiscard(this.turnSeat), this.aiDelay);
    }
  }

  /* ============ 打牌 ============ */

  discard(seat, tile) {
    if (this.over) return false;
    if (seat !== this.turnSeat) return false;
    if (this.phase !== 'discard' && this.phase !== 'north') return false;
    const p = this.players[seat];
    const idx = p.hand.indexOf(tile);
    if (idx < 0) return false;

    // 食替禁止：鸣牌后的第一次打牌（雀魂/天凤均禁止，可在设置里关掉）
    if (this.rules.kuikae !== false && this.kuikaeForbidden && this.kuikaeForbidden.length
        && this.kuikaeForbidden.includes(this.norm(tile))) {
      // 防止死锁：如果手上其他牌也全在禁止名单里（4 副露时只剩两张），
      // 那就只能允许打出这张，否则这一局没法继续。
      const alternative = p.hand.some((x) => x !== tile && !this.kuikaeForbidden.includes(this.norm(x)));
      if (alternative) {
        this.message = '食替：鸣牌后不能立即打出这张牌';
        return false;
      }
    }

    // 立直后锁牌：宣言那一巡可以从手里选一张保持听牌的打法，之后只能摸切
    if (p.riichi) {
      if (p.riichiDiscardPending) {
        if (!discardKeepsTenpai(this.counts(seat), this.norm(tile), p.melds.length)) {
          this.message = '立直宣言后必须打出能保持听牌的牌';
          return false;
        }
      } else if (this.norm(tile) !== this.norm(p.drawn)) {
        this.message = '立直后只能打出刚摸到的牌';
        return false;
      }
    }

    p.hand.splice(idx, 1);
    p.river.push(tile);
    p.drawn = null;
    p.discardCount = (p.discardCount || 0) + 1;
    // 燕返判定用：这张是不是「立直宣言牌」（立直棒刚放下，还没轮到下一巡）
    const riichiDeclare = !!p.riichi && !!p.riichiDiscardPending;
    if (p.riichi) p.riichiDiscardPending = false;
    this._yanagiriSeat = riichiDeclare ? seat : -1;
    if (this.kuikaeSeat === seat) {
      this.kuikaeForbidden = null;
      this.kuikaeSeat = -1;
    }
    this.lastDiscard = { seat, tile, turn: this.turnCount };
    this.eventLog.push({ type: 'dahai', seat, tile });
    this._check('discard');

    this.turnCount += 1;
    // 第一巡打牌记录（九种九牌判定）
    if (this.firstRound) this.firstDiscards.push(tile);

    // 荣和判定（多家）
    const winners = [];
    for (let i = 0; i < this.playerCount; i++) {
      if (i === seat) continue;
      const r = this.checkWin(i, tile, false);
      if (r && r.ok) winners.push({ seat: i, result: r });
    }
    if (winners.length) {
      // 雀魂规则：多家和牌全部结算，无头跳；场供归头跳家（逆时针第一个和牌者）
      winners.sort((a, b) => ((a.seat - seat + this.playerCount) % this.playerCount) - ((b.seat - seat + this.playerCount) % this.playerCount));
      const human = winners.find((w) => w.seat === this.me);
      // 桌面上「荣和还是见逃」交给玩家决定；无头对局（测试/AI 自对局）直接和
      if (human && this.ronPrompt) {
        this._pendingRon = { winners, fromSeat: seat, tile: this.norm(tile) };
        this.pendingClaims = {
          kind: 'ron',
          fromSeat: seat,
          tile: this.norm(tile),
          options: [{ action: 'ron', label: '荣和' }, { action: 'pass', label: '见逃' }],
        };
        this.phase = 'claim';
        this.message = `可以荣和${tileName(this.norm(tile))}（${human.result.han} 番 ${human.result.fu} 符，${human.result.points} 点）`;
        return true;
      }
      this.finishMultiRon(winners, seat, tile);
      return true;
    }

    return this._afterDiscard(seat, tile);
  }

  /**
   * 一张牌没人荣和之后要做的事：同巡振听标记 → 途中流局 → AI 鸣牌 / 问玩家 → 下一家。
   * 独立成方法，是因为「玩家见逃」之后也要接着走这一段。
   */
  _afterDiscard(seat, tile) {
    const t34 = this.norm(tile);

    // 见逃即同巡振听（只对「本来能荣和」的人生效，这里按听牌判断）
    for (let i = 0; i < this.playerCount; i++) {
      if (i === seat) continue;
      const q = this.players[i];
      if (q.hand.length === 13 - 3 * q.melds.length) {
        const waits = waitingTiles(this.counts(i), q.melds.length);
        if (waits.includes(t34)) q.sameTurnMissed = t34;
      }
    }

    // 途中流局优先于鸣牌：四家立直 / 四风连打 一成立就立即结束本局
    // （挂在鸣牌之后会被「有人能吃碰」吞掉，等于漏判）
    if (this.checkSuuchaRiichi()) return true;
    if (this.checkSufonRenda()) return true;

    // AI 鸣牌：按「离放铳者由近到远」的顺序排队（座次优先权）
    const aiClaims = [];
    for (let d = 1; d < this.playerCount; d++) {
      const i = (seat + d) % this.playerCount;
      if (i === this.me) continue;
      const opts = this.findClaimOptions(i, tile, seat);
      if (!opts) continue;
      const pick = this.aiPickClaim(i, tile, seat, opts);
      if (pick) aiClaims.push({ seat: i, fromSeat: seat, tile: t34, option: pick });
    }
    this.aiClaims = aiClaims;

    // 座次优先：排在我前面的 AI 要鸣，就轮不到我（荣和已经在上面单独处理）
    const myDist = (this.me - seat + this.playerCount) % this.playerCount;
    const earlier = aiClaims.filter((c) => ((c.seat - seat + this.playerCount) % this.playerCount) < myDist);
    if (earlier.length) {
      // 只给最近的这位，剩下的机会随这一张牌一起作废
      this.aiClaims = [earlier[0]];
      return this._runNextAiClaim();
    }

    // 玩家可以响应时先问玩家（玩家点「过」后 AI 才鸣）
    const claim = this.findClaims(tile, seat);
    if (claim) {
      this.pendingClaims = claim;
      this.phase = 'claim';
      this.message = `${this.seatName(seat)}打出${tileName(this.norm(tile))}，可以响应`;
      return true;
    }
    // 玩家不能响应：有 AI 要鸣就直接鸣
    if (this._runNextAiClaim()) return true;
    this.nextTurn();
    return true;
  }

  /* ============ 立直 ============ */

  /** 立直可宣告性：门清 / 14 张 / 1000 点 / 牌山 >= 4 / 有保持听牌的打法 */
  canDeclareRiichi(seat) {
    const p = this.players[seat];
    if (riichiBlocker({
      riichi: p.riichi,
      meldCount: p.melds.length,
      handSize: p.hand.length,
      score: p.score,
      wallCount: this.wall.length,
    })) return false;
    return hasRiichiKeepingDiscard(this.counts(seat));
  }

  declareRiichi(seat) {
    const p = this.players[seat];
    if (!this.canDeclareRiichi(seat)) return false;
    p.riichi = true;
    p.riichiDeclaredThisTurn = true;
    p.riichiDiscardPending = true; // 宣言牌允许从手里选，之后只能摸切
    p.riichiDraws = 0;
    p.riichiTurn = this.turnCount;
    p.ippatsu = true;
    p.score -= 1000;
    this.kyotaku += 1;
    this.eventLog.push({ type: 'reach', seat });
    // 双立直：全场第一巡内的宣言（turnCount 是本局第几张打牌）
    if (isDoubleRiichi(this.turnCount, this.playerCount)) p.doubleRiichi = true;
    this.message = '立直！请打出一张能保持听牌（不拆听牌型）的牌';
    return true;
  }

  aiShouldRiichi(seat) {
    const p = this.players[seat];
    if (!p || p.riichi || p.hand.length !== 14) return false;
    if (p.melds.length > 0) return false;
    if (p.score < 1000) return false;
    const counts = this.counts(seat);
    let bestWaits = 0;
    for (const raw of new Set(p.hand)) {
      const t = this.norm(raw);
      if (counts[t] <= 0) continue;
      const c = counts.slice();
      c[t] -= 1;
      const w = waitingTiles(c, 0);
      if (w.length) {
        let total = 0;
        for (const x of w) total += Math.max(0, 4 - c[x]);
        bestWaits = Math.max(bestWaits, total);
      }
    }
    return bestWaits >= 3;
  }

  /* ============ 和牌 ============ */

  checkWin(seat, winTile, isTsumo) {
    const p = this.players[seat];
    const w34 = this.norm(winTile);
    const counts = this.counts(seat);
    if (isTsumo) {
      if (p.hand.length !== 14 - 3 * p.melds.length) return null;
    } else {
      counts[w34] = (counts[w34] || 0) + 1;
      const total = counts.reduce((a, b) => a + b, 0);
      if (total !== 14 - 3 * p.melds.length) return null;
    }
    if (!isAgari(counts, p.melds.length)) return null;

    // 振听检查（荣和）：舍牌振听 / 同巡振听（见逃同巡牌）/ 立直振听
    if (!isTsumo) {
      if (p.river.some((t) => this.norm(t) === w34)) return { agari: true, ok: false, reason: '舍牌振听' };
      if (p.sameTurnMissed !== null && p.sameTurnMissed !== undefined && p.sameTurnMissed === w34) {
        return { agari: true, ok: false, reason: '同巡振听' };
      }
      if (p.riichiMissed && p.riichiMissed.includes(w34)) {
        return { agari: true, ok: false, reason: '立直振听' };
      }
    }

    const ctx = this.buildContext(seat, winTile, isTsumo);
    if (!ctx) return null;
    let y;
    try {
      y = detectYaku(ctx, this.rules);
    } catch {
      return null;
    }
    if (!y || !y.hasYaku) {
      return { agari: true, ok: false, reason: '无役' };
    }
    let points = 0;
    this._lastTsumoPay = null;
    try {
      const isDealer = seat === this.dealer;
      const sc = calcScore({ han: y.totalHan, fu: y.fu, isDealer, isTsumo }, this.rules);
      if (isTsumo) {
        // 自摸摊派：四麻按 calcScore；三麻按 rules.sanmaTsumo（自摸损/折半支付/丸取…）
        const map = this._tsumoPayMap(seat, sc.payments);
        this._lastTsumoPay = map;
        for (const amt of map.values()) points += amt;
      } else {
        points = sc.payments.ron;
      }
      this._lastPayments = { ...sc.payments, isDealer, isTsumo };
    } catch {
      points = 0;
    }
    const yakuNames = (y.list || []).map((x) => x.name);
    // 包牌判定
    const paoSeat = this.findPao(seat, yakuNames);
    return {
      agari: true, ok: true, han: y.totalHan, fu: y.fu, points,
      paoSeat,
      yaku: (y.list || []).map((x) => `${x.name} ${x.han}番`),
      yakumanCount: y.yakumanCount || 0,
      isDealer: seat === this.dealer,
      isTsumo,
    };
  }

  buildContext(seat, winTile, isTsumo) {
    const p = this.players[seat];
    const counts = this.counts(seat);
    const need = isTsumo ? 14 - 3 * p.melds.length : 13 - 3 * p.melds.length;
    if (p.hand.length !== need) return null;
    if (!isTsumo) counts[winTile] = (counts[winTile] || 0) + 1;
    const melds = p.melds.map((m) => ({ type: m.type, tiles: m.tiles.slice() }));
    // 赤宝牌计数（四麻 5万/5筒/5索，三麻只有 5筒/5索）
    let redCount = 0;
    for (const t of p.hand) {
      if (t === RED_5M || t === RED_5P || t === RED_5S) redCount += 1;
    }
    for (const m of p.melds) {
      for (const t of m.tiles) {
        if (t === RED_5M || t === RED_5P || t === RED_5S) redCount += 1;
      }
    }
    const hand34 = counts.slice(0, 34);
    const isDealer = seat === this.dealer;
    const noCallsYet = this.callCount === 0 && p.melds.length === 0;
    // 三麻：1m 的宝牌是 9m（2~8 万已被剔除），把指示牌 1m 换成 8m 让引擎推出 9m
    const ind = (x) => {
      const t = this.norm(x);
      return this.playerCount === 3 && t === 0 ? 7 : t;
    };
    return {
      hand: hand34,
      melds,
      winTile: this.norm(winTile),
      isTsumo,
      roundWind: 27 + this.roundWind,
      seatWind: this.seatWind(seat),
      isRiichi: p.riichi,
      isDoubleRiichi: p.doubleRiichi,
      isIppatsu: p.ippatsu && p.riichi,
      isChankan: this.chankanFlag || false,
      isRinshan: this.rinshanFlag || false,
      isHaitei: isTsumo && this.wall.length === 0,
      isHoutei: !isTsumo && this.wall.length === 0,
      // 天和：庄家配牌即和（本局还没人打过牌、没有任何鸣牌）
      isTenhou: isTsumo && isDealer && this.turnCount === 0 && noCallsYet,
      // 地和：闲家第一次摸牌即和（此前无人鸣牌、自己没打过牌）
      isChiihou: isTsumo && !isDealer && noCallsYet
        && (p.discardCount || 0) === 0 && this.turnCount <= this.playerCount * 2,
      // 人和：闲家在自己第一次摸牌前荣和（RCR 5 番，需 rules.renhou 打开）
      isRenhou: !isTsumo && !isDealer && noCallsYet
        && (p.discardCount || 0) === 0 && !!this.rules.renhou,
      doraIndicators: this.doraIndicators.map(ind),
      uraIndicators: p.riichi ? this.uraIndicators.map(ind) : [],
      redCount,
      // 三麻拔北：每张北算 1 张宝牌
      extraDora: this.playerCount === 3 ? (p.northCount || 0) : 0,
    };
  }

  /* ============ 结算 ============ */

  /**
   * 自摸时每家支付的点数（seat → 点数）。
   *
   * 四麻直接用 calcScore 的 dealer/child/all。
   * 三麻少一家，"缺的那一份"怎么摊按 rules.sanmaTsumo（见 engine/rules.js 的 SANMA_TSUMO）：
   *   - loss      自摸损：就按四麻少一个人付（天凤）
   *   - sen       千点加符：自摸损基础上每家 +1000
   *   - marutori  丸取：合计等于四麻合计（即荣和点），闲家:庄家 = 1:2（MJ3）
   *   - marutori2 丸取2（北家折半）：合计同上，闲家:庄家 = 3:5（MJ4・MJ5）
   *   - split     折半支付（默认）：合计同上，闲家与庄家 1:1 平分（真·雀龙门）
   *   - dealer3x  庄家3倍支付：合计同上，闲家只付 child，其余由庄家兜
   * 役满闲家自摸时的数字：8000/16000、9000/17000、10700/21300、12000/20000、
   * 16000/16000、8000/24000；庄家自摸分别是 16000/17000/24000/24000/24000/24000。
   */
  _tsumoPayMap(seat, pay) {
    const out = new Map();
    const isDealer = seat === this.dealer;
    const roundUp100 = (v) => Math.ceil(v / 100) * 100;
    if (this.playerCount === 4) {
      for (let i = 0; i < this.playerCount; i++) {
        if (i === seat) continue;
        out.set(i, isDealer ? pay.all || 0 : (i === this.dealer ? pay.dealer || 0 : pay.child || 0));
      }
      return out;
    }
    const mode = this.rules[SANMA_TSUMO] || 'loss';
    const dealer = pay.dealer || 0;
    const child = pay.child || 0;
    const all = pay.all || 0;
    if (isDealer) {
      // 庄家自摸：四麻是三家各付 all，三麻只有两家
      const total = all * 3;
      let each;
      if (mode === 'loss') each = all;
      else if (mode === 'sen') each = all + 1000;
      else each = roundUp100(total / 2); // 丸取系与折半支付在三麻庄家自摸时都是两家平分
      for (let i = 0; i < this.playerCount; i++) if (i !== seat) out.set(i, each);
      return out;
    }
    // 闲家自摸：四麻合计 = dealer + child*2，正好等于荣和点
    const total = dealer + child * 2;
    if (mode === 'loss' || mode === 'sen') {
      const extra = mode === 'sen' ? 1000 : 0;
      for (let i = 0; i < this.playerCount; i++) {
        if (i === seat) continue;
        out.set(i, (i === this.dealer ? dealer : child) + extra);
      }
      return out;
    }
    let kid;
    if (mode === 'marutori') kid = roundUp100(total / 3);
    else if (mode === 'marutori2') kid = roundUp100((total * 3) / 8);
    else if (mode === 'dealer3x') kid = child;
    else kid = roundUp100(total / 2); // split
    for (let i = 0; i < this.playerCount; i++) {
      if (i === seat) continue;
      out.set(i, i === this.dealer ? total - kid : kid);
    }
    return out;
  }

  finishTsumo(seat, result) {
    this.over = true;
    this.phase = 'over';
    this.finishedBy = 'tsumo';
    this.winner = seat;
    this.result = result;
    this.pendingClaims = null;
    const isDealer = seat === this.dealer;
    // 自摸本场：每本场每家 100 点（四麻 300 / 三麻 200 的总量），不是每家 300
    const honbaEach = 100 * this.honba;
    const pay = this._lastPayments || {};
    const map = this._lastTsumoPay || this._tsumoPayMap(seat, pay);
    // 精确摊派：每家按 _tsumoPayMap 给出的金额支付
    for (let i = 0; i < this.playerCount; i++) {
      if (i === seat) continue;
      const amount = map.get(i) || 0;
      this.players[i].score -= amount + honbaEach;
      this.players[seat].score += amount + honbaEach;
    }
    // 场供归和牌者
    this.players[seat].score += this.kyotaku * 1000;
    this.kyotaku = 0;
    this.message = seat === this.me
      ? `你自摸了！${result.han} 番 ${result.fu} 符 · ${result.yaku.join('、')}`
      : `${this.seatName(seat)}自摸了（${result.han} 番）`;
    this.log.push({ type: 'tsumo', seat, result });
  }

  /** 多家和牌：每位和牌者都从放铳者收全额 + 本场；立直棒优先还给立直过的和牌者，其余归最近的和牌者 */
  finishMultiRon(winners, fromSeat, tile) {
    // 包牌：单家和且成立大三元/大四喜时走特殊结算
    if (winners.length === 1 && winners[0].result.paoSeat >= 0) {
      this.finishRonPaolite(winners[0].seat, fromSeat, tile, winners[0].result);
      return;
    }
    this.over = true;
    this.phase = 'over';
    this.finishedBy = 'ron';
    this.winner = winners[0].seat;
    this.result = winners[0].result;
    this.pendingClaims = null;
    const yanagiri = this.applyYanagiri();
    const honbaValue = this.playerCount === 3 ? 200 : 300;
    const honbaTotal = honbaValue * this.honba;
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      const res = w.result;
      // 每位和牌者都从放铳者收全额 + 本场
      this.players[w.seat].score += res.points + honbaTotal;
      this.players[fromSeat].score -= res.points + honbaTotal;
    }
    // 立直棒：RCR 4.1「Riichi declarers that win always get their riichi bet back」，
    // 剩下的立直棒与场供归离放铳者最近的赢家（winners[0] 已按座次排好）
    let sticks = this.kyotaku;
    for (const w of winners) {
      if (sticks > 0 && this.players[w.seat].riichi) {
        this.players[w.seat].score += 1000;
        sticks -= 1;
      }
    }
    if (sticks > 0) this.players[winners[0].seat].score += sticks * 1000;
    this.kyotaku = 0;
    const names = winners.map((w) => this.seatName(w.seat)).join('、');
    this.message = winners.length > 1
      ? `${names} 同时荣和（${winners.map((w) => w.result.han + '番').join('/')}）`
      : (winners[0].seat === this.me
        ? `你荣和了！${this.result.han} 番 ${this.result.fu} 符 · ${this.result.yaku.join('、')}`
        : `${names}荣和你打出的${tileName(tile)}（${this.result.han} 番）`);
    if (yanagiri) this.message += `${this.yanagiriText()}`;
    this.log.push({ type: 'multiron', winners: winners.map((w) => w.seat), from: fromSeat, tile });
  }

  /** 燕返的公告文案（UI 与日志共用） */
  yanagiriText() {
    if (!this.yanagiri) return '';
    return ` · 燕返：${this.seatName(this.yanagiriSeat)}的立直宣言牌被荣和，立直不成立，立直棒退回 1000 点`;
  }

  finishRonPaolite(seat, fromSeat, tile, result) {
    this.over = true;
    this.phase = 'over';
    this.finishedBy = 'ron';
    this.winner = seat;
    this.result = result;
    this.pendingClaims = null;
    const yanagiri = this.applyYanagiri();
    const honbaValue = this.playerCount === 3 ? 200 : 300;
    const honbaTotal = honbaValue * this.honba;
    if (result.paoSeat >= 0) {
      this.settlePao(seat, result.paoSeat, fromSeat, false, result.points + honbaTotal);
      this.players[seat].score += this.kyotaku * 1000;
      this.kyotaku = 0;
      this.message = `包牌！${this.seatName(result.paoSeat)}为${this.seatName(seat)}的大牌负责（${result.han} 番）`;
    } else {
      this.players[seat].score += result.points + honbaTotal + this.kyotaku * 1000;
      this.players[fromSeat].score -= result.points + honbaTotal;
      this.kyotaku = 0;
      this.message = seat === this.me
        ? `你荣和了！${result.han} 番 ${result.fu} 符 · ${result.yaku.join('、')}`
        : `${this.seatName(seat)}荣和你打出的${tileName(tile)}（${result.han} 番）`;
    }
    if (yanagiri) this.message += this.yanagiriText();
    this.log.push({ type: 'ron', seat, from: fromSeat, tile, result, pao: result.paoSeat });
  }

  finishRon(seat, fromSeat, tile, result, multiCount) {
    this.over = true;
    this.phase = 'over';
    this.finishedBy = 'ron';
    this.winner = seat;
    this.result = result;
    this.pendingClaims = null;
    const yanagiri = this.applyYanagiri();
    const honbaValue = this.playerCount === 3 ? 200 : 300;
    const honbaTotal = honbaValue * this.honba;
    this.players[seat].score += result.points + honbaTotal + this.kyotaku * 1000;
    this.players[fromSeat].score -= result.points + honbaTotal;
    this.kyotaku = 0;
    this.message = seat === this.me
      ? `你荣和了！${result.han} 番 ${result.fu} 符 · ${result.yaku.join('、')}`
      : `${this.seatName(seat)}荣和了你打出的${tileName(tile)}（${result.han} 番）`;
    if (yanagiri) this.message += this.yanagiriText();
    this.log.push({ type: 'ron', seat, from: fromSeat, tile, result });
  }

  /* ============ 流局 ============ */

  ryuukyoku(reason) {
    this.over = true;
    this.phase = 'over';
    this.finishedBy = 'ryuukyoku';
    this.pendingClaims = null;
    // 荒牌流局时优先判流局满贯
    if (reason === '荒牌流局') {
      const ng = this.checkNagashiMangan();
      if (ng >= 0) {
        // 满贯：庄家 12000 / 闲家 8000，三家分摊
        const isDealer = ng === this.dealer;
        const total = isDealer ? 12000 : 8000;
        const share = Math.floor(total / (this.playerCount - 1));
        this.players[ng].score += share * (this.playerCount - 1);
        for (let i = 0; i < this.playerCount; i++) {
          if (i !== ng) this.players[i].score -= share;
        }
        this.nagashiWinner = ng;
        this.message = `流局满贯：${this.seatName(ng)}（牌河全幺九且未被鸣）`;
        this.log.push({ type: 'nagashi', seat: ng });
        return;
      }
    }
    // 不听罚符
    const tenpai = [];
    for (let i = 0; i < this.playerCount; i++) {
      const c = this.counts(i);
      if (waitingTiles(c, this.players[i].melds.length).length > 0) tenpai.push(i);
    }
    let penaltyText = '';
    if (tenpai.length > 0 && tenpai.length < this.playerCount) {
      const total = this.playerCount === 3 ? 2000 : 3000;
      const pay = total / tenpai.length;
      for (const i of tenpai) this.players[i].score += pay;
      for (let i = 0; i < this.playerCount; i++) if (!tenpai.includes(i)) this.players[i].score -= total / (this.playerCount - tenpai.length);
      penaltyText = ` · 听牌罚符（${tenpai.map((i) => this.seatName(i)).join('、')}听牌）`;
    }
    this.message = `${reason}${penaltyText}`;
    this.log.push({ type: 'ryuukyoku', reason });
  }

  /** 四家立直 */
  checkSuuchaRiichi() {
    if (this.playerCount !== 4) return false;
    const allRiichi = this.players.every((p) => p.riichi);
    if (allRiichi) {
      this.ryuukyoku('四家立直');
      this.abortive = true;
      return true;
    }
    return false;
  }

  /** 四杠散了：第 4 杠由多人开出且未放铳（单人四杠是四杠子，不流局） */
  checkSuukaikan() {
    if (this.kanCount < 4) return false;
    if (this.playerCount < 4) return false;
    const owners = this.kanPlayers ? this.kanPlayers.size : 0;
    if (owners < 2) return false; // 同一家开 4 杠 → 四杠子，继续打
    this.ryuukyoku('四杠散了');
    this.abortive = true;
    return true;
  }

  /** 流局满贯：自己牌河全是幺九且未被鸣 */
  checkNagashiMangan() {
    for (let i = 0; i < this.playerCount; i++) {
      const p = this.players[i];
      if (!p.river.length) continue;
      const allYaochu = p.river.every((t) => {
        const x = this.norm(t);
        if (x >= 27) return true;
        const r = (x % 9) + 1;
        return r === 1 || r === 9;
      });
      if (allYaochu && !p.riverCalled) {
        return i;
      }
    }
    return -1;
  }

  /** 燕返：立直宣言牌被荣和 → 立直不成立，退还 1000 点 */
  /**
   * 燕返：立直宣言的那张牌被荣和。
   *
   * 立直是在「打出宣言牌」之后才成立的，所以宣言牌本身被荣和时立直不成立：
   * 立直棒（已放进供托的 1000 点）原样退回宣言者，和牌者只能拿到本场与牌型点数。
   * 返回是否真的发生了燕返。
   */
  applyYanagiri() {
    const y = this._yanagiriSeat;
    this._yanagiriSeat = -1;
    if (y === undefined || y === null || y < 0 || y >= this.playerCount) return false;
    const p = this.players[y];
    if (!p) return false;
    p.riichi = false;
    p.riichiDiscardPending = false;
    p.ippatsu = false;
    if (this.kyotaku > 0) {
      this.kyotaku -= 1;
      p.score += 1000;
    }
    this.yanagiri = true;
    this.yanagiriSeat = y;
    this.log.push({ type: 'yanagiri', seat: y });
    return true;
  }

  /** 四风连打：第一巡四家打出同一张风牌 */
  checkSufonRenda() {
    // 三麻没有四风连打（没有北家）
    if (this.playerCount !== 4) return false;
    if (this.turnCount > 4) return false;
    if (this.firstDiscards.length !== 4) return false;
    const fengs = this.firstDiscards.filter((t) => t >= 27 && t <= 30);
    if (fengs.length === 4 && fengs.every((t) => t === fengs[0])) {
      this.ryuukyoku('四风连打');
      return true;
    }
    return false;
  }

  /* ============ 鸣牌 ============ */

  /** 当前可进行的暗杠（手里 4 张同牌，自己回合） */
  getAvailableAnkan() {
    const me = this.players[this.me];
    if (this.over || this.turnSeat !== this.me || this.phase !== 'discard') return [];
    const c = this.counts(this.me);
    const out = [];
    for (let t = 0; t < 34; t++) {
      if (c[t] !== 4) continue;
      // 立直后：只能在不改变听牌型时暗杠
      if (me.riichi) {
        const before = this._waitsBefore(this.me);
        const after = this._waitsAfterAnkan(this.me, t);
        if (!this._sameWaits(before, after)) continue;
      }
      out.push({ action: 'ankan', label: '暗杠', tile: t });
    }
    return out;
  }

  /** 当前可进行的加杠（碰过的牌又摸到第 4 张） */
  getAvailableKakan() {
    const me = this.players[this.me];
    if (this.over || this.turnSeat !== this.me || this.phase !== 'discard') return [];
    const c = this.counts(this.me);
    const out = [];
    if (me.hand.length !== 14 - 3 * me.melds.length) return [];
    for (const m of me.melds) {
      if (m.type !== 'pon') continue;
      // 立直后不可加杠；张数/有无碰由规则模块统一判断
      if (me.riichi) continue;
      if (!kakanBlocker({ handSize: me.hand.length, meldCount: me.melds.length, count: c[m.tiles[0]], hasPon: true })) {
        out.push({ action: 'kakan', label: '加杠', tile: m.tiles[0] });
      }
    }
    return out;
  }

  /** 立直时的听牌集合 */
  _waitsBefore(seat) {
    const p = this.players[seat];
    const c = this.counts(seat);
    if (p.hand.length !== 13 - 3 * p.melds.length) {
      // 14 张：逐张试打取并集
      const set = new Set();
      for (let t = 0; t < 34; t++) {
        if (!c[t]) continue;
        const cc = c.slice();
        cc[t] -= 1;
        for (const w of waitingTiles(cc, p.melds.length)) set.add(w);
      }
      return set;
    }
    return new Set(waitingTiles(c, p.melds.length));
  }

  /** 暗杠某张后的听牌集合 */
  _waitsAfterAnkan(seat, tile) {
    const p = this.players[seat];
    const c = this.counts(seat);
    if (c[tile] < 4) return new Set();
    c[tile] -= 4;
    const mc = p.melds.length + 1;
    // 暗杠后摸岭上牌再打一张，这里近似为：暗杠后手牌 13-3mc 张，求听牌
    const need = 13 - 3 * mc;
    const total = c.reduce((a, b) => a + b, 0);
    if (total !== need) {
      // 补一张虚拟牌再打，取并集
      const set = new Set();
      for (let t = 0; t < 34; t++) {
        if (c[t] >= 4) continue;
        const cc = c.slice();
        cc[t] += 1;
        for (let d = 0; d < 34; d++) {
          if (!cc[d]) continue;
          const c2 = cc.slice();
          c2[d] -= 1;
          for (const w of waitingTiles(c2, mc)) set.add(w);
        }
      }
      return set;
    }
    return new Set(waitingTiles(c, mc));
  }

  _sameWaits(a, b) {
    return sameWaits(a, b);
  }

  /** 执行暗杠 */
  doAnkan(tile) {
    const me = this.players[this.me];
    const t = this.norm(tile);
    if (this.over || this.turnSeat !== this.me) return false;
    if (this.phase !== 'discard' && this.phase !== 'north') return false;
    const c = this.counts(this.me);
    // 张数 / 四张 / 立直后听牌型不变（规则细节见 rules/kan.js）
    let waitsUnchanged = true;
    if (me.riichi) waitsUnchanged = this._sameWaits(this._waitsBefore(this.me), this._waitsAfterAnkan(this.me, t));
    const reason = ankanBlocker({
      handSize: me.hand.length,
      meldCount: me.melds.length,
      count: c[t],
      riichi: me.riichi,
      waitsUnchanged,
    });
    if (reason) {
      this.message = reason;
      return false;
    }
    for (let i = 0; i < 4; i++) this._takeFromHand(this.me, t);
    me.melds.push({ type: 'ankan', tiles: [t, t, t, t] });
    this.kanCount += 1;
    this.callCount += 1;
    this.kanPlayers = this.kanPlayers || new Set();
    this.kanPlayers.add(this.me);
    this.flipKanDora();
    this.breakIppatsu();
    this.eventLog.push({ type: 'ankan', seat: this.me, tile: t });
    if (this.checkSuukaikan()) return true;
    this.phase = 'draw';
    this.pendingClaims = null;
    this.rinshanFlag = true;
    this.message = '你暗杠了，补摸一张（岭上）';
    this.scheduleDraw(true);
    return true;
  }

  /** 找到手牌里代表 t 的实际那张（可能是有赤牌标记的） */
  _realTile(t) {
    const me = this.players[this.me];
    const found = me.hand.find((x) => this.norm(x) === t);
    return found !== undefined ? found : t;
  }

  /** 执行加杠（可能被抢杠） */
  doKakan(tile) {
    const me = this.players[this.me];
    const t = this.norm(tile);
    if (this.over || this.turnSeat !== this.me) return false;
    if (this.phase !== 'discard' && this.phase !== 'north') return false;
    const meld = me.melds.find((m) => m.type === 'pon' && m.tiles[0] === t);
    const ck = this.counts(this.me);
    const kReason = kakanBlocker({
      handSize: me.hand.length,
      meldCount: me.melds.length,
      count: ck[t],
      hasPon: !!meld,
    });
    if (kReason) {
      this.message = kReason;
      return false;
    }
    const realTile = this._realTile(t);
    const idx = me.hand.indexOf(realTile);
    if (idx < 0) return false;

    // 抢杠：先把加杠的这张放进牌河并立起 chankan 标记，再判别人能不能荣
    this.chankanFlag = true;
    me.hand.splice(idx, 1);
    const winners = [];
    for (let i = 0; i < this.playerCount; i++) {
      if (i === this.me) continue;
      const r = this.checkWin(i, t, false);
      if (r && r.ok) winners.push({ seat: i, result: r });
    }
    if (winners.length) {
      // 抢杠成立：加杠不成立，按荣和清算
      winners.sort((a, b) => ((a.seat - this.me + this.playerCount) % this.playerCount) - ((b.seat - this.me + this.playerCount) % this.playerCount));
      const w = winners[0];
      this.over = true;
      this.phase = 'over';
      this.finishedBy = 'chankan';
      this.winner = w.seat;
      this.result = w.result;
      this.pendingClaims = null;
      const honbaValue = this.playerCount === 3 ? 200 : 300;
      this.players[w.seat].score += w.result.points + honbaValue * this.honba + this.kyotaku * 1000;
      this.players[this.me].score -= w.result.points + honbaValue * this.honba;
      this.kyotaku = 0;
      this.message = `抢杠！${this.seatName(w.seat)}荣和了你的加杠（${w.result.han} 番）`;
      this.log.push({ type: 'chankan', seat: w.seat, from: this.me, tile: t });
      return true;
    }
    // 没人抢杠 → 加杠成立
    this.chankanFlag = false;
    meld.type = 'kakan';
    meld.tiles.push(t);
    this.kanCount += 1;
    this.callCount += 1;
    this.kanPlayers = this.kanPlayers || new Set();
    this.kanPlayers.add(this.me);
    this.flipKanDora();
    this.breakIppatsu();
    this.eventLog.push({ type: 'kakan', seat: this.me, tile: t });
    if (this.checkSuukaikan()) return true;
    this.phase = 'draw';
    this.rinshanFlag = true;
    this.message = '你加杠了，补摸一张（岭上）';
    this.scheduleDraw(true);
    return true;
  }

  /** 某家对 tile 的鸣牌选项（不含「过」）；没有可鸣时返回 null */
  findClaimOptions(seat, tile, fromSeat) {
    const p = this.players[seat];
    if (!p) return null;
    if (p.riichi) return null; // 立直后不能鸣牌
    if (fromSeat === seat) return null; // 自己打的牌不能鸣
    if (this.over) return null;
    // 只有「等摸的 13-3m 张」才能鸣（刚摸完还没打牌的人不能鸣别人的牌）
    if (p.hand.length !== 13 - 3 * p.melds.length) return null;
    // 海底牌不可鸣（牌山已摸完时打出的牌）
    if (this.wall.length === 0) return null;
    // 已经四组副露就不能再鸣
    if (p.melds.length >= 4) return null;
    const tile34 = this.norm(tile);
    const c = this.counts(seat);
    const opts = [];
    // 碰
    const cnt = c[tile34] || 0;
    if (cnt >= 2) {
      opts.push({ action: 'pon', label: '碰', tile: tile34 });
      if (cnt >= 3) opts.push({ action: 'kan', label: '杠', tile: tile34 });
    }
    // 吃：只能吃上家，且三人麻将不能吃
    const isKamicha = this.playerCount === 4 && (fromSeat + 1) % this.playerCount === seat;
    if (isKamicha && tile34 < 27) {
      for (const combo of chiCombos(tile34, c)) opts.push({ action: 'chi', label: '吃', tile: tile34, combo });
    }
    return opts.length ? opts : null;
  }

  /** 玩家（this.me）的可鸣选项，带「过」 */
  findClaims(tile, fromSeat) {
    if (this.over || (this.phase !== 'discard' && this.phase !== 'draw')) return null;
    const opts = this.findClaimOptions(this.me, tile, fromSeat);
    if (!opts) return null;
    return { fromSeat, tile: this.norm(tile), options: [...opts, { action: 'pass', label: '过' }] };
  }

  /**
   * 从手牌里按归一化牌值移除一张（赤 5 优先移除赤的那张）。
   * 手牌存的是原始索引（含 34/35/36），鸣牌拿到的是归一化索引，直接 indexOf 会删错牌。
   */
  _takeFromHand(seat, tile34) {
    const hand = this.players[seat].hand;
    let idx = hand.findIndex((t) => t >= 34 && this.norm(t) === tile34);
    if (idx < 0) idx = hand.indexOf(tile34);
    if (idx < 0) return false;
    hand.splice(idx, 1);
    return true;
  }

  doClaim(option) {
    if (this.over || !this.pendingClaims || !option) return false;
    const me = this.players[this.me];
    const fromSeat = this.pendingClaims.fromSeat;
    const { tile } = this.pendingClaims;

    // 荣和 / 见逃
    if (this.pendingClaims.kind === 'ron') {
      const pr = this._pendingRon;
      this._pendingRon = null;
      this.pendingClaims = null;
      if (option.action === 'ron' && pr) {
        this.finishMultiRon(pr.winners, pr.fromSeat, pr.tile);
        return true;
      }
      // 见逃：同巡振听，立直中还要记「立直振听」（本局内不能再荣和这张）
      me.sameTurnMissed = tile;
      if (me.riichi && !me.riichiMissed.includes(tile)) me.riichiMissed.push(tile);
      // 还有别的赢家（AI）就照常结算，否则这张牌继续走鸣牌 / 下一家
      const others = pr ? pr.winners.filter((w) => w.seat !== this.me) : [];
      if (others.length) {
        this.finishMultiRon(others, pr.fromSeat, pr.tile);
        return true;
      }
      // 回到「这张牌还没被响应」的状态，继续走鸣牌 / 下一家
      this.phase = 'discard';
      return this._afterDiscard(fromSeat, tile);
    }

    if (option.action === 'pass') {
      // 见逃可荣和的牌 → 同巡振听（不是清除！）
      me.sameTurnMissed = tile;
      this.pendingClaims = null;
      // 玩家过：把机会让给已经决定要鸣的 AI
      if (this._runNextAiClaim()) return true;
      this.nextTurn();
      return true;
    }
    const ok = this._applyClaim(this.me, fromSeat, tile, option);
    if (!ok) return false;
    this.pendingClaims = null;
    this.aiClaims = [];
    if (this.phase === 'discard' && !this.over) {
      this.message = option.action === 'chi' ? '你吃了，请打出一张'
        : option.action === 'pon' ? '你碰了，请打出一张' : this.message;
    }
    return true;
  }

  /** 真正执行一次鸣牌（玩家与 AI 共用） */
  _applyClaim(seat, fromSeat, tile, option) {
    const p = this.players[seat];
    if (!p || this.over) return false;
    const t = this.norm(tile);
    if (option.action === 'pon') {
      if (!this._takeFromHand(seat, t) || !this._takeFromHand(seat, t)) return false;
      p.melds.push({ type: 'pon', tiles: [t, t, t], fromSeat });
      this.players[fromSeat].river.pop();
      this.kuikaeForbidden = [t];
      this.kuikaeSeat = seat;
      this.callCount += 1;
      this.eventLog.push({ type: 'pon', seat, tile: t });
      this.breakIppatsu();
      this._enterDiscard(seat);
      return true;
    }
    if (option.action === 'kan') {
      for (let i = 0; i < 3; i++) {
        if (!this._takeFromHand(seat, t)) return false;
      }
      p.melds.push({ type: 'minkan', tiles: [t, t, t, t], fromSeat });
      this.players[fromSeat].river.pop();
      this.kanCount += 1;
      this.kanPlayers = this.kanPlayers || new Set();
      this.kanPlayers.add(seat);
      this.callCount += 1;
      this.kuikaeForbidden = null;
      this.kuikaeSeat = -1;
      this.flipKanDora();
      this.eventLog.push({ type: 'kan', seat, tile: t });
      this.breakIppatsu();
      this.pendingClaims = null;
      this.aiClaims = [];
      if (this.checkSuukaikan()) return true;
      this.turnSeat = seat;
      this.phase = 'draw';
      this.rinshanFlag = true;
      this.message = `${this.seatName(seat)}杠了${tileName(t)}，补摸一张（岭上）`;
      this.scheduleDraw(true);
      return true;
    }
    if (option.action === 'chi') {
      const suit = Math.floor(t / 9);
      const used = [];
      for (const r of option.combo || []) {
        if (r === null) continue;
        const x = suit * 9 + r - 1;
        if (!this._takeFromHand(seat, x)) {
          // 手牌被消耗掉（理论上不会），把已拿的还回去并失败
          for (const u of used) this.players[seat].hand.push(u);
          return false;
        }
        used.push(x);
      }
      const meldTiles = [t, ...used].sort((a, b) => a - b);
      if (meldTiles.length !== 3) {
        for (const u of used) this.players[seat].hand.push(u);
        return false;
      }
      p.melds.push({ type: 'chi', tiles: meldTiles, fromSeat });
      // 食替禁止：
      //   现物替 —— 不能马上打出刚吃进的那张；
      //   筋替   —— 只有「吃进来的牌在组合的一端」时才有第二种禁法：
      //             吃低端（如 2m3m 吃 1m）不能打 4m；吃高端（如 4m5m 吃 6m）不能打 3m。
      //             嵌张（如 1m3m 吃 2m）只禁 2m，不该连 4m 一起禁。
      this.kuikaeForbidden = kuikaeForbidden(t, used);
      this.kuikaeSeat = seat;
      this.players[fromSeat].river.pop();
      this.callCount += 1;
      this.eventLog.push({ type: 'chi', seat, tile: t });
      this.breakIppatsu();
      this._enterDiscard(seat);
      return true;
    }
    return false;
  }

  /** 鸣牌后轮到该家打牌 */
  _enterDiscard(seat) {
    this.turnSeat = seat;
    this.phase = 'discard';
    this.pendingClaims = null;
    this.aiClaims = [];
    this.rinshanFlag = false;
    this.turnCount += 1;
    this.message = seat === this.me ? '你鸣牌了，请打出一张' : `${this.seatName(seat)}鸣牌了`;
    this._check('enterDiscard');
  }

  /**
   * AI 是否要鸣这张牌。返回要执行的 option，不鸣返回 null。
   *
   * 只做「有收益且不会无役」的鸣牌：
   *   - 向听必须变好（且原来在 1~2 向听之间）；
   *   - 必须有役的路线：役牌（三元 / 场风 / 自风）刻子，或食断（全部中张）。
   * 这样 AI 不会为了凑面子把牌做成无役。
   */
  aiPickClaim(seat, tile, fromSeat, options) {
    const p = this.players[seat];
    if (!p || p.riichi) return null;
    const t = this.norm(tile);
    const c = this.counts(seat);
    const before = shanten(c, p.melds.length);
    if (before <= 0 || before > 2) return null; // 已经听牌就别拆门清，太远也不值得
    const yakuhai = t >= 31 || t === 27 + this.roundWind || t === this.seatWind(seat);
    const simple = (x) => x < 27 && (x % 9) + 1 !== 1 && (x % 9) + 1 !== 9;
    const tanyaoRoute = !!this.rules.kuitan
      && simple(t)
      && p.hand.every((x) => simple(this.norm(x)))
      && p.melds.every((m) => m.tiles.every((x) => simple(this.norm(x))));
    if (!yakuhai && !tanyaoRoute) return null;
    for (const action of ['kan', 'pon', 'chi']) {
      const opt = options.find((o) => o.action === action);
      if (!opt) continue;
      if (this._claimShanten(seat, t, opt) >= before) continue;
      // 吃的组合也必须全是中张，否则断幺九路线断了
      if (action === 'chi' && tanyaoRoute) {
        const ok = (opt.combo || []).every((r) => r !== 1 && r !== 9);
        if (!ok) continue;
      }
      return opt;
    }
    return null;
  }

  /** 鸣牌后的向听数（不合法返回 99） */
  _claimShanten(seat, tile, option) {
    const p = this.players[seat];
    const c = this.counts(seat);
    const t = this.norm(tile);
    if (option.action === 'pon') {
      if (c[t] < 2) return 99;
      c[t] -= 2;
    } else if (option.action === 'kan') {
      if (c[t] < 3) return 99;
      c[t] -= 3;
    } else if (option.action === 'chi') {
      const suit = Math.floor(t / 9);
      for (const r of option.combo || []) {
        const x = suit * 9 + r - 1;
        if (c[x] < 1) return 99;
        c[x] -= 1;
      }
    } else {
      return 99;
    }
    // 鸣牌后手里是 14-3*mc 张（还要打一张），而 shanten 期望 13-3*mc，
    // 所以对多出来的那张牌逐个试打，取最小值。
    const mc = p.melds.length + 1;
    const base = 13 - 3 * mc;
    const total = c.reduce((a, b) => a + b, 0);
    if (total === base) return shanten(c, mc);
    if (total !== base + 1) return 99;
    let best = 99;
    for (let i = 0; i < 34; i++) {
      if (!c[i]) continue;
      c[i] -= 1;
      const s = shanten(c, mc);
      c[i] += 1;
      if (s < best) best = s;
    }
    return best;
  }

  /** 执行 AI 鸣牌队列里的第一个；返回是否还有事要做 */
  _runNextAiClaim() {
    const list = this.aiClaims || [];
    if (!list.length) return false;
    if (this.over) return false;
    const claim = list.shift();
    // 鸣牌本身立即生效（和玩家鸣牌一样是确定的状态变化），只有「鸣完再打牌」需要节奏
    const ok = this._applyClaim(claim.seat, claim.fromSeat, claim.tile, claim.option);
    if (!ok) {
      this.nextTurn();
      return true;
    }
    if (this.phase === 'discard') {
      if (this.sync) this.aiDiscard(claim.seat);
      else {
        this._later(() => {
          if (!this.over && this.phase === 'discard' && this.turnSeat === claim.seat) this.aiDiscard(claim.seat);
        }, this.aiDelay);
      }
    }
    return true;
  }

  breakIppatsu() {
    for (const p of this.players) p.ippatsu = false;
  }

  flipKanDora() {
    // deadWall 布局：[0]=表宝牌指示牌 [1]=里宝牌指示牌 [2..9]=4 组杠宝牌指示牌
    // （岭上牌池已经从尾部 splice 出去了，所以这里用 idx*2 而不是 idx*2+2）
    const idx = this.doraIndicators.length; // 1..4
    if (idx < 5 && this.deadWall[idx * 2] !== undefined) {
      this.doraIndicators.push(this.deadWall[idx * 2]);
      this.uraIndicators.push(this.deadWall[idx * 2 + 1]);
    }
  }

  scheduleDraw(rinshan = false) {
    const fn = () => (rinshan ? this.drawRinshan() : this.draw());
    if (this.sync) fn();
    else this._later(fn, this.aiDelay);
  }

  doNorth() {
    if (this.over) return false;
    if (this.playerCount !== 3) return false;
    if (this.turnSeat !== this.me) return false;
    if (this.phase !== 'north' && this.phase !== 'discard') return false;
    const me = this.players[this.me];
    const idx = me.hand.indexOf(30);
    if (idx < 0) return false;
    me.hand.splice(idx, 1);
    me.northCount = (me.northCount || 0) + 1;
    this.callCount += 1;
    this.eventLog.push({ type: 'north', seat: this.me });
    // 拔北视为近似鸣牌：破坏一发
    this.breakIppatsu();
    this.phase = 'draw';
    this.pendingClaims = null;
    this.message = `已拔北（${me.northCount} 张），补摸一张`;
    // 拔北与杠一样从岭上牌池补摸，不能从活牌山摸
    this.scheduleDraw(true);
    return true;
  }

  /* ============ 回合推进 ============ */

  nextTurn() {
    if (this.over) return;
    this.mapIppatsu();
    this.firstRound = false;
    this.rinshanFlag = false;
    this.turnSeat = (this.turnSeat + 1) % this.playerCount;
    this.phase = 'draw';
    this.draw();
  }

  mapIppatsu() {
    // 一发的失效改由 draw() 按自己摸牌次数判定，这里只兜底清理已结束的立直标记
    for (const p of this.players) {
      if (!p.riichi) p.ippatsu = false;
    }
  }

  /* ============ AI ============ */

  aiPickDiscard(seat) {
    const p = this.players[seat];
    const c = this.counts(seat);
    const mc = p.melds.length;
    const sh = shanten(c, mc);

    // 押引：威胁 + 价值 + 巡目 + 点况 → push / guard / fold
    const threatSeats = this.players.map((x, i) => (i !== seat && x.riichi ? i : -1)).filter((i) => i >= 0);
    const openThreats = this.players.filter((x, i) => i !== seat && !x.riichi && x.melds.length >= 2).length;
    const turnNo = Math.floor(this.turnCount / this.playerCount) + 1;
    const topScore = Math.max(...this.players.map((x) => x.score));
    const info = pushFold({
      shanten: sh,
      threats: threatSeats.length,
      openThreats,
      turn: turnNo,
      wallLeft: this.wall.length,
      isDealer: seat === this.dealer,
      scoreDiff: p.score - topScore,
    });
    this.lastAiNote = { seat, action: info.action, reason: info.reason };

    if (threatSeats.length && info.action !== 'push') {
      // 弃和 / 守备：只在「立直者牌河里已经现过」的牌里挑，其次字牌、筋
      const river = this.players[threatSeats[0]].river;
      const candidates = [...new Set(p.hand)].filter((t) => p.hand.includes(t));
      const scored = candidates
        .map((t) => ({ t, rank: safetyRank(this.norm(t), river) }))
        .sort((a, b) => a.rank - b.rank);
      // 守备时如果已经听牌，尽量选「打了还保持听牌」的那张
      if (info.action === 'guard' && sh === 0 && mc === 0) {
        for (const s of scored) {
          const cc = c.slice();
          cc[this.norm(s.t)] -= 1;
          if (this._waitsOf(cc).size > 0) return s.t;
        }
      }
      if (scored.length) return scored[0].t;
    }

    if (p.hand.length === 14 - 3 * mc) {
      const res = analyze(c, mc);
      if (res) {
        const target = res.rows[0].discard;
        // 分析结果是归一化索引，手牌可能存赤牌(34/35/36)，需要映射回实际那张
        const real = p.hand.find((t) => this.norm(t) === target);
        if (real !== undefined) return real;
      }
    }
    return p.hand[0];
  }

  /** 13 张手牌的听牌集合（不含副露） */
  _waitsOf(counts13) {
    const out = new Set();
    for (let t = 0; t < 34; t++) {
      if (counts13[t] >= 4) continue;
      counts13[t] += 1;
      if (shanten(counts13, 0) === -1) out.add(t);
      counts13[t] -= 1;
    }
    return out;
  }

  aiDiscard(seat) {
    if (this.over || seat !== this.turnSeat) return;
    const p = this.players[seat];
    // 打牌前决定是否立直（此时手牌 14 张），只有宣言牌能保持听牌才立直
    const tile = this.aiPickDiscard(seat);
    const declared = this.aiShouldRiichi(seat) && this._keepsTenpai(seat, tile) && this.declareRiichi(seat);
    if (this.discard(seat, tile)) return;
    // 兜底：首选牌打不出去（食替/立直锁牌等）时，找一张能打出去的
    const tried = new Set([tile]);
    for (const t of [...p.hand]) {
      if (tried.has(t)) continue;
      tried.add(t);
      if (declared && !this._keepsTenpai(seat, t)) continue;
      if (this.discard(seat, t)) return;
    }
    // 实在打不出去也要把回合推进下去，避免 AI 定时器链断掉
    this.message = `${this.seatName(seat)}无法打牌（手牌 ${p.hand.length} 张）`;
    this.nextTurn();
  }

  /** 打掉 tile 之后是否仍听牌（立直宣言牌与摸切的合法性检查都靠它） */
  _keepsTenpai(seat, tile) {
    const p = this.players[seat];
    const c = this.counts(seat);
    const t34 = this.norm(tile);
    if (!c[t34]) return false;
    c[t34] -= 1;
    if (c.reduce((a, b) => a + b, 0) !== 13 - 3 * p.melds.length) return false;
    return waitingTiles(c, p.melds.length).length > 0;
  }

  /* ============ 工具 ============ */

  /**
   * 定时推进：定时器里的异常不会冒到 UI（以前一次异常就会让整局静默卡死），
   * 这里统一兜住并把错误写进 message。
   */
  _later(fn, ms) {
    setTimeout(() => {
      try {
        fn();
      } catch (e) {
        this.message = `内部错误：${e && e.message ? e.message : e}`;
        if (typeof console !== 'undefined') console.error(e);
      }
    }, ms);
  }

  /** 归一化赤牌：34→4(5万) 35→13(5筒) 36→22(5索) */
  norm(t) {
    if (t === RED_5M) return 4;
    if (t === RED_5P) return 13;
    if (t === RED_5S) return 22;
    return t;
  }

  counts(seat) {
    const c = new Array(34).fill(0);
    for (const t of this.players[seat].hand) {
      const x = this.norm(t);
      c[x] += 1;
    }
    return c;
  }

  /**
   * 九种九牌判定：第一次摸牌后、打牌前，幺九牌种数 ≥ 9 且此前无任何吃碰杠拔北。
   */
  canKyuushuKyuuhai(seat) {
    const p = this.players[seat];
    if (p.kansaiUsed) return false;
    // 必须是自己第一次摸牌（手牌 14 张，且本局还没打过牌）
    if (p.hand.length !== 14 - 3 * p.melds.length) return false;
    if (p.melds.some((m) => m)) return false;
    if (p.discardCount && p.discardCount > 0) return false;
    if (p.northCount && p.northCount > 0) return false; // 拔北算鸣牌
    // 幺九牌种数
    const types = new Set();
    for (const t of p.hand) {
      const x = this.norm(t);
      const isHonor = x >= 27;
      const rank = (x % 9) + 1;
      const isTerminal = x < 27 && (rank === 1 || rank === 9);
      if (isHonor || isTerminal) types.add(x);
    }
    return types.size >= 9;
  }

  /** 宣告九种九牌（途中流局，连庄） */
  declareKyuushuKyuuhai(seat) {
    if (!this.canKyuushuKyuuhai(seat)) return false;
    this.ryuukyoku('九种九牌');
    this.abortive = true;
    return true;
  }

  /**
   * 包牌判定：大三元 / 大四喜。
   * 返回包牌者座位（无包牌返回 -1）。
   */
  findPao(seat, yakuNames) {
    const hasDaisangen = yakuNames.some((n) => n.includes('大三元'));
    const hasDaisuushii = yakuNames.some((n) => n.includes('大四喜'));
    if (!hasDaisangen && !hasDaisuushii) return -1;
    const p = this.players[seat];
    // 找出构成该役的刻子，看哪一个来自别家的牌（明刻/大明杠）
    const targets = hasDaisangen ? [31, 32, 33] : [27, 28, 29, 30];
    let paoSeat = -1;
    for (const m of p.melds) {
      if (!m.tiles || !m.tiles.length) continue;
      const t = this.norm(m.tiles[0]);
      if (!targets.includes(t)) continue;
      if (m.fromSeat !== undefined && m.fromSeat !== null && m.fromSeat !== seat) {
        // 记录最后一个来自别家的关键刻子
        paoSeat = m.fromSeat;
      }
    }
    return paoSeat;
  }

  /**
   * 包牌结算（雀魂口径）：
   *   自摸 = 包牌者付该役满全额
   *   荣和 = 包牌者与放铳者折半
   */
  settlePao(winner, paoSeat, fromSeat, isTsumo, yakumanPoints) {
    if (paoSeat < 0 || paoSeat >= this.playerCount) return;
    if (isTsumo) {
      this.players[paoSeat].score -= yakumanPoints;
      this.players[winner].score += yakumanPoints;
    } else {
      const half = Math.floor(yakumanPoints / 2);
      this.players[paoSeat].score -= half;
      this.players[fromSeat].score -= yakumanPoints - half;
      this.players[winner].score += yakumanPoints;
    }
    this.paoApplied = true;
  }

  /** 宝牌换算（三麻特例：1m 的宝牌是 9m） */
  doraOf(indicator) {
    const i = this.norm(indicator);
    if (this.playerCount === 3 && i === 0) return 8; // 1m → 9m
    return doraFromIndicator(i);
  }

  seatName(seat) {
    if (seat === this.me) return '你';
    const names = this.playerCount === 3 ? ['东', '南', '西'] : ['东', '南', '西', '北'];
    return names[(seat - this.dealer + this.playerCount) % this.playerCount] + '家';
  }

  /** 局结束后进入下一局 */
  nextRound() {
    // 途中流局（四风连打 / 九种九牌 / 四家立直 / 四杠散了）庄家连庄
    const abortive = this.finishedBy === 'ryuukyoku' && this.abortive;
    const dealerWon = (this.finishedBy === 'tsumo' || this.finishedBy === 'ron'
      || this.finishedBy === 'chankan') && this.winner === this.dealer;
    const dealerTenpai = this.finishedBy === 'ryuukyoku' && this.isTenpai(this.dealer);
    if (abortive || dealerWon || dealerTenpai) {
      this.honba += 1;
      // 八连庄：庄家连续和牌 8 次（听牌连庄不算）
      if (dealerWon) this.renchanCount = (this.renchanCount || 0) + 1;
    } else {
      this.honba = 0;
      this.renchanCount = 0;
      this.dealer = (this.dealer + 1) % this.playerCount;
      this.roundNumber += 1;
      if (this.roundNumber >= this.playerCount) {
        this.roundNumber = 0;
        this.roundWind += 1;
      }
    }
    // 击飞：有人点数为负
    if (this.players.some((p) => p.score < 0)) {
      this.over = true;
      this.finishedBy = 'end';
      this.message = '有人被击飞，终局';
      return false;
    }
    // 八连庄：庄家连续和牌 8 次 → 终局
    if ((this.renchanCount || 0) >= 8) {
      this.over = true;
      this.finishedBy = 'end';
      this.message = '八连庄，终局';
      return false;
    }
    // 西入（延长战）：半庄打完南场后，若没人达到返点就继续打西场
    if (!this.tonpuu && this.roundWind === 2 && !this.extendMode) {
      const returnPoint = this.playerCount === 3 ? 40000 : 30000;
      if (!this.players.some((p) => p.score >= returnPoint)) {
        this.extendMode = true;
        this.message = `西入：南场结束无人达到 ${returnPoint} 点，进入西场`;
      }
    }
    const maxWind = this.extendMode ? 3 : (this.tonpuu ? 1 : 2);
    if (this.roundWind >= maxWind) {
      this.over = true;
      this.finishedBy = 'end';
      this.message = '终局';
      return false;
    }
    this.startKyoku();
    return true;
  }

  /**
   * 最终顺位与点数结算。
   *
   * 计算方式（雀魂口径）：
   *   最终得分 = (持有点 - 返点) / 1000 + 顺位马
   * 四麻：返点 30000，顺位马 +15 / +5 / -5 / -15
   * 三麻：返点 40000，顺位马 +15 / +5 / -15
   * 同点时按离庄家远的先（座次顺序）排名。
   */
  standings() {
    const returnPoint = this.playerCount === 3 ? 40000 : 30000;
    const uma = this.playerCount === 3 ? [15, 5, -15] : [15, 5, -5, -15];
    const list = this.players.map((p, seat) => ({ seat, score: p.score, name: this.seatName(seat) }));
    list.sort((a, b) => b.score - a.score || a.seat - b.seat);
    list.forEach((x, i) => {
      x.rank = i + 1;
      x.uma = uma[i];
      // 千点单位，(持有点 - 返点) / 1000 + 顺位马
      x.pt = Math.round(((x.score - returnPoint) / 1000 + x.uma) * 10) / 10;
    });
    return list;
  }

  /** 是否听牌（手牌 13-3m 或 14-3m 都能判断） */
  isTenpai(seat) {
    const p = this.players[seat];
    const c = this.counts(seat);
    const base = 13 - 3 * p.melds.length;
    if (p.hand.length === base) return waitingTiles(c, p.melds.length).length > 0;
    if (p.hand.length === base + 1) {
      // 14 张：只要存在一种打法能保持听牌就算听牌
      for (let t = 0; t < 34; t++) {
        if (!c[t]) continue;
        const cc = c.slice();
        cc[t] -= 1;
        if (waitingTiles(cc, p.melds.length).length > 0) return true;
      }
      return false;
    }
    return false;
  }
}
