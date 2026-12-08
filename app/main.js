import { analyze, explainBest, explainMistake, summarizeMistakes, tileName, parseHand, handToString } from "./coach.js";
import { generateQuestion, questionOptions } from './quiz.js';
import { parseEvents, extractDecisions, findMistakes } from './replay.js';
import { rankDefense, decideBetaori, pickBetaoriDiscard } from './defense.js';
import { ukeireEngine, getEngine, DEFAULT_ENGINE } from './engines.js';
import { generateScoreQuestion, scoreOptions } from './scoreQuiz.js';
import { generateMeldQuestion, evaluateMeld, explainMeld } from './meld.js';
import { withValue } from './value.js';
import { scoreDiscard, scoreDefense, scoreScoreQuiz, scoreTenpai, scoreRiichi, TIER_TEXT } from './scoring.js';
import { LESSONS, LEVELS, lessonById, levelById } from './lessons.js';
import { EfficiencyRun } from './efficiency.js';
import { generateValueQuestion } from './valueQuiz.js';
import { generateMeldedQuestion } from './meldedAttack.js';
import { SimGame } from './sim.js';
import { sfxCorrect, sfxWrong, sfxTile, sfxDraw, sfxCall, sfxRiichi, sfxWin, setSfxEnabled } from './sfx.js';
import { evaluateTenpai } from './tenpai.js';
import { decideRiichi } from './riichi.js';
import { evaluateSituation, randomSituation, describeSituation } from './situation.js';
import { rankOf, HONOR_START, suitOf } from './engine/tiles.js';

const $ = (id) => document.getElementById(id);
// 告诉 index.html 里的兜底脚本：模块已经跑起来了，不用显示「启动失败」提示
document.documentElement.dataset.booted = '1';
const SUIT_LABEL = ['万', '筒', '索'];
const HONOR_LABEL = ['东', '南', '西', '北', '白', '发', '中'];

const state = {
  question: null,
  answered: false,
  history: [],
  picked: null,
};

/* ---------- 渲染 ---------- */

/** 赤 5 的别名索引 → 普通 5（仓库里只有 00-33 的牌图，赤牌靠描边区分） */
const AKA_TO_NORMAL = { 34: 4, 35: 13, 36: 22 };

/** 牌面图片元素（0-33 对应 tiles/XX.png，34-36 为赤 5，统一取普通 5 的图） */
function tileImg(idx, opts = {}) {
  const isAka = idx === 34 || idx === 35 || idx === 36;
  const face = isAka ? AKA_TO_NORMAL[idx] : idx;
  const img = document.createElement('img');
  img.className = 'tile-img' + (opts.small ? ' small' : '') + (opts.pick ? ' pick' : '') + (isAka ? ' aka' : '');
  img.src = `./tiles/${String(face).padStart(2, '0')}.png`;
  img.alt = tileName(face) + (isAka ? '（赤）' : '');
  img.draggable = false;
  return img;
}

/** 牌图 HTML 片段（用于插入字符串模板） */
function tileHtml(idx, size = 'inline') {
  const isAka = idx === 34 || idx === 35 || idx === 36;
  const face = isAka ? AKA_TO_NORMAL[idx] : idx;
  const cls = 'tile-img' + (size === 'small' ? ' small inline' : ' inline') + (isAka ? ' aka' : '');
  const alt = tileName(face) + (isAka ? '（赤）' : '');
  return `<img class="${cls}" src="./tiles/${String(face).padStart(2, '0')}.png" alt="${alt}" draggable="false">`;
}

/** 把文本里的 __索引__ 替换成牌图 */
function renderTileMarkup(text) {
  return String(text).replace(/__(\d+)__/g, (_, n) => tileHtml(Number(n)));
}

/** 一串牌索引 → 牌图 HTML */
function tilesHtml(arr, size = 'inline') {
  return arr.map((t) => tileHtml(t, size)).join('');
}

/** 兼容旧调用：统一返回图片牌 */
function tileEl(idx, opts = {}) {
  return tileImg(idx, opts);
}

/** 显示场风 / 自风 / 宝牌 */
function renderGameInfo(q) {
  const box = $('gameInfo');
  if (!box) return;
  if (!q || !q.doraTiles) {
    box.innerHTML = '';
    return;
  }
  const doraHtml = tilesHtml(q.doraTiles, 'inline');
  const indHtml = tileHtml(q.doraIndicator, 'inline');
  let situationHtml = '';
  if (q.situation) {
    const sit = evaluateSituation(q.situation);
    situationHtml = `<span>${describeSituation(q.situation)}</span><span style="color:var(--accent)">${sit.name}</span>`;
  }
  box.innerHTML = `<span>场风 ${q.roundWind != null ? tileName(q.roundWind) : '东'}</span><span>自风 ${q.seatName || '?'}</span><span>宝牌指示 ${indHtml} → 宝牌 ${doraHtml}</span>${situationHtml}`;
}

function renderHand(counts) {
  const box = $('hand');
  box.innerHTML = '';
  const order = [];
  for (let i = 0; i < 34; i++) for (let k = 0; k < counts[i]; k++) order.push(i);
  let prevSuit = -1;
  for (const idx of order) {
    const s = suitOf(idx);
    const el = tileImg(idx);
    // 万 / 筒 / 索 / 字 之间留一点缝，方便一眼看出花色分组
    if (prevSuit !== -1 && s !== prevSuit) el.style.marginLeft = '7px';
    prevSuit = s;
    box.appendChild(el);
  }
}

function renderOptions(question) {
  const box = $('options');
  box.innerHTML = '';
  const opts = questionOptions(question);
  state.optionMap = new Map();

  // 点击式：把手牌显示成可点的图片，每种牌只出现一次
  const pickArea = $('pickArea');
  const hint = $('pickHint');
  if (pickArea) {
    pickArea.innerHTML = '';
    const seen = new Set();
    for (const r of opts) {
      if (seen.has(r.discard)) continue;
      seen.add(r.discard);
      const img = tileImg(r.discard, { pick: true });
      img.dataset.tile = String(r.discard);
      img.onclick = () => {
        if (state.answered) return;
        answer(r, img);
      };
      state.optionMap.set(r.discard, img);
      pickArea.appendChild(img);
    }
    if (hint) hint.style.display = 'block';
  }
}

/* ---------- 答题 ---------- */

/** 错题池：跨会话保存，答对即移除 */
const WRONG_KEY = 'coach_wrong_v1';
function loadWrongPool() {
  try {
    return JSON.parse(localStorage.getItem(WRONG_KEY) || '[]') || [];
  } catch {
    return [];
  }
}
function saveWrongPool(pool) {
  try {
    localStorage.setItem(WRONG_KEY, JSON.stringify(pool.slice(0, 200)));
  } catch {
    /* 忽略 */
  }
}

/** 本地存档 */
const STORE_KEY = 'coach_store_v1';
function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function saveStore(obj) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(obj));
  } catch {
    /* 存储不可用时忽略 */
  }
}
/**
 * 练习记录持久化：把最近若干条答题记录存进本地存档，
 * 这样刷新/重开 App 后统计页的准确率、分模式统计不会清零。
 */
function loadHistory() {
  const st = loadStore();
  const h = st.history;
  return Array.isArray(h) ? h.slice(0, 300) : [];
}
function saveHistory() {
  const st = loadStore();
  st.history = state.history.slice(0, 300);
  saveStore(st);
}
/** 本地日期键（YYYY-MM-DD），避免 UTC 导致的跨日错位 */
function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
const todayKey = () => dateKey();

function bumpToday() {
  const st = loadStore();
  const today = todayKey();
  st.days = st.days || {};
  st.days[today] = (st.days[today] || 0) + 1;
  saveStore(st);
  return st.days[today];
}

function streakInfo() {
  const st = loadStore();
  const days = st.days || {};
  const today = todayKey();
  const todayCount = days[today] || 0;
  let streak = 0;
  const d = new Date();
  // 今天没做也算昨天的连续
  if (!todayCount) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = dateKey(d);
    if (!days[k]) break;
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return { streak, todayCount };
}

/** 生成防守题：随机牌河 + 随机手牌 */
function makeDefenseQuestion() {
  const riverTiles = [];
  const pool = [];
  for (let s = 0; s < 3; s++) for (let r = 0; r < 9; r++) pool.push(s * 9 + r);
  for (let i = 0; i < 6; i++) {
    const t = pool[Math.floor(Math.random() * pool.length)];
    if (riverTiles.filter((x) => x === t).length >= 2) continue;
    riverTiles.push(t);
  }
  // 手牌：确保 14 张，包含至少一张现物、至少一张危险牌
  const counts = new Array(34).fill(0);
  const riverCounts = new Map();
  riverTiles.forEach((t) => riverCounts.set(t, (riverCounts.get(t) || 0) + 1));
  let dealt = 0;
  // 先放两张现物进手牌（如果牌河够）
  for (const [t] of riverCounts) {
    if (dealt >= 14) break;
    if (counts[t] < 4) {
      counts[t] += 1;
      dealt += 1;
    }
  }
  let guard = 0;
  while (dealt < 14 && guard++ < 500) {
    const t = pool[Math.floor(Math.random() * pool.length)];
    if (counts[t] >= 4) continue;
    counts[t] += 1;
    dealt += 1;
  }
  const ranked = rankDefense(counts, riverTiles);
  const safest = ranked[0];
  const danger = ranked.filter((x) => x.level >= 2);
  if (!safest || !danger.length) return makeDefenseQuestion();
  // 计算向听（用于兜牌判断）
  let shantenVal = 2;
  try {
    const c13 = counts.reduce((a, b) => a + b, 0);
    if (c13 === 14) {
      const res = analyze(counts, 0);
      if (res) shantenVal = res.rows[0].shanten;
    } else if (c13 === 13) {
      shantenVal = shanten13(counts);
    }
  } catch {
    /* 保持默认 */
  }
  return {
    hand: counts,
    river: riverTiles,
    ranked,
    safest,
    danger,
    shanten: shantenVal,
    turn: 4 + Math.floor(Math.random() * 10),
    handString: counts.map((c, i) => (c ? tileName(i).repeat(c) : '')).join(''),
  };
}

