/**
 * 音效：用 Web Audio API 现场合成，不依赖任何音频文件。
 * 首次交互后才初始化（浏览器自动播放策略）。
 */
let ctx = null;
let enabled = true;

function ensure() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** 播放一个音 */
function tone(freq, duration, type = 'sine', gain = 0.08, delay = 0) {
  if (!enabled) return;
  const c = ensure();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

/** 答对 */
export function sfxCorrect() {
  tone(880, 0.12, 'sine', 0.07);
  tone(1320, 0.16, 'sine', 0.06, 0.09);
}

/** 答错 */
export function sfxWrong() {
  tone(200, 0.18, 'sawtooth', 0.05);
  tone(150, 0.22, 'sawtooth', 0.04, 0.1);
}

/** 打牌 */
export function sfxTile() {
  tone(600, 0.05, 'triangle', 0.05);
}

/** 摸牌 */
export function sfxDraw() {
  tone(520, 0.06, 'sine', 0.04);
}

/** 碰吃杠 */
export function sfxCall() {
  tone(440, 0.08, 'square', 0.05);
  tone(660, 0.09, 'square', 0.045, 0.07);
}

/** 立直 */
export function sfxRiichi() {
  tone(700, 0.1, 'sine', 0.07);
  tone(900, 0.12, 'sine', 0.06, 0.1);
  tone(1200, 0.18, 'sine', 0.05, 0.2);
}

/** 和牌 */
export function sfxWin() {
  [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'sine', 0.07, i * 0.1));
}

/** 开关 */
export function setSfxEnabled(v) {
  enabled = !!v;
}
export function isSfxEnabled() {
  return enabled;
}
