// 最小 DOM 垫片 + 集成测试：在不装 jsdom 的情况下把 app/main.js 跑起来，
// 逐个练法生成题目、点选项、检查错题池与重练流程。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 用 fileURLToPath 而不是 URL.pathname：路径里有中文时 pathname 会百分号编码
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');

const failures = [];
function check(label, fn) {
  try {
    fn();
  } catch (e) {
    failures.push(`${label}: ${e && e.stack ? e.stack.split('\n')[0] : e}`);
  }
}

/* ---------------- DOM 垫片 ---------------- */

class ClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  add(...cs) {
    cs.forEach((c) => c && this.set.add(c));
    this.sync();
  }
  remove(...cs) {
    cs.forEach((c) => this.set.delete(c));
    this.sync();
  }
  toggle(c, force) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c);
    else this.set.delete(c);
    this.sync();
    return on;
  }
  contains(c) {
    return this.set.has(c);
  }
  sync() {
    const cls = [...this.set];
    if (this.el.className) {
      const base = String(this.el.className).split(/\s+/).filter(Boolean);
      this.el._className = [...new Set([...base, ...cls])].join(' ');
    } else {
      this.el._className = cls.join(' ');
    }
  }
}

export const allCreated = [];

class El {
  constructor(tag = 'div', id = '') {
    this.tagName = String(tag).toUpperCase();
    this.id = id;
    this.children = [];
    this.classList = new ClassList(this);
    this.style = {
      setProperty(k, v) {
        this[k] = v;
      },
      removeProperty(k) {
        delete this[k];
      },
    };
    this.dataset = {};
    this._innerHTML = '';
    this._textContent = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.onclick = null;
    this.onchange = null;
    this.oninput = null;
    this._listeners = {};
    this.parentNode = null;
    allCreated.push(this);
  }
  get className() {
    return this._className || '';
  }
  set className(v) {
    this._className = String(v);
    this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(v) {
    this._innerHTML = String(v);
    // 简单的「去标签取文本」：让依赖 textContent 的判断在垫片里也能工作
    this._textContent = this._innerHTML
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    this.children = [];
    // 把模板里的 id 注册成新元素，后面的 $('id') 才能拿到
    for (const m of this._innerHTML.matchAll(/id="([A-Za-z0-9_-]+)"/g)) {
      const el = new El('div', m[1]);
      registry.set(m[1], el);
      this.children.push(el);
    }
  }
  get textContent() {
    return this._textContent;
  }
  set textContent(v) {
    this._textContent = String(v);
  }
  appendChild(el) {
    if (!el) return el;
    el.parentNode = this;
    this.children.push(el);
    if (el.id) registry.set(el.id, el);
    return el;
  }
  append(...els) {
    els.forEach((e) => this.appendChild(e));
  }
  removeChild(el) {
    this.children = this.children.filter((c) => c !== el);
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  insertBefore(el, ref) {
    const i = this.children.indexOf(ref);
    this.children.splice(i < 0 ? 0 : i, 0, el);
    return el;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const want = sel.replace(/^[.#]/, '');
    const isClass = sel.startsWith('.');
    return this.children.filter((c) => (isClass ? c.classList.contains(want) : c.id === want));
  }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  dispatch(type, ev = {}) {
    for (const fn of this._listeners[type] || []) fn({ target: this, ...ev });
    const handler = this['on' + type];
    if (typeof handler === 'function') handler({ target: this, ...ev });
  }
  click() {
    this.dispatch('click');
  }
  getBoundingClientRect() {
    return { width: 100, height: 100, top: 0, left: 0 };
  }
}

const registry = new Map();
// 用 index.html 里真实存在的 id 建初始元素
for (const m of HTML.matchAll(/id="([A-Za-z0-9_-]+)"/g)) {
  registry.set(m[1], new El('div', m[1]));
}

const FN_NAMES = ['attack', 'defense', 'score', 'meld', 'tenpai', 'riichi', 'value', 'melded', 'retry', 'sim4', 'sim3', 'eff'];
const TABS = ['practice', 'learn', 'analyze', 'stats', 'replay', 'settings'];
const fnNodes = FN_NAMES.map((fn) => {
  const el = new El('button');
  el.classList.add('fnBtn');
  el.dataset.fn = fn;
  return el;
});
const tabNodes = TABS.map((v) => {
  const el = new El('button');
  el.dataset.view = v;
  return el;
});
const themeNodes = ['dark', 'light', 'green', 'warm'].map((t) => {
  const el = new El('button');
  el.dataset.theme = t;
  return el;
});

const body = new El('body');
const documentElement = new El('html');
documentElement.style.setProperty = function (k, v) {
  this[k] = v;
};

const document = {
  body,
  documentElement,
  getElementById: (id) => registry.get(id) || null,
  createElement: (tag) => new El(tag),
  querySelector: (sel) => (sel === '.tabs' ? new El('div') : fnNodes.find((n) => n.dataset.fn) || new El('div')),
  querySelectorAll: (sel) => {
    if (sel === '.fnBtn') return fnNodes;
    if (sel === '.tabs button') return tabNodes;
    if (sel === '.themeBtn') return themeNodes;
    if (sel === '.opt') return allCreated.filter((e) => e.classList.contains('opt'));
    return [];
  },
  addEventListener() {},
};

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

globalThis.document = document;
globalThis.localStorage = localStorage;
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.confirm = () => false;
globalThis.alert = () => {};
globalThis.window = globalThis;
globalThis.scrollTo = () => {};
globalThis.window.scrollTo = () => {};
globalThis.Blob = class {
  constructor(parts) {
    this.parts = parts;
  }
};
globalThis.URL.createObjectURL = () => 'blob:stub';
globalThis.URL.revokeObjectURL = () => {};

/* ---------------- 测试 ---------------- */

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

await import('../app/main.js');
await tick(60);

function $(id) {
  return registry.get(id) || null;
}

function clickable() {
  const opts = [...($('options')?.children || [])].filter((e) => typeof e.onclick === 'function');
  const picks = [...($('pickArea')?.children || [])].filter((e) => typeof e.onclick === 'function');
  return [...opts, ...picks];
}

function answerOne() {
  const els = clickable();
  if (!els.length) throw new Error('没有可点的选项');
  els[0].onclick({ target: els[0] });
  return els.length;
}

const modes = ['attack', 'defense', 'score', 'meld', 'tenpai', 'riichi', 'value', 'melded'];
for (const mode of modes) {
  const node = fnNodes.find((n) => n.dataset.fn === mode);
  check(`进入练法 ${mode}`, () => node.onclick());
  await tick(40);
  check(`${mode} 题面有内容`, () => {
    const hand = $('hand');
    const opts = clickable();
    if ((!hand || !hand.children.length) && !opts.length) throw new Error('手牌和选项都是空的');
    if (!opts.length) throw new Error('没有可点选项');
  });
  check(`${mode} 答题不报错`, () => answerOne());
  await tick(20);
  check(`${mode} 有判定结果`, () => {
    const res = $('result');
    if (!res || (!res.innerHTML.trim() && !res.children.length)) throw new Error('result 为空');
  });
  // 回菜单
  check(`${mode} 返回菜单`, () => $('backBtn').onclick());
  await tick(20);
}

// 统计与错题：至少产生过错误记录
const pool = JSON.parse(localStorage.getItem('coach_wrong_v1') || '[]');
console.log(`错题池：${pool.length} 条（${[...new Set(pool.map((p) => p.kind))].join(',') || '空'}）`);
check('错题池带快照', () => {
  for (const p of pool) {
    if (!p.key) throw new Error('错题缺少 key：' + JSON.stringify(p).slice(0, 80));
    if (!p.snapshot) throw new Error('错题缺少 snapshot：' + p.kind);
  }
});

// 错题重练：每种题型都要能重画出来
const kinds = [...new Set(pool.map((p) => p.kind))];
check('重练入口', () => fnNodes.find((n) => n.dataset.fn === 'retry').onclick());
await tick(40);
let guard = 0;
while (guard++ < 40) {
  const els = clickable();
  if (!els.length) break;
  const title = $('qTitle')?.textContent || '';
  if (!/错题重练/.test(title)) break;
  check(`重练第 ${guard} 题可答`, () => answerOne());
  await tick(1600);
}

// 模拟对局：进入后应能推进到可操作状态
check('进入四麻模拟', () => fnNodes.find((n) => n.dataset.fn === 'sim4').onclick());
await tick(200);
check('模拟对局有手牌或已结束', () => {
  const hb = $('simHand');
  if (!hb || (!hb.children.length && !/结束/.test($('simState')?.textContent || ''))) {
    throw new Error('模拟手牌为空且未结束');
  }
});
// 真打几手：验证定时器链能把对局推进下去，且不出现内部错误
let played = 0;
let internalError = '';
let ended = false;
// 每手都等「轮到自己」再打，AI 行动是定时器驱动的，固定 sleep 会误判卡死
async function waitMyTurn(maxMs = 6000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const claimBox = $('simClaim');
    const claimBtns = [...($('simClaimOpts')?.children || [])].filter((e) => typeof e.onclick === 'function');
    if (claimBox && !claimBox.classList.contains('hidden') && claimBtns.length) {
      // 优先「过 / 见逃 / 不拔北」，让对局继续打；只剩「荣和」时就荣和（这一局结束）
      const passBtn = claimBtns.find((b) => /过|见逃|不拔北/.test(String(b.textContent || '')));
      if (passBtn) { passBtn.onclick(); return 'claim'; }
      claimBtns[0].onclick();
      return 'claim';
      return 'other';
    }
    const els = [...($('simHand')?.children || [])].filter((e) => typeof e.onclick === 'function');
    if (els.length) return els[0];
    if (/和了|自摸|流局|结束/.test($('simState')?.textContent || '')) return 'end';
    await tick(80);
  }
  return null;
}
for (let n = 0; n < 40 && played < 12; n++) {
  const got = await waitMyTurn();
  if (got === 'end') break;
  if (got === 'claim' || got === 'other') continue;
  if (!got) { throw new Error(`等了 6 秒还没轮到我（第 ${played} 手之后）`); }
  got.onclick();
  played++;
  await tick(120);
  const msg = $('simMsg')?.textContent || '';
  if (/内部错误|渲染出错/.test(msg)) { internalError = msg; break; }
  if (/和了|自摸|流局|结束/.test($('simState')?.textContent || '')) { ended = true; break; }
}
check('模拟对局能连续打牌（定时器链不断）', () => {
  if (internalError) throw new Error(internalError);
  // 有时 AI 很快就和牌/流局，这一局结束也算链路正常
  if (played < 3 && !ended) throw new Error(`只打出 ${played} 张就卡住了`);
});
check('退出模拟', () => $('simBack').onclick());

// 效率训练：连续摸打
check('进入效率训练', () => fnNodes.find((n) => n.dataset.fn === 'eff').onclick());
await tick(60);
check('效率训练可打牌', () => {
  const hb = $('effHand');
  const els = [...(hb?.children || [])].filter((e) => typeof e.onclick === 'function');
  if (!els.length) throw new Error('效率训练没有可点的牌');
  els[0].onclick();
});
await tick(20);

// 教学：每一章都要能打开，并且带牌例/表格/图示
check('教学每一章都能渲染', () => {
  const all = [];
  const walk = (el) => {
    for (const c of el.children || []) {
      if (c.classList.contains('lessonItem')) all.push(c);
      walk(c);
    }
  };
  walk($('learnList'));
  if (all.length < 2) throw new Error(`目录只有 ${all.length} 章`);
  for (const it of all) {
    it.onclick();
    const d = $('learnDetail');
    const html = d && d.innerHTML ? d.innerHTML : '';
    if (html.length < 400) throw new Error('章节内容太短：' + (it.innerHTML || '').slice(0, 40));
    if (!/tileRow|lessonTable|lessonFig|lessonNote/.test(html)) {
      throw new Error('章节没有牌例/表格/图示：' + (it.innerHTML || '').slice(0, 40));
    }
    if (/undefined|NaN/.test(html)) throw new Error('章节里有 undefined/NaN：' + (it.innerHTML || '').slice(0, 40));
  }
  // 四个层级都能切换
  const levelBtns = [];
  const walk2 = (el) => {
    for (const c of el.children || []) {
      if (c.classList.contains('levelBtn')) levelBtns.push(c);
      walk2(c);
    }
  };
  walk2($('learnList'));
  if (levelBtns.length !== 4) throw new Error(`分级按钮 ${levelBtns.length} 个（应为 4）`);
  for (const b of levelBtns) {
    b.onclick();
    const all2 = [];
    const walk3 = (el) => {
      for (const c of el.children || []) {
        if (c.classList.contains('lessonItem')) all2.push(c);
        walk3(c);
      }
    };
    walk3($('learnList'));
    if (all2.length < 2) throw new Error('某个层级没有课程');
  }
});

// 分析页
check('分析页解析手牌', () => {
  $('handInput').value = '123456m789p11234s';
  $('analyzeBtn').onclick();
  if (!/最优打法/.test($('analyzeOut').innerHTML)) throw new Error('分析结果为空');
});

// 牌谱解析（十局牌谱的事件格式）
check('牌谱页跑通', () => {
  $('replayText').value = JSON.stringify({ tag: 'start_game' }) + '\n' + JSON.stringify({ tag: 'end_game' });
  $('replayBtn').onclick();
  if (!$('replayMsg').textContent) throw new Error('没有提示信息');
});

console.log(`\nui.test.mjs: ${failures.length ? '有失败' : '全部通过'}`);
if (failures.length) {
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
}