/** 13 张手牌的向听 */
function shanten13(counts) {
  try {
    // 借用 analyze：补一张再打，取最优向听
    for (let t = 0; t < 34; t++) {
      if (counts[t] >= 4) continue;
      const c = counts.slice();
      c[t] += 1;
      const res = analyze(c, 0);
      if (res) return res.rows[0].shanten;
    }
  } catch {
    /* 忽略 */
  }
  return 2;
}

function renderDefense(q) {
  $('qTitle').textContent = '有人立直，打哪张最安全？';
  $('riverBox').classList.remove('hidden');
  // 兜牌建议
  const beta = $('betaBox');
  if (beta) {
    const shantenVal = q.shanten != null ? q.shanten : 2;
    const dec = decideBetaori(shantenVal, q.ranked, q.turn);
    if (dec.recommend === 'betaori') {
      beta.classList.remove('hidden');
      beta.innerHTML = `<div class="verdict ok" style="margin:0">
        <div>兜牌（边打安全牌边等进张）</div>
        <div style="font-size:13px;font-weight:400;margin-top:4px">${dec.reason}</div>
        <div class="hint" style="margin-top:6px">安全牌 ${dec.safeCount} 张可用</div></div>`;
    } else {
      beta.classList.add('hidden');
    }
  }
  const rb = $('river');
  rb.innerHTML = '';
  for (const t of q.river) rb.appendChild(tileImg(t, { small: true }));
  $('hand').innerHTML = '';
  const order = [];
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) order.push(i);
  for (const idx of order) $('hand').appendChild(tileImg(idx, { small: true }));
  // 选项：现物 + 危险牌各取若干
  const box = $('options');
  box.innerHTML = '';
  const picks = [...q.ranked.slice(0, 4), ...q.ranked.slice(-2)];
  const uniq = new Map();
  picks.forEach((x) => uniq.set(x.tile, x));
  state.optionMap = new Map();
  const pickArea = $('pickArea');
  if (pickArea) pickArea.innerHTML = '';
  for (const x of uniq.values()) {
    const b = tileImg(x.tile, { pick: true });
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      const okk = x.level === q.ranked[0].level;
      b.classList.add(okk ? 'best' : 'bad');
      if (!okk) {
        const bestEl = state.optionMap.get(q.ranked[0].tile);
        if (bestEl) bestEl.classList.add('best');
      }
      const sc = scoreDefense(x.tile, q.ranked);
      renderReview({
        ...sc,
        details: `<div class="hint" style="margin-top:8px">${q.ranked.slice(0, 6).map((r) => `${tileHtml(r.tile)} ${r.label}`).join('<br>')}</div>`,
      });
      recordAnswer({
        hand: q.handString,
        correct: okk,
        picked: tileName(x.tile),
        pickedIdx: x.tile,
        best: tileName(q.ranked[0].tile),
        bestIdx: q.ranked[0].tile,
        category: '防守',
        loseTotal: 0,
        lost: [],
        kind: 'defense',
        snapshot: q,
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    state.optionMap.set(x.tile, b);
    if (pickArea) pickArea.appendChild(b);
  }
}

/** 进入练习页 */
function enterDrill(fn) {
  state.fn = fn;
  $('menuCard').classList.add('hidden');
  if (fn === 'sim4' || fn === 'sim3') {
    $('drillPage').classList.add('hidden');
    $('effPanel').classList.add('hidden');
    $('simPanel').classList.remove('hidden');
    startSim(fn === 'sim3' ? 3 : 4);
    return;
  }
  if (fn === 'retry') {
    $('effPanel').classList.add('hidden');
    $('drillPage').classList.remove('hidden');
    $('drillMode').textContent = '错题重练';
    startRetrySession();
    return;
  }
  if (fn === 'eff') {
    // 效率训练：只显示效率面板
    $('drillPage').classList.add('hidden');
    $('effPanel').classList.remove('hidden');
    startEfficiency();
    return;
  }
  $('effPanel').classList.add('hidden');
  $('drillPage').classList.remove('hidden');
  const card = $('drillPage').querySelector('.card');
  if (card) card.classList.remove('hidden');
  $('drillMode').textContent =
    { attack: '进攻（牌效）', defense: '防守', score: '算点', meld: '鸣牌', tenpai: '听牌质量', riichi: '立直判断', value: '打点', melded: '副露进攻' }[fn] || '';
  newQuestion();
}

/** 返回功能选择 */
function exitDrill() {
  state.retryActive = false;
  state.retryKey = null;
  if (simTimer) {
    clearTimeout(simTimer);
    simTimer = null;
  }
  $('drillPage').classList.add('hidden');
  const ep = $('effPanel');
  if (ep) ep.classList.add('hidden');
  const sp = $('simPanel');
  if (sp) sp.classList.add('hidden');
  $('menuCard').classList.remove('hidden');
  $('hdr').textContent = '';
}

function newQuestion() {
  const mode = state.fn || 'attack';
  state.answered = false;
  state.picked = null;
  state.retryActive = false;
  state.retryKey = null;
  $('result').classList.add('hidden');
  $('result').innerHTML = '';
  $('nextBtn').textContent = '下一巡';
  $('hdr').textContent = '';
  // 重置区域（每个模式的专属面板都要收起来，避免上一题残留）
  $('riverBox').classList.add('hidden');
  $('scoreBox').classList.add('hidden');
  if ($('riverLabel')) $('riverLabel').textContent = '牌河：';
  if ($('betaBox')) {
    $('betaBox').classList.add('hidden');
    $('betaBox').innerHTML = '';
  }
  if ($('situBox')) {
    $('situBox').classList.add('hidden');
    $('situText').innerHTML = '';
  }
  if ($('scoreCond')) $('scoreCond').textContent = '';
  const pickArea = $('pickArea');
  if (pickArea) pickArea.innerHTML = '';
  $('options').innerHTML = '';
  state.isDefense = false;

  if (mode === 'score') {
    $('qTitle').textContent = '这手牌和了，几番几符多少点？';
    renderScoreQuestion();
    return;
  }
  if (mode === 'meld') {
    $('qTitle').textContent = '别人打出这张，吃碰还是过？';
    $('riverBox').classList.remove('hidden');
    renderMeldQuestion();
    return;
  }
  if (mode === 'defense') {
    $('qTitle').textContent = '有人立直，打哪张最安全？';
    $('riverBox').classList.remove('hidden');
    if ($('riverLabel')) $('riverLabel').textContent = '立直家的牌河：';
    const q = makeDefenseQuestion();
    state.question = q;
    state.isDefense = true;
    renderDefense(q);
    return;
  }
  if (mode === 'melded') {
    $('qTitle').textContent = '已经鸣过牌，打哪张？';
    renderMeldedQuestion();
    return;
  }
  if (mode === 'value') {
    $('qTitle').textContent = '哪一手打点更高？';
    renderValueQuestion();
    return;
  }
  if (mode === 'tenpai') {
    $('qTitle').textContent = '这手牌听几张？质量如何？';
    renderTenpaiQuestion();
    return;
  }
  if (mode === 'riichi') {
    $('qTitle').textContent = '该立直还是暗听？';
    renderRiichiQuestion();
    return;
  }
  // attack
  $('qTitle').textContent = '这手牌打哪张？';
  state.isDefense = false;
  const diff = $('difficulty').value;
  const q = generateQuestion({ difficulty: diff });
  state.question = q;
  renderGameInfo(q);
  const situBox = $('situBox');
  if (situBox) {
    if (q.situation) {
      const sit = evaluateSituation(q.situation);
      situBox.classList.remove('hidden');
      $('situText').innerHTML = `<b>${sit.name}</b>：${sit.advice}`;
    } else {
      situBox.classList.add('hidden');
    }
  }
  renderHand(q.hand);
  renderOptions(q);
}

/**
 * 渲染「本巡分析」卡片：评分 + 等级 + 优劣判定 + 对比
 */
function renderReview(result) {
  // 音效：根据等级播放
  try {
    if (result.tier === 'S' || result.tier === 'A') sfxCorrect();
    else if (result.tier === 'D') sfxWrong();
  } catch { /* 忽略音频错误 */ }
  const box = $('result');
  box.classList.remove('hidden');
  const { score, tier } = result;
  const tone = tier === 'S' || tier === 'A' ? 'ok' : tier === 'B' ? '' : 'ng';
  let html = `<div class="verdict ${tone}">
    <div><span class="score">${score}</span><span class="tier ${tier.toLowerCase()}">${TIER_TEXT[tier]}</span></div>
    <div style="font-size:13px;font-weight:400;margin-top:4px">${result.reason || ''}</div>
  </div>`;
  if (result.details) html += result.details;
  box.innerHTML = html;
}

function answer(choice, btn) {
  if (state.answered) return;
  state.answered = true;
  state.picked = choice;
  const q = state.question;
  const best = q.analysis.rows[0];

  for (const [, b] of state.optionMap) b.disabled = true;
  btn.classList.add(choice.isEquivalent ? 'best' : 'bad');
  const bestBtn = state.optionMap.get(best.discard);
  if (bestBtn && !choice.isBest) bestBtn.classList.add('best');

  const sc = scoreDiscard(choice, best);
  const ok = choice.isEquivalent;
  const res = $('result');
  res.classList.remove('hidden');
  const verdict = document.createElement('div');
  verdict.className = `verdict ${ok ? 'ok' : 'ng'}`;
  verdict.innerHTML = `<div><span class="score">${sc.score}</span><span class="tier ${sc.tier.toLowerCase()}">${TIER_TEXT[sc.tier]}</span></div>
    <div style="font-size:13px;font-weight:400;margin-top:4px">${sc.reason}</div>`;
  res.innerHTML = '';
  res.appendChild(verdict);

  const exp = document.createElement('div');
  exp.className = 'explain';
  const lines = [];
  if (!ok) lines.push(explainMistake(choice, best));
  for (const l of explainBest(q.analysis)) lines.push(`· ${l}`);
  exp.innerHTML = lines.filter(Boolean).map((l) => `<div>${renderTileMarkup(l.replace(/\*\*/g, ''))}</div>`).join('');
  res.appendChild(exp);

  // 展示所有选项的真实进张，用于学习
  const table = document.createElement('div');
  table.className = 'hint';
  table.style.marginTop = '10px';
  const sorted = [...q.analysis.rows].filter((r) => state.optionMap.has(r.discard));
  table.innerHTML = sorted
    .map((r) => `${r.discardName}：进张 ${r.total} 张（好形 ${r.goodTotal}）${r.discard === best.discard ? ' ← 最优' : r.loseTotal > 0 ? `（少 ${r.loseTotal}）` : ''}`)
    .join('<br>');
  res.appendChild(table);

  recordAnswer({
    hand: q.handString,
    correct: ok,
    picked: choice.discardName,
    pickedIdx: choice.discard,
    best: best.discardName,
    bestIdx: best.discard,
    category: choice.category,
    loseTotal: choice.loseTotal,
    lost: choice.lost,
    poolKey: q.handString,
    // 题目快照，用于错题重练
    kind: 'attack',
    snapshot: {
      hand: q.hand.slice(),
      handString: q.handString,
      doraIndicator: q.doraIndicator,
      doraTiles: q.doraTiles,
      roundWind: q.roundWind,
      seatWind: q.seatWind,
      seatName: q.seatName,
      situation: q.situation,
      difficulty: q.difficulty,
    },
  });
  bumpToday();
  renderStats();
  renderHand(q.hand);
  $('nextBtn').textContent = '下一题';
}

/* ---------- 统计 ---------- */

/** 记录一次答题结果，并维护错题池 */
function recordAnswer(entry) {
  state.history.unshift(entry);
  const pool = loadWrongPool();
  // 错题重练时用题池里的 key，保证答对能精确移除
  const poolKey = entry.poolKey || state.retryKey || entry.hand;
  if (entry.correct) {
    // 答对：若池中有同题，移除
    const key = poolKey;
    const filtered = pool.filter((p) => p.key !== key);
    if (filtered.length !== pool.length) saveWrongPool(filtered);
  } else if (entry.snapshot) {
    const key = poolKey || Math.random().toString(36);
    if (!pool.some((p) => p.key === key)) {
      pool.unshift({ key, kind: entry.kind, snapshot: entry.snapshot, category: entry.category, at: Date.now() });
      saveWrongPool(pool);
    }
  }
  if (entry.onAnswered) entry.onAnswered();
  saveHistory();
  // 重练模式：无论对错都跳到下一道，形成连续循环
  if (state.retryActive) {
    const seq = retryIndex;
    setTimeout(() => {
      if (!state.retryActive || retryIndex !== seq) return;
      retryIndex += 1;
      showRetryQuestion();
    }, 1400);
  }
}

function renderStats() {
  const st = summarizeMistakes(state.history);
  $('s-total').textContent = String(st.total);
  $('s-acc').textContent = st.total ? `${st.accuracy}%` : '-';
  $('s-lost').textContent = st.wrong ? (st.totalLost / st.wrong).toFixed(1) + ' 张' : '-';
  $('s-bar').style.width = (st.accuracy || 0) + '%';

  const sk = streakInfo();
  if ($('s-streak')) $('s-streak').textContent = sk.streak + ' 天';
  if ($('s-today')) $('s-today').textContent = sk.todayCount + ' 题';
  const goal = settings.dailyGoal || 20;
  if ($('s-goal')) $('s-goal').textContent = sk.todayCount >= goal ? '今日目标已完成 🎉' : `目标：每天 ${goal} 题（还差 ${goal - sk.todayCount} 题）`;

  const cats = Object.entries(st.byCategory).sort((a, b) => b[1] - a[1]);
  $('s-cats').innerHTML = cats.length
    ? cats.map(([k, v]) => `${k}：错 ${v} 次`).join('<br>')
    : '还没有错题。';

  // 分模式统计
  const byMode = {};
  for (const h of state.history) {
    const m = h.category || '未知';
    if (!byMode[m]) byMode[m] = { total: 0, wrong: 0 };
    byMode[m].total += 1;
    if (!h.correct) byMode[m].wrong += 1;
  }
  const modeEl = $('s-bymode');
  if (modeEl) {
    const rows = Object.entries(byMode).sort((a, b) => b[1].total - a[1].total);
    modeEl.innerHTML = rows.length
      ? rows.map(([m, v]) => {
          const acc = Math.round(((v.total - v.wrong) / v.total) * 100);
          return `<div class="rowline"><span>${m}</span><span>${v.total} 题 · ${acc}%</span></div>`;
        }).join('')
      : '暂无数据。';
  }

  const recent = state.history.filter((h) => !h.correct).slice(0, 8);
  $('s-recent').innerHTML = recent.length
    ? recent.map((h) => {
        const p = h.pickedIdx != null ? tileHtml(h.pickedIdx, 'small') : `<b style="color:var(--bad)">${h.picked}</b>`;
        const b = h.bestIdx != null ? tileHtml(h.bestIdx, 'small') : `<b style="color:var(--good)">${h.best}</b>`;
        return `<div style="margin-bottom:8px"><code>${h.hand || ''}</code><br>你打 ${p} · 应打 ${b}${h.loseTotal ? `，少 ${h.loseTotal} 张` : ''}</div>`;
      }).join('')
    : '暂无。';
}

/* ---------- 分析页 ---------- */

function runAnalyze() {
  const raw = $('handInput').value.trim();
  if (!raw) return;
  const counts = parseHand(raw);
  const total = counts.reduce((a, b) => a + b, 0);
  const out = $('analyzeOut');
  if (total !== 14) {
    out.innerHTML = `<div class="card"><div class="verdict ng">需要 14 张牌，你输入了 ${total} 张。</div></div>`;
    return;
  }
  const res = analyze(counts, 0);
  if (!res) {
    out.innerHTML = `<div class="card"><div class="verdict ng">无法分析这手牌。</div></div>`;
    return;
  }
  const rows = res.rows.slice(0, 12);
  out.innerHTML = `
    <div class="card">
      <h2>最优打法</h2>
      <div class="verdict ok">打 ${res.rows[0].discardName}（${res.rows[0].shanten} 向听，进张 ${res.rows[0].total} 张，好形 ${res.rows[0].goodTotal} 张）</div>
      <div class="explain">${explainBest(res).map((l) => `· ${l}`).join('<br>')}</div>
    </div>
    <div class="card">
      <h2>全部打牌对比</h2>
      <div class="hint">${rows.map((r) => `${r.discardName}：${r.shanten} 向听 / 进张 ${r.total} / 好形 ${r.goodTotal}${r.discard === res.rows[0].discard ? ' ← 最优' : r.loseTotal > 0 ? `（少 ${r.loseTotal}）` : ''}`).join('<br>')}</div>
    </div>`;
}

/* ---------- 事件 ---------- */

$('nextBtn').onclick = newQuestion;
$('backBtn').onclick = exitDrill;
document.querySelectorAll('.fnBtn').forEach((b) => {
  b.onclick = () => enterDrill(b.dataset.fn);
});
$('hintBtn').onclick = () => {
  const q = state.question;
  const hdr = $('hdr');
  if (!q) return;
  // 按题型给出不同的提示，避免访问不存在的字段
  if (q.analysis && q.analysis.rows && q.analysis.rows[0]) {
    const best = q.analysis.rows[0];
    hdr.textContent = `提示：这手 ${best.shanten} 向听，最优打 ${best.discardName}，进张 ${best.total} 张（好形 ${best.goodTotal} 张）`;
    return;
  }
  if (q.tenpai && Array.isArray(q.tenpai.waits)) {
    hdr.textContent = `提示：${q.tenpai.waits.length} 种牌能胡，合计 ${q.tenpai.total} 张（${q.tenpai.shape || ''}）`;
    return;
  }
  if (Array.isArray(q.ranked) && q.ranked.length) {
    const top = q.ranked[0];
    hdr.textContent = `提示：${tileName(top.tile)} 最安全（${top.label || '现物'}），危险牌要尽量躲开`;
    return;
  }
  if (q.best && q.best.discard != null) {
    hdr.textContent = `提示：打 ${q.bestName || tileName(q.best.discard)} 进张最多`;
    return;
  }
  if (q.options && q.options.length && q.options[0].label) {
    hdr.textContent = `提示：先数一下向听和进张，再对比「${q.options[0].label}」这类选项`;
    return;
  }
  if (q.han != null) {
    hdr.textContent = `提示：先数役种，再算符数；${q.isTsumo ? '自摸' : '荣和'}${q.isDealer ? '庄家' : '闲家'}`;
    return;
  }
  hdr.textContent = '提示：优先保证手牌前进（向听数下降），再看有效进张数量。';
};
$('difficulty').onchange = newQuestion;
$('analyzeBtn').onclick = runAnalyze;

/* ---------- 牌谱找错 ---------- */

function runReplay() {
  const raw = $('replayText').value.trim();
  const seat = Number($('replaySeat').value);
  const msg = $('replayMsg');
  const out = $('replayOut');
  out.innerHTML = '';
  if (!raw) {
    msg.textContent = '先粘贴牌谱事件。';
    return;
  }
  let events;
  try {
    events = parseEvents(raw);
  } catch (e) {
    msg.textContent = '解析失败：' + e.message;
    return;
  }
  if (!events.length) {
    msg.textContent = '没读到事件，确认是每行一个 JSON。';
    return;
  }
  const { decisions } = extractDecisions(events, seat);
  if (!decisions.length) {
    msg.textContent = `读到 ${events.length} 个事件，但没有找到你的切牌。检查座位选择。`;
    return;
  }
  const mistakes = findMistakes(decisions, (h) => analyze(h), 3);
  msg.textContent = `共 ${decisions.length} 次切牌，发现 ${mistakes.length} 处打亏。`;
  if (!mistakes.length) {
    out.innerHTML = '<div class="card"><div class="verdict ok">这一局没有明显打亏，进张差距都在精度内。</div></div>';
    return;
  }
  out.innerHTML = mistakes.slice(0, 20).map((m) => `
    <div class="card">
      <h2>第 ${m.seq} 手${m.kyoku ? ` · ${m.kyoku.kyoku} 局` : ''}</h2>
      <div><code style="font-size:13px">${m.hand}</code></div>
      <div class="verdict ng" style="margin:8px 0">你打 ${tileHtml(m.playedIdx)} 应打 ${tileHtml(m.bestIdx)}${m.regress ? '（多退一手）' : `（少 ${m.loss} 张进张）`}</div>
      <div class="hint">最优：进张 ${m.bestTotal} 张（好形 ${m.bestGood}）<br>实打：进张 ${m.gain} 张（好形 ${m.chosenGood}）</div>
    </div>`).join('');
}
$('replayBtn').onclick = runReplay;
$('handInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') runAnalyze(); });

