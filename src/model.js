// 模型默认值与内置示例
import { MATERIALS } from './tables.js';
let uid = 0;
export const newId = () => 'e' + Date.now().toString(36) + (uid++).toString(36);
export const material = key => ({ key, E: 206, G: 80, psi: MATERIALS[key].kind === 'alloy' ? 0.25 : 0.1, ...MATERIALS[key] });

export const base = () => ({
  title: '轴的强度校核', shaft: [{ L: 400, d: 50, d0: 0, r: 0 }],
  support: { type: 'simple', a: 0, b: 400, thrust: 'a' }, mat: material('45t'),
  allow: { mode: 'ns', sigma: 160, ns: 2.5, y: 0.2, phi: 1 }, approxW: false, alphaT: 0.6, torqueCycle: 'pulse',
  surface: 'turn', Sreq: 1.5, kForm: 'pu', overrides: {}, loads: [], feats: [],
  view: 'full', detail: false, figs: {}, figFs: 1,
  yPositive: 'up', diagramPositive: 'up', showShear: false,
  checks: { th3: true, th4: true, eqM: true, fatigue: true, stiff: false },
});

// 预设只改校核方法，不替换当前轴、材料、许用值、载荷和刚度选项。
export const STYLES = {
  mechanics: { name: '材料力学', approxW: false, kForm: 'liu', checks: { th3: true, th4: true, eqM: false, fatigue: false } },
  design: { name: '机械设计', approxW: true, kForm: 'pu', checks: { th3: false, th4: false, eqM: true, fatigue: true } },
};
export function applyStyle(m, key) {
  const style = STYLES[key];
  Object.assign(m.checks, style.checks);
  m.approxW = style.approxW;
  m.kForm = style.kForm;
  return m;
}
// 以实际选项为准，兼容没有风格字段的存档，单项改动后也不会误标风格。
export function styleOf(m) {
  return Object.keys(STYLES).find(key => {
    const s = STYLES[key];
    return s.approxW === m.approxW && (!s.checks.fatigue || s.kForm === m.kForm)
      && Object.entries(s.checks).every(([k, v]) => m.checks[k] === v);
  });
}

// 模型和求解器固定向上为正；换坐标时只换算输出分量，不翻转载荷。
export const ySign = m => m.yPositive === 'down' ? -1 : 1;