document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    for (const v of ['practice', 'learn', 'analyze', 'stats', 'replay', 'settings']) {
      $('view-' + v).classList.toggle('hidden', v !== b.dataset.view);
    }
  };
});

// 首题放到下一帧再生成，避免打开 App 时白屏卡顿；
// 如果设置了启动即进入某个练法，交给下面的启动逻辑处理，避免被覆盖
requestAnimationFrame(() =>
  setTimeout(() => {
    const start = (settings && (settings.startMode || settings.defaultMode)) || 'menu';
    if (start !== 'menu') return;
    newQuestion();
  }, 0)
);


/* ---------- 算点题 ---------- */

function renderScoreQuestion(forced) {
  const q = forced || generateScoreQuestion();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  state.question = q;
  state.isDefense = false;
  $('scoreBox').classList.remove('hidden');
  $('scoreCond').textContent = `${q.winTileName} ${q.isTsumo ? '自摸' : '荣和'} · ${q.isDealer ? '庄家' : '闲家'}${q.isRiichi ? ' · 立直' : ''}`;
  $('hand').innerHTML = '';
  const order = [];
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) order.push(i);
  for (const idx of order) {
    const el = tileEl(idx);
    if (idx === q.winTile) el.style.outline = '2px solid var(--accent)';
    $('hand').appendChild(el);
  }
  const box = $('options');
  box.innerHTML = '';
  state.optionMap = new Map();
  const opts = scoreOptions(q);
  for (const o of opts) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.innerHTML = `<span>${o.label}</span>`;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const [, y] of state.optionMap) y.disabled = true;
      b.classList.add(o.correct ? 'best' : 'wrong');
      const sc = scoreScoreQuiz(o, q);
      renderReview({
        ...sc,
        details: `<div class="verdict ${o.correct ? 'ok' : 'ng'}" style="margin-top:0">${o.correct ? '正确' : '不对'}：${q.han} 番 ${q.fu} 符，${q.display}</div>
          <div class="hint">役种：${q.yaku.join('、')}</div>`,
      });
      recordAnswer({
        hand: q.handString,
        correct: o.correct,
        picked: o.label,
        best: `${q.han} 番 ${q.fu} 符`,
        category: '算点',
        loseTotal: 0,
        lost: [],
        kind: 'score',
        snapshot: q,
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    state.optionMap.set(o, b);
    box.appendChild(b);
  }
}

/* ---------- 鸣牌题 ---------- */

function renderMeldQuestion(forced) {
  const q = forced || generateMeldQuestion();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  state.question = q;
  state.isDefense = false;
  // 牌河只放那一张「对手刚打出的牌」
  $('river').innerHTML = '';
  $('river').appendChild(tileImg(q.tile, { small: true }));
  $('hand').innerHTML = '';
  const order = [];
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) order.push(i);
  for (const idx of order) $('hand').appendChild(tileImg(idx, { small: true }));

  const box = $('options');
  box.innerHTML = '';
  state.optionMap = new Map();
  for (const o of q.options) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.innerHTML = `<span>${o.label}</span>`;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const [, y] of state.optionMap) y.disabled = true;
      const best = q.options[0];
      const okk = o.action === best.action;
      b.classList.add(okk ? 'best' : 'wrong');
      const sc = okk
        ? { score: 100, tier: 'S', reason: '与最优一致' }
        : { score: 40, tier: 'C', reason: `应该${best.label}` };
      renderReview({
        ...sc,
        details: `<div class="explain" style="margin-top:4px">${explainMeld(q.options).map((l) => `· ${l}`).join('<br>')}</div>
          <div class="hint" style="margin-top:8px">${q.options.map((x) => `${x.label}：${x.shanten} 向听 / 进张 ${x.ukeire}`).join('<br>')}</div>`,
      });
      recordAnswer({
        hand: order.length + ' 张',
        correct: okk,
        picked: o.label,
        best: best.label,
        category: '鸣牌',
        loseTotal: 0,
        lost: [],
        kind: 'meld',
        snapshot: q,
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    state.optionMap.set(o.action, b);
    box.appendChild(b);
  }
}


/* ---------- 设置 ---------- */

const SETTINGS_KEY = 'coach_settings_v1';

const DEFAULT_SETTINGS = {
  theme: 'dark',
  accent: '#3ea8ff',
  bgImage: '',
  bgDim: 55,
  tileScale: 100,
  defaultMode: 'menu',
  sfx: true,
  dailyGoal: 20,
  sanmaTsumo: 'split',
  renhou: false,
  kiriageMangan: false,
  doubleYakuman: true,
  nagashiMangan: true,
  kuikae: true,
  reduceMotion: false,
  aiSpeed: 50,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings(cfg) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
  } catch {
    /* 忽略 */
  }
}

let settings = loadSettings();

function applySettings() {
  const body = document.body;
  body.classList.remove('theme-light', 'theme-green', 'theme-warm');
  if (settings.theme && settings.theme !== 'dark') body.classList.add('theme-' + settings.theme);
  body.classList.toggle('reduce-motion', !!settings.reduceMotion);
  document.documentElement.style.setProperty('--accent', settings.accent || DEFAULT_SETTINGS.accent);
  document.documentElement.style.setProperty('--tile-scale', (settings.tileScale || 100) / 100);

  // 背景
  if (settings.bgImage) {
    const dim = (settings.bgDim || 0) / 100;
    body.style.backgroundImage = `linear-gradient(rgba(8,10,14,${dim}), rgba(8,10,14,${dim})), url(${settings.bgImage})`;
    body.style.backgroundSize = 'cover';
    body.style.backgroundPosition = 'center';
    body.style.backgroundAttachment = 'fixed';
  } else {
    body.style.backgroundImage = '';
  }


}