// 读档时转换旧的带符号文字键。只处理受力图和计算简图，内力图的正负号有物理含义。
export function readFigures(figs = {}) {
  const styleOK = a => a && typeof a === 'object' && !Array.isArray(a)
    && (a.color === undefined || (typeof a.color === 'string' && /^#[\da-f]{6}$/i.test(a.color)))
    && (a.size === undefined || (Number.isFinite(a.size) && a.size >= 8 && a.size <= 32));
  const textOK = s => typeof s === 'string' && !!s.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s);
  const validMark = a => styleOK(a) && [a.x, a.y, a.height].every(Number.isFinite) && a.height > 0
    && (a.kind === 'text' ? textOK(a.text) : ['arrow', 'line', 'rect', 'ellipse'].includes(a.kind)
      && [a.x2, a.y2, a.width].every(Number.isFinite) && a.width > 0 && a.width <= 6);
  for (const [id, o] of Object.entries(figs)) {
    if ((o.marks !== undefined && (!Array.isArray(o.marks) || !o.marks.every(validMark)))
        || !Object.values(o.edits || {}).every(a => styleOK(a) && (a.text === undefined || textOK(a.text)))) {
      throw new Error('图中标注格式不正确');
    }
    if (id !== 'scene' && id !== 'loads') continue;
    for (const key of Object.keys(o.labels || {})) {
      if (!/^\*(F\*_(?:[AB][yz]|[xyz]\d+)_|q\*)=/.test(key)) continue;
      const unsigned = key.replace(/([=～])−/g, '$1');
      if (key === unsigned) continue;
      o.labels[unsigned] ??= o.labels[key];
      delete o.labels[key];
    }
  }
  return figs;
}

export const LOAD_DEFAULTS = {
  force: { label: '集中力', F: 2000, ang: 270 },
  dist: { label: '均布力', len: 100, q1: 10, q2: 10, ang: 270 },
  couple: { label: '集中力偶', M: 100, plane: 'V' },
  torque: { label: '扭矩', T: 200, auto: false },
  axial: { label: '轴向力', F: 1000 },
  ecc: { label: '偏心力', mode: 'trans', F: 1000, e: 60, ang: 0 },
  gear: { label: '齿轮', kind: 'spur', mode: 'T', d: 160, T: 200, P: 5, n: 240, Ft: 2500, Fr: 910, Fa: 0, sgn: 1, ang: 0, alpha: 20, beta: 12, hand: 'L', G: 0 },
  pulley: { label: '皮带轮', mode: 'T', D: 200, F1: 3000, F2: 1000, T: 200, k: 3, sgn: -1, ang: 270, G: 0 },
};
export function makeLoad(type, x, extra = {}) {
  const { label, ...d } = LOAD_DEFAULTS[type]; return { id: newId(), type, name: label, x, ...d, ...extra };
}

export const EXAMPLES = {
  bend: { name: '材料力学：皮带轮与齿轮的弯扭组合', make: () => {
    const m = applyStyle(base(), 'mechanics'); m.title = '传动轴弯扭组合强度校核';
    m.shaft = [{ L: 600, d: 55, d0: 0, r: 0 }]; m.support = { type: 'simple', a: 0, b: 450, thrust: 'a' };
    m.allow.mode = 'direct'; m.allow.sigma = 80;
    m.loads = [makeLoad('gear', 200, { name: '齿轮 1', mode: 'T', T: 300, d: 200, sgn: 1 }), makeLoad('pulley', 600, { name: '皮带轮 1', mode: 'auto', D: 250, k: 2 })];
    return m;
  } },
  reducer: { name: '机械设计：减速器输出轴（含疲劳校核）', make: () => {
    const m = applyStyle(base(), 'design'); m.title = '减速器输出轴的校核';
    m.shaft = [{ L: 60, d: 65, d0: 0, r: 2 }, { L: 70, d: 70, d0: 0, r: 2 }, { L: 12, d: 82, d0: 0, r: 2 }, { L: 70, d: 75, d0: 0, r: 2 }, { L: 50, d: 65, d0: 0, r: 1.6 }, { L: 82, d: 55, d0: 0, r: 0 }];
    m.support = { type: 'simple', a: 24, b: 236, thrust: 'a' };
    m.loads = [makeLoad('gear', 95, { name: '齿轮 1', mode: 'forces', d: 383.84, Ft: 5002, Fr: 1839, Fa: -713, sgn: 1, ang: 90 }), makeLoad('torque', 303, { name: '联轴器', auto: true })];
    m.feats = [{ id: newId(), type: 'key', name: '键槽 1', x: 68, len: 54, b: 20, t: 7.5, kind: 'A' }, { id: newId(), type: 'key', name: '键槽 2', x: 268, len: 64, b: 16, t: 6, kind: 'A' }];
    return m;
  } },
  cantilever: { name: '材料力学：悬臂曲柄轴（偏心力）', make: () => {
    const m = applyStyle(base(), 'mechanics'); m.title = '曲柄轴弯扭组合强度校核';
    m.shaft = [{ L: 150, d: 30, d0: 0, r: 0 }]; m.support = { type: 'fixL', a: 0, b: 150, thrust: 'a' };
    m.allow.mode = 'direct'; m.allow.sigma = 160;
    m.loads = [makeLoad('ecc', 150, { name: '偏心力 1', mode: 'trans', F: 1500, e: 140, ang: 0 })];
    return m;
  } },
};