function bindSettings() {
  if (!$('themeRow')) return;
  // 主题
  const markTheme = () => {
    document.querySelectorAll('#themeRow [data-theme]').forEach((b) => {
      b.classList.toggle('on', b.dataset.theme === (settings.theme || 'dark'));
    });
  };
  markTheme();
  document.querySelectorAll('#themeRow [data-theme]').forEach((b) => {
    b.onclick = () => {
      settings.theme = b.dataset.theme;
      saveSettings(settings);
      applySettings();
      markTheme();
      flash('已切换主题');
    };
  });
  // 强调色
  $('accentColor').value = settings.accent || DEFAULT_SETTINGS.accent;
  $('accentColor').oninput = (e) => {
    settings.accent = e.target.value;
    saveSettings(settings);
    applySettings();
  };
  $('accentReset').onclick = () => {
    settings.accent = DEFAULT_SETTINGS.accent;
    $('accentColor').value = settings.accent;
    saveSettings(settings);
    applySettings();
    flash('强调色已恢复');
  };
  // 背景
  $('bgPick').onclick = () => $('bgFile').click();
  $('bgFile').onchange = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      // 压缩到合理尺寸，避免 localStorage 超限
      const img = new Image();
      img.onload = () => {
        const maxW = 1080;
        const ratio = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        settings.bgImage = dataUrl;
        try {
          saveSettings(settings);
        } catch {
          flash('图片太大，换一张试试');
          return;
        }
        applySettings();
        flash('背景已应用');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  };
  $('bgClear').onclick = () => {
    settings.bgImage = '';
    saveSettings(settings);
    applySettings();
    flash('背景已清除');
  };
  $('bgDim').value = settings.bgDim;
  $('bgDimVal').textContent = settings.bgDim + '%';
  $('bgDim').oninput = (e) => {
    settings.bgDim = Number(e.target.value);
    $('bgDimVal').textContent = settings.bgDim + '%';
    saveSettings(settings);
    applySettings();
  };
  // 音效开关
  const sfxEl = $('sfxToggle');
  if (sfxEl) {
    sfxEl.checked = settings.sfx !== false;
    setSfxEnabled(settings.sfx !== false);
    sfxEl.onchange = (e) => {
      settings.sfx = e.target.checked;
      setSfxEnabled(settings.sfx);
      saveSettings(settings);
      flash(settings.sfx ? '音效已开启' : '音效已关闭');
    };
  }
  // 牌面缩放
  $('tileScale').value = settings.tileScale;
  $('tileScaleVal').textContent = settings.tileScale + '%';
  $('tileScale').oninput = (e) => {
    settings.tileScale = Number(e.target.value);
    $('tileScaleVal').textContent = settings.tileScale + '%';
    saveSettings(settings);
    applySettings();
  };
  // 默认模式
  $('defaultMode').value = settings.defaultMode;
  $('defaultMode').onchange = (e) => {
    settings.defaultMode = e.target.value;
    settings.startMode = e.target.value;
    saveSettings(settings);
    flash('已保存（下次打开生效）');
  };
  // 每日目标
  $('dailyGoal').value = settings.dailyGoal;
  $('dailyGoal').onchange = (e) => {
    const v = Math.max(5, Math.min(200, Number(e.target.value) || 20));
    settings.dailyGoal = v;
    e.target.value = v;
    saveSettings(settings);
    renderStats();
    flash('每日目标已更新');
  };
  // 三麻自摸结算口径
  if ($('sanmaTsumo')) {
    $('sanmaTsumo').value = settings.sanmaTsumo || 'split';
    $('sanmaTsumo').onchange = (e) => {
      settings.sanmaTsumo = e.target.value;
      saveSettings(settings);
      flash(`三麻自摸结算已改为「${e.target.selectedOptions?.[0]?.textContent || e.target.value}」（下局生效）`);
    };
  }
  // 人和（RCR 扩展 5 番役）
  if ($('renhouOn')) {
    $('renhouOn').checked = !!settings.renhou;
    $('renhouOn').onchange = (e) => {
      settings.renhou = !!e.target.checked;
      saveSettings(settings);
      flash(settings.renhou ? '已启用人和（RCR 5 番，下局生效）' : '已关闭人和（下局生效）');
    };
  }

  // 其余对局规则开关
  const ruleSwitches = [
    ['kiriageMangan', '切上满贯'],
    ['doubleYakuman', '双倍役满'],
    ['nagashiMangan', '流局满贯'],
    ['kuikae', '禁止食替'],
  ];
  for (const [key, label] of ruleSwitches) {
    const el = $(key === 'kuikae' ? 'kuikaeOn' : key);
    if (!el) continue;
    el.checked = key === 'kuikae' ? settings.kuikae !== false : !!settings[key];
    el.onchange = (e) => {
      settings[key] = !!e.target.checked;
      saveSettings(settings);
      flash(`${label}已${e.target.checked ? '开启' : '关闭'}（下局生效）`);
    };
  }

  // 减少动效
  if ($('reduceMotion')) {
    $('reduceMotion').checked = !!settings.reduceMotion;
    $('reduceMotion').onchange = (e) => {
      settings.reduceMotion = !!e.target.checked;
      saveSettings(settings);
      applySettings();
      flash(settings.reduceMotion ? '已关闭动画' : '已开启动画');
    };
  }

  // AI 出牌速度：0（很慢）~100（很快）
  const aiLabel = (v) => (v < 30 ? '慢' : v > 70 ? '快' : '正常');
  if ($('aiSpeed')) {
    $('aiSpeed').value = settings.aiSpeed ?? 50;
    $('aiSpeedVal').textContent = aiLabel(settings.aiSpeed ?? 50);
    $('aiSpeed').oninput = (e) => {
      settings.aiSpeed = Number(e.target.value);
      $('aiSpeedVal').textContent = aiLabel(settings.aiSpeed);
      saveSettings(settings);
    };
  }
  $('exportData').onclick = () => {
    const data = {
      exportedAt: new Date().toISOString(),
      history: state.history,
      wrongPool: loadWrongPool(),
      days: (loadStore() || {}).days || {},
      settings,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `日麻教练-练习数据-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash('已导出');
  };

  // 导入备份
  if ($('importData') && $('importFile')) {
    $('importData').onclick = () => $('importFile').click();
    $('importFile').onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          if (Array.isArray(data.history)) {
            state.history.length = 0;
            state.history.push(...data.history.slice(0, 300));
            saveHistory();
          }
          if (Array.isArray(data.wrongPool)) {
            localStorage.setItem(WRONG_KEY, JSON.stringify(data.wrongPool.slice(0, 200)));
          }
          if (data.days && typeof data.days === 'object') {
            const st = loadStore() || {};
            st.days = data.days;
            localStorage.setItem(STORE_KEY, JSON.stringify(st));
          }
          if (data.settings && typeof data.settings === 'object') {
            settings = { ...DEFAULT_SETTINGS, ...data.settings };
            saveSettings(settings);
            applySettings();
            bindSettingsValues();
          }
          renderStats();
          flash('数据已导入');
        } catch {
          flash('导入失败：不是有效的备份文件');
        }
      };
      reader.readAsText(f);
    };
  }
  if ($('appVersion')) $('appVersion').textContent = '1.2';

  // 重置
  $('resetPractice').onclick = () => {
    if (!confirm('清空练习记录和打卡数据？')) return;
    state.history.length = 0;
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {}
    renderStats();
    flash('练习记录已清空');
  };
  $('resetAll').onclick = () => {
    if (!confirm('恢复全部默认设置，并清空练习记录？')) return;
    settings = { ...DEFAULT_SETTINGS };
    try {
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(WRONG_KEY);
    } catch {}
    state.history.length = 0;
    applySettings();
    bindSettingsValues();
    renderStats();
    flash('已恢复默认');
  };
}

function bindSettingsValues() {
  if (!$('accentColor')) return;
  $('accentColor').value = settings.accent;
  $('bgDim').value = settings.bgDim;
  $('bgDimVal').textContent = settings.bgDim + '%';
  $('tileScale').value = settings.tileScale;
  $('tileScaleVal').textContent = settings.tileScale + '%';
  $('defaultMode').value = settings.defaultMode;
  $('dailyGoal').value = settings.dailyGoal;
  if ($('sanmaTsumo')) $('sanmaTsumo').value = settings.sanmaTsumo || 'split';
  if ($('renhouOn')) $('renhouOn').checked = !!settings.renhou;
  if ($('kiriageMangan')) $('kiriageMangan').checked = !!settings.kiriageMangan;
  if ($('doubleYakuman')) $('doubleYakuman').checked = !!settings.doubleYakuman;
  if ($('nagashiMangan')) $('nagashiMangan').checked = !!settings.nagashiMangan;
  if ($('kuikaeOn')) $('kuikaeOn').checked = settings.kuikae !== false;
  if ($('reduceMotion')) $('reduceMotion').checked = !!settings.reduceMotion;
  if ($('aiSpeed')) {
    $('aiSpeed').value = settings.aiSpeed ?? 50;
    $('aiSpeedVal').textContent = settings.aiSpeed < 30 ? '慢' : settings.aiSpeed > 70 ? '快' : '正常';
  }
  document.querySelectorAll('#themeRow [data-theme]').forEach((b) => {
    b.classList.toggle('on', b.dataset.theme === (settings.theme || 'dark'));
  });
}

function flash(msg) {
  const el = $('settingsMsg');
  if (!el) return;
  el.textContent = msg;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => {
    el.textContent = '';
  }, 1800);
}

applySettings();
bindSettings();
// 恢复上次的练习记录
try {
  const saved = loadHistory();
  if (saved.length) {
    state.history.push(...saved);
    renderStats();
  }
} catch {
  /* 忽略 */
}
// 启动时按设置进入默认练法
try {
  const start = settings.startMode || settings.defaultMode;
  if (start && start !== 'menu') {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('on'));
    const pb = [...document.querySelectorAll('.tabs button')].find((x) => x.dataset.view === 'practice');
    if (pb) pb.classList.add('on');
    enterDrill(start);
  }
} catch {
  /* 忽略 */
}
// 切回练题时重新应用一次（保险）
document.querySelectorAll('.tabs button').forEach((b) => {
  const orig = b.onclick;
  b.onclick = (ev) => {
    if (orig) orig.call(b, ev);
    applySettings();
  };
});


/* ---------- 教学 ---------- */

function tileOrHand(handStr) {
  // 把 "123456789m" 这种解析成牌图
  const counts = parseHand(handStr);
  const box = document.createElement('div');
  box.className = 'hand';
  for (let i = 0; i < 34; i++) {
    for (let k = 0; k < counts[i]; k++) box.appendChild(tileImg(i, { small: true }));
  }
  return box;
}

let learnLevelId = 'intro';

/** 学习页：一层一个列表，不把 12 章堆在一起 */
function renderLearnList(levelId) {
  if (levelId) learnLevelId = levelId;
  const level = levelById(learnLevelId);
  const box = $('learnList');
  box.classList.remove('hidden');
  $('learnDetail').classList.add('hidden');
  box.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'learnHead';
  head.innerHTML = '<h2>系统学一遍日麻</h2><p>四个阶段 · 12 章 · 每章都带牌例与查表</p>';
  box.appendChild(head);

  const bar = document.createElement('div');
  bar.className = 'levelBar';
  for (const lv of LEVELS) {
    const b = document.createElement('button');
    b.className = `levelBtn${lv.id === level.id ? ' on' : ''}`;
    b.innerHTML = `<span class="lvIcon">${lv.icon}</span><span class="lvName">${lv.title}</span><span class="lvNum">${lv.lessons.length} 章</span>`;
    b.onclick = () => renderLearnList(lv.id);
    bar.appendChild(b);
  }
  box.appendChild(bar);

  const meta = document.createElement('div');
  meta.className = 'levelMeta';
  meta.innerHTML = `<b>${level.icon} ${level.title}</b><span>${level.sub}</span>`;
  box.appendChild(meta);

  const list = document.createElement('div');
  list.className = 'lessonList';
  for (const id of level.lessons) {
    const lesson = lessonById(id);
    if (!lesson) continue;
    const item = document.createElement('div');
    item.className = 'lessonItem';
    item.innerHTML = `<span class="lc">${lesson.icon}</span><span class="lt">${lesson.title}</span><span class="ls">${lesson.sections.length} 节</span><span class="la">›</span>`;
    item.onclick = () => renderLesson(lesson);
    list.appendChild(item);
  }
  box.appendChild(list);

  const next = LEVELS[LEVELS.findIndex((l) => l.id === level.id) + 1];
  if (next) {
    const tip = document.createElement('div');
    tip.className = 'learnNext';
    tip.innerHTML = `下一阶段：<b>${next.icon} ${next.title}</b> — ${next.sub}`;
    tip.onclick = () => renderLearnList(next.id);
    box.appendChild(tip);
  }
}

function renderLesson(lesson) {
  const box = $('learnDetail');
  $('learnList').classList.add('hidden');
  box.classList.remove('hidden');
  let html = `<div class="card">
    <button class="btn ghost" id="learnBack" style="padding:6px 12px;font-size:13px">‹ 目录</button>
    <h2 style="margin-top:12px;font-size:17px;color:var(--txt)">${lesson.icon} ${lesson.title}</h2>`;
  for (const sec of lesson.sections) {
    html += `<div class="secTitle">${sec.title}</div>`;
    for (const b of sec.blocks) {
      if (b.type === 'p') html += `<div class="para">${b.text}</div>`;
      else if (b.type === 'list') html += `<ul class="paraList">${b.items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
      else if (b.type === 'tiles') html += `<div class="tileRow" data-hand="${b.hand}"><div class="tileLabel">${b.label || ''}</div></div>`;
      else if (b.type === 'hands') {
        html += (b.items || []).map((it) => `<div class="tileRow" data-hand="${it.hand}"><div class="tileLabel">${it.label || ''}</div></div>`).join('');
      } else if (b.type === 'table') {
        const head = (b.head || []).map((h) => `<th>${h}</th>`).join('');
        const rows = (b.rows || []).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
        html += `<div class="lessonTableWrap"><table class="lessonTable"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
      } else if (b.type === 'note') {
        html += `<div class="lessonNote"><b>${b.title || '提示'}</b><span>${b.text}</span></div>`;
      } else if (b.type === 'figure') {
        html += `<figure class="lessonFig">${b.svg || ''}${b.caption ? `<figcaption>${b.caption}</figcaption>` : ''}</figure>`;
      }
    }
  }
  html += '</div>';
  box.innerHTML = html;
  // 渲染牌例
  box.querySelectorAll('.tileRow').forEach((row) => {
    const hand = row.dataset.hand;
    if (hand) row.appendChild(tileOrHand(hand));
  });
  $('learnBack').onclick = () => {
    $('learnDetail').classList.add('hidden');
    renderLearnList();
  };
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

renderLearnList();


/* ---------- 效率训练（连续摸打） ---------- */

let effRun = null;

function startEfficiency() {
  effRun = new EfficiencyRun();
  renderEfficiency();
}

// 效率训练的结束原因 → 文案
const EFF_END_TEXT = { agari: '和了', tenpai: '成功听牌', wall: '牌山摸完' };

function renderEfficiency() {
  const r = effRun;
  if (!r) return;
  $('effTurn').textContent = `第 ${r.turn} 巡`;
  const info = $('effGameInfo');
  if (info) {
    const doraHtml = tileHtml(r.doraTiles[0], 'inline');
    const indHtml = tileHtml(r.doraIndicator, 'inline');
    const seat = ['东', '南', '西', '北'][r.seatWind - 27] || '?';
    info.innerHTML = `<span>场风 东</span><span>自风 ${seat}</span><span>宝牌指示 ${indHtml} → 宝牌 ${doraHtml}</span>`;
  }
  $('effState').textContent = r.over ? EFF_END_TEXT[r.finishedBy] || '牌山摸完' : '请打出';

  // 摸到的牌
  const dd = $('effDrawn');
  dd.innerHTML = '';
  if (r.drawn !== null && !r.over) dd.appendChild(tileImg(r.drawn, { small: true }));

  // 手牌（可点）
  const hb = $('effHand');
  hb.innerHTML = '';
  if (!r.over) {
    // 按「每一张」渲染，同种牌有几张就显示几张
    r.hand.forEach((t, i) => {
      const img = tileImg(t, { pick: true });
      img.dataset.index = String(i);
      img.onclick = () => onEffPlay(t, i);
      hb.appendChild(img);
    });
  } else {
    // 结束后只展示
    for (const t of r.hand) hb.appendChild(tileImg(t, { small: true }));
  }

  // 结束提示
  if (r.over) {
    const s = r.summary();
    const box = $('effResult');
    box.classList.remove('hidden');
    box.innerHTML = `<div class="verdict ok">
      <div>这局结束：${EFF_END_TEXT[s.finishedBy] || '牌山摸完'}</div>
      <div style="font-size:13px;font-weight:400;margin-top:6px">
      共 ${s.turns} 巡 · 最优率 ${s.bestRate}% · 劣手 ${s.bad} 次 · 平均每巡少 ${s.avgLose} 张进张
      </div></div>`;
  } else {
    const box = $('effResult');
    if (box) box.classList.add('hidden');
  }
  renderEffLog();
}

function renderEffLog() {
  const r = effRun;
  const box = $('effLog');
  if (!r || !r.turns.length) {
    box.textContent = '还没开始。';
    return;
  }
  const recent = r.turns.slice(-8).reverse();
  box.innerHTML = recent
    .map((t) => {
      const sc = scoreDiscard(
        { discard: t.played, discardName: t.playedName, shanten: t.shantenAfter, total: t.total, goodTotal: 0 },
        { discard: t.best, discardName: t.bestName, shanten: t.bestShanten, total: t.bestTotal, goodTotal: 0 }
      );
      return `<div class="rowline">
        <span>第 ${t.turn} 巡 · 打 ${tileHtml(t.played, 'small')}</span>
        <span><b class="tier ${sc.tier.toLowerCase()}">${sc.tier}</b> ${t.isBest ? '最优' : `最优 ${tileHtml(t.best, 'small')}`}</span>
      </div>`;
    })
    .join('');
}

function onEffPlay(tile, index) {
  if (!effRun || effRun.over) return;
  const res = effRun.play(tile, index);
  if (!res) return;
  const sc = scoreDiscard(
    { discard: res.played, discardName: res.playedName, shanten: res.shantenAfter, total: res.total, goodTotal: 0 },
    { discard: res.best, discardName: res.bestName, shanten: res.bestShanten, total: res.bestTotal, goodTotal: 0 }
  );
  state.history.unshift({
    hand: '',
    correct: res.isBest || res.equivalent,
    picked: res.playedName,
    best: res.bestName,
    category: '效率训练',
    loseTotal: res.lose,
    lost: [],
  });
  bumpToday();
  renderStats();
  renderEfficiency();
  // 显示本巡评分
  if (!effRun.over) {
    const box = $('effResult');
    box.classList.remove('hidden');
    box.innerHTML = `<div class="verdict ${sc.tier === 'S' || sc.tier === 'A' ? 'ok' : 'ng'}">
      <div><span class="score">${sc.score}</span><span class="tier ${sc.tier.toLowerCase()}">${TIER_TEXT[sc.tier]}</span></div>
      <div style="font-size:13px;font-weight:400;margin-top:4px">${sc.reason}</div></div>`;
  }
}

if ($('effRestart')) $('effRestart').onclick = () => startEfficiency();
if ($('effBack')) $('effBack').onclick = exitDrill;


/* ---------- 听牌质量题 ---------- */

/**
 * 构造听牌手牌：先搭 4 个面子 + 雀头，再拆掉一个面子的一部分做成听牌。
 * 这样能稳定得到听牌，且形状可控。
 */
const recentTenpai = [];
function randomTenpaiHand() {
  for (let attempt = 0; attempt < 8; attempt++) {
    const built = buildTenpaiHand();
    if (!built) continue;
    const sig = built.hand.join(',');
    if (recentTenpai.includes(sig)) continue;
    recentTenpai.push(sig);
    if (recentTenpai.length > 60) recentTenpai.shift();
    return built;
  }
  return buildTenpaiHand();
}

function buildTenpaiHand() {
  const counts = new Array(34).fill(0);
  let melds = 0;
  let guard = 0;
  const suits = [0, 1, 2];

  // 4 组面子
  while (melds < 4 && guard++ < 400) {
    const suit = suits[Math.floor(Math.random() * 3)];
    if (Math.random() < 0.3) {
      // 刻子
      const rank = 1 + Math.floor(Math.random() * 9);
      const t = suit * 9 + rank - 1;
      if ((counts[t] || 0) + 3 <= 4) {
        counts[t] += 3;
        melds += 1;
      }
    } else {
      // 顺子
      const start = Math.floor(Math.random() * 7);
      const ts = [suit * 9 + start, suit * 9 + start + 1, suit * 9 + start + 2];
      if (ts.every((t) => (counts[t] || 0) < 4)) {
        ts.forEach((t) => (counts[t] += 1));
        melds += 1;
      }
    }
  }
  if (melds < 4) return null;

  // 雀头
  guard = 0;
  while (guard++ < 200) {
    const suit = suits[Math.floor(Math.random() * 3)];
    const rank = 1 + Math.floor(Math.random() * 9);
    const t = suit * 9 + rank - 1;
    if ((counts[t] || 0) + 2 <= 4) {
      counts[t] += 2;
      break;
    }
  }

  // 从 14 张里打掉一张形成听牌
  const rows = [];
  for (let i = 0; i < 34; i++) if (counts[i]) rows.push(i);
  const picked = rows[Math.floor(Math.random() * rows.length)];
  counts[picked] -= 1;
  if (counts.reduce((a, b) => a + b, 0) !== 13) return null;

  const tp = evaluateTenpai(counts, []);
  if (!tp) return null;
  return { hand: counts, tenpai: tp };
}

function renderTenpaiQuestion(forced) {
  const q = forced || randomTenpaiHand();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  state.question = q;
  $('hand').innerHTML = '';
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) $('hand').appendChild(tileImg(i, { small: true }));
  const box = $('options');
  box.innerHTML = '';
  state.optionMap = new Map();
  const total = q.tenpai.total;
  const choices = [
    { label: `听 ${total} 张（${q.tenpai.shape}）`, correct: true, guessTotal: total },
    { label: `听 ${Math.max(1, total - 2)} 张`, correct: false, guessTotal: Math.max(1, total - 2) },
    { label: `听 ${total + 4} 张`, correct: false, guessTotal: total + 4 },
    { label: '还没听牌', correct: false, guessTotal: 0 },
  ].sort(() => Math.random() - 0.5);
  for (const c of choices) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.textContent = c.label;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const [, el] of state.optionMap) el.disabled = true;
      b.classList.add(c.correct ? 'best' : 'bad');
      const sc = scoreTenpai(c, q.tenpai);
      renderReview({
        ...sc,
        details: `<div class="hint" style="margin-top:8px">
          ${q.tenpai.waits.map((w) => `${tileHtml(w.tile)} （${w.shape}，剩 ${w.remain} 张）`).join('<br>')}
          <br><br>${q.tenpai.label}</div>`,
      });
      recordAnswer({
        hand: q.hand.join(','), correct: c.correct, picked: c.label, best: `听 ${total} 张`,
        category: '听牌质量', loseTotal: 0, lost: [],
        kind: 'tenpai', snapshot: q, poolKey: q.hand.join(','),
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    state.optionMap.set(c.label, b);
    box.appendChild(b);
  }
}

/* ---------- 立直判断题 ---------- */

function renderRiichiQuestion(forced) {
  const q = forced || randomTenpaiHand();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  const d = q.decision || decideRiichi(q.hand, {});
  if (d.recommend === 'none') {
    if (forced) {
      $('result').classList.remove('hidden');
      $('result').innerHTML = '<div class="verdict ok">这道题的记录已失效，跳过。</div>';
      return;
    }
    renderRiichiQuestion();
    return;
  }
  state.question = { ...q, decision: d };
  $('hand').innerHTML = '';
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) $('hand').appendChild(tileImg(i, { small: true }));
  const box = $('options');
  box.innerHTML = '';
  state.optionMap = new Map();
  for (const opt of [{ k: 'riichi', t: '立直' }, { k: 'dama', t: '暗听（不立）' }]) {
    const b = document.createElement('button');
    b.className = 'opt ' + (opt.k === 'riichi' ? 'act-riichi' : 'act-dama');
    b.textContent = opt.t;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const [, el] of state.optionMap) el.disabled = true;
      const ok = opt.k === d.recommend;
      b.classList.add(ok ? 'best' : 'bad');
      const sc = scoreRiichi(opt.k, d, q.tenpai);
      renderReview({
        ...sc,
        details: `<div class="hint" style="margin-top:8px">${d.reason}<br><br>
          听牌：${q.tenpai.waits.map((w) => tileHtml(w.tile)).join('')}（${q.tenpai.total} 张，${q.tenpai.shape}）</div>`,
      });
      recordAnswer({
        hand: '', correct: ok, picked: opt.t, best: d.recommend === 'riichi' ? '立直' : '暗听',
        category: '立直判断', loseTotal: 0, lost: [],
        kind: 'riichi',
        snapshot: { hand: q.hand.slice(), tenpai: q.tenpai, decision: d },
      });
      bumpToday();
      renderStats();
    };
    state.optionMap.set(opt.k, b);
    box.appendChild(b);
  }
}


/* ---------- 错题重练 ---------- */

let retryQueue = [];
let retryIndex = 0;

function startRetrySession() {
  const pool = loadWrongPool();
  if (!pool.length) {
    $('hand').innerHTML = '';
    $('options').innerHTML = '';
    $('pickArea').innerHTML = '';
    $('qTitle').textContent = '没有错题';
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ok">你还没有做错的题，或者错题已全部重练通过。</div>';
    return;
  }
  retryQueue = pool.slice();
  retryIndex = 0;
  showRetryQuestion();
}

function showRetryQuestion() {
  if (retryIndex >= retryQueue.length) {
    $('hand').innerHTML = '';
    $('options').innerHTML = '';
    $('pickArea').innerHTML = '';
    $('qTitle').textContent = '重练完成';
    const remain = loadWrongPool().length;
    $('result').classList.remove('hidden');
    $('result').innerHTML = `<div class="verdict ok">本轮重练结束，还剩 ${remain} 道错题。<br>
      <button class="btn ghost" style="margin-top:10px" onclick="location.reload()">返回</button></div>`;
    return;
  }
  const item = retryQueue[retryIndex];
  const { kind, snapshot } = item;
  $('qTitle').textContent = `错题重练 ${retryIndex + 1}/${retryQueue.length}`;
  $('result').classList.add('hidden');
  $('result').innerHTML = '';
  state.answered = false;
  state.retryActive = true;
  state.retryKey = item.key;
  $('hdr').textContent = '';
  $('riverBox').classList.add('hidden');
  $('scoreBox').classList.add('hidden');
  if ($('betaBox')) $('betaBox').classList.add('hidden');
  if ($('pickArea')) $('pickArea').innerHTML = '';
  $('options').innerHTML = '';

  if (kind === 'attack') {
    const q = snapshot;
    const res = analyze(q.hand, 0, { doraTiles: q.doraTiles, roundWind: q.roundWind, seatWind: q.seatWind });
    if (!res) { retryIndex++; return showRetryQuestion(); }
    const full = { ...q, analysis: res };
    state.question = full;
    state.isDefense = false;
    renderGameInfo(full);
    renderHand(full.hand);
    renderOptions(full);
    return;
  }
  if (kind === 'defense') {
    state.question = snapshot;
    state.isDefense = true;
    $('riverBox').classList.remove('hidden');
    if ($('riverLabel')) $('riverLabel').textContent = '立直家的牌河：';
    renderDefense(snapshot);
    return;
  }
  if (kind === 'tenpai') {
    state.question = snapshot;
    renderTenpaiQuestion(snapshot);
    return;
  }
  if (kind === 'riichi') {
    renderRiichiQuestion(snapshot);
    return;
  }
  if (kind === 'score') {
    renderScoreQuestion(snapshot);
    return;
  }
  if (kind === 'meld') {
    $('riverBox').classList.remove('hidden');
    if ($('riverLabel')) $('riverLabel').textContent = '对手打出：';
    renderMeldQuestion(snapshot);
    return;
  }
  if (kind === 'value') {
    renderValueQuestion(snapshot);
    return;
  }
  if (kind === 'melded') {
    renderMeldedQuestion(snapshot);
    return;
  }
  // 未知题型：跳过，避免卡死
  retryIndex++;
  showRetryQuestion();
}

/* ---------- 打点题 ---------- */

function renderValueQuestion(forced) {
  const q = forced || generateValueQuestion();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  state.question = q;
  const box = $('options');
  box.innerHTML = '';
  const handBox = $('hand');
  handBox.innerHTML = '';

  const info = $('gameInfo');
  if (info) info.innerHTML = `<span>宝牌指示 ${tileHtml(q.doraIndicator)} → 宝牌 ${tileHtml(q.dora)}</span><span>（两手都已立直）</span>`;

  // 渲染两手
  for (let k = 0; k < 2; k++) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'width:100%;margin:8px 0';
    const label = document.createElement('div');
    label.className = 'tileLabel';
    label.textContent = `第 ${k + 1} 手`;
    wrap.appendChild(label);
    const row = document.createElement('div');
    row.className = 'hand';
    for (let i = 0; i < 34; i++) for (let m = 0; m < q.hands[k][i]; m++) row.appendChild(tileImg(i, { small: true }));
    wrap.appendChild(row);
    handBox.appendChild(wrap);
  }

  for (const n of [1, 2]) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.textContent = `第 ${n} 手更高`;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const el of box.children) el.disabled = true;
      const ok = n === q.answer;
      b.classList.add(ok ? 'best' : 'bad');
      const r = q.results;
      renderReview({
        ...(ok ? { score: 100, tier: 'S' } : { score: 40, tier: 'D' }),
        reason: ok ? '正确' : `第 ${q.answer} 手更高`,
        details: `<div class="hint" style="margin-top:8px">
          第 1 手：${r[0].han} 番 ${r[0].fu} 符（${r[0].yaku.join('、')}）<br>
          第 2 手：${r[1].han} 番 ${r[1].fu} 符（${r[1].yaku.join('、')}）<br><br>
          宝牌是 ${tileHtml(q.dora)}，手里有几张宝牌会直接加番。</div>`,
      });
      recordAnswer({
        hand: '', correct: ok, picked: `第 ${n} 手`, best: `第 ${q.answer} 手`,
        category: '打点', loseTotal: 0, lost: [], kind: 'value', snapshot: q,
        poolKey: `value:${q.hands[0].join(',')}|${q.hands[1].join(',')}|${q.dora}`,
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    box.appendChild(b);
  }
}


/* ---------- 副露后进攻 ---------- */

function renderMeldedQuestion(forced) {
  const q = forced || generateMeldedQuestion();
  if (!q) {
    $('result').classList.remove('hidden');
    $('result').innerHTML = '<div class="verdict ng">生成失败，再点一次。</div>';
    return;
  }
  state.question = q;
  const info = $('gameInfo');
  if (info) info.innerHTML = `<span>已有 1 个${q.meldType}（对手牌）</span><span style="color:var(--warn)">已失去立直资格</span>`;
  const hb = $('hand');
  hb.innerHTML = '';
  for (let i = 0; i < 34; i++) for (let k = 0; k < q.hand[i]; k++) hb.appendChild(tileImg(i, { small: true }));
  const box = $('options');
  box.innerHTML = '';
  state.optionMap = new Map();
  for (const o of q.options) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.innerHTML = tileHtml(o.discard) + `<span style="margin-left:6px">${o.shanten} 向听</span>`;
    b.onclick = () => {
      if (state.answered) return;
      state.answered = true;
      for (const el of box.children) el.disabled = true;
      const ok = o.discard === q.best.discard;
      b.classList.add(ok ? 'best' : 'bad');
      const sc = scoreDiscard(
        { ...o, discardName: tileName(o.discard) },
        { ...q.best, discardName: q.bestName, doraCount: 0, yakuCount: 0 }
      );
      renderReview({
        ...sc,
        details: `<div class="hint" style="margin-top:8px">${q.options.map((x) => `${tileHtml(x.discard)} ${x.shanten} 向听 / 进张 ${x.total}`).join('<br>')}</div>`,
      });
      recordAnswer({
        hand: '', correct: ok, picked: tileName(o.discard), pickedIdx: o.discard,
        best: q.bestName, bestIdx: q.best.discard,
        category: '副露进攻', loseTotal: sc.loseTotal || 0, lost: [], kind: 'melded', snapshot: q,
        poolKey: `melded:${q.hand.join(',')}|${q.meldType}`,
      });
      bumpToday();
      renderStats();
      $('nextBtn').textContent = '下一题';
    };
    box.appendChild(b);
  }
}


/* ---------- 模拟对局 ---------- */

let sim = null;

function startSim(playerCount) {
  // 把设置里的规则开关带进对局，并按 AI 速度换算思考时间
  const spd = Number(settings.aiSpeed ?? 50);
  const aiDelay = Math.round(20 + (100 - spd) * 5); // 0 → 520ms，50 → 270ms，100 → 20ms
  sim = new SimGame(playerCount, {
    aiDelay,
    // 能荣和时先问玩家（荣和 / 见逃），而不是自动和
    ronPrompt: true,
    rules: {
      sanmaTsumo: settings.sanmaTsumo || 'split',
      renhou: !!settings.renhou,
      kiriageMangan: !!settings.kiriageMangan,
      doubleYakuman: !!settings.doubleYakuman,
      nagashiMangan: !!settings.nagashiMangan,
      kuikae: settings.kuikae !== false,
    },
  });
  $('simTitle').textContent = playerCount === 3 ? '三麻模拟' : '四麻模拟';
  renderSim();
}

function renderSim() {
  if (!sim) return;
  $('simState').textContent = sim.over ? '结束' : `${sim.roundLabel()} ${sim.honba}本场 · ${sim.kyotaku}供托`;
  $('simMsg').textContent = sim.message || '';
  // 把 AI 刚才的押引判断也显示出来，方便学着读对手
  const note = sim.lastAiNote;
  if (note && note.seat !== sim.me && sim.phase === 'discard') {
    const label = note.action === 'fold' ? '弃和' : note.action === 'guard' ? '守备' : '推进';
    $('simMsg').textContent = `${sim.message || ''}（${sim.seatName(note.seat)}判断：${label} · ${note.reason}）`;
  }

  // 牌河
  const rivers = $('simRivers');
  rivers.innerHTML = '';
  for (let i = 0; i < sim.playerCount; i++) {
    if (i === sim.me) continue;
    const row = document.createElement('div');
    row.style.marginBottom = '4px';
    row.innerHTML = sim.seatName(i) + '：' + (sim.players[i].river.map((t) => tileHtml(t, 'small')).join('') || '（空）');
    rivers.appendChild(row);
  }

  // 副露
  const mb = $('simMelds');
  mb.innerHTML = '';
  for (const m of sim.players[sim.me].melds) {
    for (const t of m.tiles) mb.appendChild(tileImg(t, { small: true }));
    const gap = document.createElement('span');
    gap.style.width = '6px';
    mb.appendChild(gap);
  }

  // 手牌
  const hb = $('simHand');
  hb.innerHTML = '';
  const me = sim.players[sim.me];
  const hand = me.hand;
  const myRiichi = me.riichi;
  // 立直宣言那一巡仍可以从手里挑一张（只要保持听牌），之后只能摸切
  const riichiPending = !!me.riichiDiscardPending;
  const drawnNorm = me.drawn === null || me.drawn === undefined ? -1 : (AKA_TO_NORMAL[me.drawn] ?? me.drawn);
  const canAct = !sim.over && sim.phase === 'discard' && sim.turnSeat === sim.me;
  if ($('simHandLabel')) {
    if (sim.phase === 'claim') $('simHandLabel').textContent = '先选下面的响应（吃 / 碰 / 杠 / 过）';
    else if (sim.phase === 'north' && sim.turnSeat === sim.me) $('simHandLabel').textContent = '摸到北了：可以拔北，也可以留着';
    else if (myRiichi && !riichiPending) $('simHandLabel').textContent = '已立直（只能打出刚摸到的牌）';
    else if (myRiichi && riichiPending) $('simHandLabel').textContent = '立直宣言：打出一张能保持听牌的牌';
    else $('simHandLabel').textContent = '你的手牌（点一张打出）';
  }
  if (canAct) {
    hand.forEach((t) => {
      const face = AKA_TO_NORMAL[t] ?? t;
      const isDrawn = !myRiichi || riichiPending || face === drawnNorm;
      const img = tileImg(t, { pick: isDrawn });
      if (!isDrawn) img.style.opacity = '0.35';
      img.onclick = () => {
        if (!sim.discard(sim.me, t)) { $('simMsg').textContent = sim.message; return; }
        renderSim();
        // AI 回合由 setTimeout 推进
        scheduleSimTick();
      };
      hb.appendChild(img);
    });
  } else {
    for (const t of hand) hb.appendChild(tileImg(t, { small: true }));
  }

  // 点数与状态
  const sc = $('simScores');
  if (sc && sim.players) {
    sc.innerHTML = sim.players.map((p, i) => {
      const name = sim.seatName(i);
      const tags = [p.riichi ? '<b style="color:#ffb648">立直</b>' : '', p.melds.length ? `${p.melds.length}副露` : ''].filter(Boolean).join(' ');
      return `<div class="rowline"><span>${name}${i === sim.dealer ? '（庄）' : ''}</span><span>${p.score}${tags ? ' · ' + tags : ''}</span></div>`;
    }).join('');
  }

  // 我的操作（立直 / 拔北）
  const actBox = $('simActions');
  const actOpts = $('simActionOpts');
  if (actBox && actOpts) {
    actOpts.innerHTML = '';
    let has = false;
    const canRiichi = !sim.over && sim.phase === 'discard' && sim.turnSeat === sim.me && sim.canDeclareRiichi(sim.me);
    if (canRiichi) {
      has = true;
      const b = document.createElement('button');
      b.className = 'opt act-riichi';
      b.textContent = '立直';
      b.onclick = () => {
        if (!sim.declareRiichi(sim.me)) {
          $('simMsg').textContent = sim.message || '现在不能立直';
          return;
        }
        renderSim();
      };
      actOpts.appendChild(b);
    }
    if (sim.phase === 'north' && sim.turnSeat === sim.me) {
      has = true;
      const b = document.createElement('button');
      b.className = 'opt act-north';
      b.innerHTML = `拔北 ${tileHtml(30)}`;
      b.onclick = () => { sim.doNorth(); renderSim(); scheduleSimTick(); };
      actOpts.appendChild(b);
    }
    // 暗杠
    const ankans = sim.getAvailableAnkan ? sim.getAvailableAnkan() : [];
    for (const a of ankans) {
      has = true;
      const b = document.createElement('button');
      b.className = 'opt act-kan';
      b.innerHTML = `暗杠 ${tileHtml(a.tile)}`;
      b.onclick = () => { sim.doAnkan(a.tile); renderSim(); scheduleSimTick(); };
      actOpts.appendChild(b);
    }
    // 加杠
    const kakans = sim.getAvailableKakan ? sim.getAvailableKakan() : [];
    for (const k of kakans) {
      has = true;
      const b = document.createElement('button');
      b.className = 'opt act-kan';
      b.innerHTML = `加杠 ${tileHtml(k.tile)}`;
      b.onclick = () => { sim.doKakan(k.tile); renderSim(); scheduleSimTick(); };
      actOpts.appendChild(b);
    }
    actBox.classList.toggle('hidden', !has);
  }

  // 响应选项
  const claimBox = $('simClaim');
  const claimOpts = $('simClaimOpts');
  // 三麻拔北
  if (sim.phase === 'north' && sim.turnSeat === sim.me) {
    claimBox.classList.remove('hidden');
    claimOpts.innerHTML = '';
    const bNorth = document.createElement('button');
    bNorth.className = 'opt act-north';
    bNorth.innerHTML = `拔北 ${tileHtml(30)}`;
    bNorth.onclick = () => { sim.doNorth(); renderSim(); scheduleSimTick(); };
    claimOpts.appendChild(bNorth);
    const bKeep = document.createElement('button');
    bKeep.className = 'opt act-pass';
    bKeep.textContent = '不拔北';
    bKeep.onclick = () => { sim.phase = 'discard'; sim.message = '你摸牌了，请打出一张'; renderSim(); };
    claimOpts.appendChild(bKeep);
  } else if (sim.phase === 'claim' && sim.pendingClaims) {
    claimBox.classList.remove('hidden');
    claimOpts.innerHTML = '';
    for (const o of sim.pendingClaims.options) {
      const b = document.createElement('button');
      b.className = 'opt';
      b.className = 'opt ' + (o.action === 'pon' ? 'act-pon' : o.action === 'kan' ? 'act-kan' : o.action === 'chi' ? 'act-chi' : o.action === 'ron' ? 'act-ron' : 'act-pass');
      b.innerHTML = o.action === 'pass' ? '过' : `${o.label} ${tileHtml(o.tile)}`;
      b.onclick = () => {
        sim.doClaim(o);
        renderSim();
        scheduleSimTick();
      };
      claimOpts.appendChild(b);
    }
  } else {
    claimBox.classList.add('hidden');
  }

  if (sim.over) {
    const box = $('simClaim');
    box.classList.remove('hidden');
    const win = sim.finishedBy === 'tsumo' || sim.finishedBy === 'ron';
    let detail = `<div class="verdict ${win ? 'ok' : 'ng'}" style="width:100%">${sim.message}</div>`;
    if (win && sim.result) {
      detail += `<div class="hint" style="width:100%;margin-top:6px">
        役种：${sim.result.yaku.join('、')}<br>
        ${sim.result.han} 番 ${sim.result.fu} 符 · ${sim.result.points} 点</div>`;
    }
    // 燕返：立直宣言牌被荣和 → 专门公告 + 讲解
    if (sim.yanagiri) {
      detail += `<div class="hint" style="width:100%;margin-top:6px;border-left:3px solid var(--accent);padding-left:8px">
        <b>燕返</b>：${sim.seatName(sim.yanagiriSeat)}立直宣言的那张牌被荣和。<br>
        立直是在宣言牌出手之后才成立的，所以宣言牌本身放铳时立直不成立 —— 这根立直棒（1000 点）退回宣言者，
        场上的其他供托仍归和牌者。<br>
        实战意义：宣言牌如果是危险牌（中张、别人染手的色、立直者听牌线上的筋牌），对手可以故意荣和它来破立直，
        所以立直前要先看自己准备打的这张牌安不安全。</div>`;
    }
    if (sim.players) {
      detail += `<div class="hint" style="width:100%;margin-top:6px">立直：${sim.players.map((p, i) => (p.riichi ? sim.seatName(i) : null)).filter(Boolean).join('、') || '无'}</div>`;
    }
    // 非终局：可以进入下一局
    if (sim.finishedBy !== 'end') {
      detail += `<div class="row" style="width:100%;margin-top:10px"><button class="btn" id="simNextRound">下一局</button></div>`;
    } else {
      detail += `<div class="hint" style="width:100%;margin-top:10px">对局全部结束，点「重开」再来一局。</div>`;
    }
    // 顺位与点数结算（终局时给出最终顺位表）
    if (sim.finishedBy === 'end' && typeof sim.standings === 'function') {
      const rows = sim.standings().map((r) => `${r.rank}位 ${r.name} ${r.score} 点（${r.pt >= 0 ? '+' : ''}${r.pt}）`);
      detail += `<div class="hint" style="width:100%;margin-top:8px;border-top:1px solid var(--line);padding-top:8px">
        <b>最终顺位</b>（持有点 + 顺位马）<br>${rows.join('<br>')}</div>`;
    } else {
      const ranked = sim.players.map((p, i) => ({ i, s: p.score })).sort((a, b) => b.s - a.s);
      detail += `<div class="hint" style="width:100%;margin-top:8px">当前顺位：${ranked.map((r, k) => `${k + 1}位 ${sim.seatName(r.i)} ${r.s}`).join(' · ')}</div>`;
    }
    $('simClaimOpts').innerHTML = detail;
    const nb = $('simNextRound');
    if (nb) nb.onclick = () => {
      if (!sim) return;
      sim.nextRound();
      renderSim();
      scheduleSimTick();
    };
  }
}

let simTimer = null;
/** 是否还需要轮询重绘（等 AI 出牌 / 等补牌定时器） */
function simNeedsTick() {
  if (!sim || sim.over) return false;
  // 等玩家点响应按钮
  if (sim.phase === 'claim') return false;
  if (sim.phase === 'north' && sim.turnSeat === sim.me) return false;
  // 玩家该打牌了
  if (sim.phase === 'discard' && sim.turnSeat === sim.me) return false;
  return true;
}

function scheduleSimTick() {
  if (simTimer) clearTimeout(simTimer);
  simTimer = null;
  if (!simNeedsTick()) { renderSim(); return; }
  simTimer = setTimeout(() => {
    simTimer = null;
    if (!sim) return;
    try {
      renderSim();
    } catch (e) {
      if ($('simMsg')) $('simMsg').textContent = `渲染出错：${e && e.message ? e.message : e}`;
    }
    scheduleSimTick();
  }, 120);
}

if ($('simRestart')) $('simRestart').onclick = () => startSim(sim ? sim.playerCount : 4);
if ($('simBack')) $('simBack').onclick = exitDrill;
