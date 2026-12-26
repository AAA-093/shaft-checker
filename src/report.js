// 由模型与计算结果生成报告块。文字中的 $…$ 为公式。
import { distPart, internalAt, segAt, surfaceName } from './calc.js';
import { diagramKeys, figDiagrams, figLoads, figScene, figShaft, letters } from './figs.js';
import { STYLES, styleOf, ySign } from './model.js';
import { parseTex } from './tex.js';
import { FIT, KEY, SB, SURFACES } from './tables.js';

/** 数字 → TeX（4 位有效数字） */
export function N(v, sig = 4) {
  if (!Number.isFinite(v)) return '\\text{—}';
  if (Math.abs(v) < 1e-9) return '0';
  const a = Math.abs(v);
  if (a >= 1e7 || a < 1e-3) { const e = Math.floor(Math.log10(a)), q = +(v / 10 ** e).toPrecision(sig); return `${q}\\times 10^{${e}}`; }
  return String(a >= 1000 ? Math.round(v) : +v.toPrecision(sig));
}

// 仅当舍入会让不同的 S 和 [S] 显示成同一个数时，增加足以区分它们的有效位数。
export function safetyNumber(value, other, format = N) {
  const shown = format(value);
  if (value === other || !Number.isFinite(other) || shown !== format(other)) return shown;
  let digits = 4;
  while (digits < 17 && value.toPrecision(digits) === other.toPrecision(digits)) digits++;
  const precise = String(+value.toPrecision(digits));
  return format === N ? precise.replace(/e\+?(-?\d+)$/, '\\times 10^{$1}') : precise;
}

const U = u => `\\,\\mathrm{${u}}`, abs = Math.abs;
const sq = v => (v < -1e-9 ? `\\left(${N(v)}\\right)^{2}` : `${N(v)}^{2}`);
const signed = (v, body) => (v < -1e-9 ? '-' : '+') + body;
const lead = s => s.replace(/^\+/, '') || '0';

/** 已知量按原值书写（不四舍五入成 4 位） */
const G = v => String(+(+v).toPrecision(8));
const neg = (v, f = N) => (v < 0 ? `\\left(${f(v)}\\right)` : f(v));
/** 一组代数项 [{ v: 值, s: 代入式 }] → 代入式与逐项乘积 */
const sum = t => ({ sub: lead(t.map(q => signed(q.v, q.s)).join('')), ev: lead(t.map(q => signed(q.v, N(abs(q.v)))).join('')) });

/** 公式的大致排版宽度（以一个数字为 1） */
function texWidth(q) {
  if (typeof q === 'string') q = parseTex(q);
  if (q.t === 'row') return q.c.reduce((a, c) => a + texWidth(c), 0);
  if (q.t === 'frac') return Math.max(texWidth(q.a), texWidth(q.b)) + 0.5;
  if (q.t === 'sqrt' || q.t === 'paren') return texWidth(q.a) + 1.5;
  if (q.t === 'script') return texWidth(q.a) + 0.7 * Math.max(q.sub ? texWidth(q.sub) : 0, q.sup ? texWidth(q.sup) : 0);
  return q.k === 'text' ? 2 * q.s.length : q.k === 'o' ? (/^\s$/.test(q.s) ? 0.4 : 1.7) : q.s.length * 1.1;
}
/** 写一条计算。简要：公式=代入=结果；详细：公式=代入=逐步演算=结果，一行放不下时在等号处换行 */
function writer(b, detail) {
  const p = text => b.push({ t: 'p', text }), eq = (...a) => a.forEach(tex => b.push(detail ? { t: 'eq', tex, ind: 2 } : { t: 'eq', tex }));
  function calc(lhs, sym, given, steps, result) {
    if (!detail) return eq([lhs, sym, steps[0], result].filter(Boolean).join('='));
    if (given) p(`代入 ${given}：`);
    const parts = [sym, ...steps, result].filter((q, i, l) => q && q !== l[i - 1]), lines = [lhs]; let w = texWidth(lhs);
    for (const q of parts) { const d = texWidth(q) + 1.7; if (w + d > 64 && !(lines.length === 1 && lines[0] === lhs)) { lines.push(`=${q}`); w = d + 4; } else { lines[lines.length - 1] += `=${q}`; w += d; } }
    lines.forEach((tex, i) => b.push({ t: 'eq', tex, ind: i ? 4 : 2, more: i < lines.length - 1 }));
  }
  /** 同一内容只详算一次；再次出现时返回 true */
  const seen = new Set(), again = key => { if (!detail) return false; const q = seen.has(key); seen.add(key); return q; };
  return { b, detail, p, eq, calc, again };
}

function loadSteps(o, i, w, sy) {
  const { p, eq, calc, detail } = w, { l, v } = o, k = i + 1, T = abs(v.T || 0), s = Math.sign(v.T) || 1, th = (l.ang || 0) * Math.PI / 180, sn = Math.sin(th), cs = Math.cos(th), A = `${G(l.ang || 0)}^{\\circ}`;
  const where = `（$x=${G(l.x)}${U('mm')}$）`, NN = x => N(x) + U('N'), NM = x => N(x / 1e3) + U('N·m');
  /** F_y、F_z 由各力投影得到：list 为 [符号, 力的记号, 数值, 'sin'|'cos'|1] */
  const project = (Y, Z) => {
    if (sy < 0) Y = Y.map(([g, ...rest]) => [-g, ...rest]);
    if (!detail) return eq(`F_{y${k}}=${NN(sy * v.Fy)},\\quad F_{z${k}}=${NN(v.Fz)}`);
    for (const [c, list, res] of [['y', Y, sy * v.Fy], ['z', Z, v.Fz]]) {
      const val = f => (f === 'sin' ? sn : f === 'cos' ? cs : 1);
      calc(`F_{${c}${k}}`, lead(list.map(([g, q, , f]) => (g < 0 ? '-' : '+') + q + (f === 1 ? '' : `\\${f}\\theta`)).join('')), c === 'y' ? `$\\theta=${A}$，${list.map(([, q, F]) => `$${q}=${NN(F)}$`).join('，')}` : '',
        [lead(list.map(([g, , F, f]) => (g < 0 ? '-' : '+') + neg(F) + (f === 1 ? '' : `\\times\\${f} ${A}`)).join('')), lead(list.map(([g, , F, f]) => signed(g * F * val(f) || 0, N(abs(F * val(f))))).join(''))], NN(res));
    }
  };
  const couple = (sym, given, F, r) => {
    if (!v.MV && !v.MH) return;
    p('轴向力向轴线平移，附加力偶矩（顺时针为正）为'); const M = F * r;
    calc(`M_{e${k}}`, sym, given, [`${neg(F)}\\times ${G(r)}${U('N·mm')}`], NM(M));
    if (detail) { calc(`M_{eV${k}}`, `M_{e${k}}\\sin\\theta`, '', [`${neg(M / 1e3)}\\times\\sin ${A}`], NM(v.MV)); calc(`M_{eH${k}}`, `M_{e${k}}\\cos\\theta`, '', [`${neg(M / 1e3)}\\times\\cos ${A}`], NM(v.MH)); }
    else eq(`M_{eV${k}}=${NM(v.MV)},\\quad M_{eH${k}}=${NM(v.MH)}`);
  };
  const weight = l.G ? [[-1, 'G', l.G, 1]] : [];
  if (l.type === 'force') { p(`${k}. ${l.name}${where}：$F=${G(l.F)}${U('N')}$，方位角 $\\theta=${A}$。`); project([[1, 'F', l.F, 'sin']], [[1, 'F', l.F, 'cos']]); }
  if (l.type === 'dist') {
    const same = l.q1 === l.q2, Q = (l.q1 + l.q2) / 2 * l.len;
    p(`${k}. ${l.name}（$x=${G(l.x)}\\text{～}${G(l.x + l.len)}${U('mm')}$）：集度 $q=${same ? G(l.q1) : `${G(l.q1)}\\text{～}${G(l.q2)}`}${U('N/mm')}$，方位角 $\\theta=${A}$${detail ? '。' : `，合力 $F_{q}=${NN(Q)}$。`}`);
    if (detail) {
      calc(`F_{q${k}}`, same ? 'ql' : '\\frac{q_{1}+q_{2}}{2}l', `$l=${G(l.len)}${U('mm')}$`, [same ? `${neg(l.q1, G)}\\times ${G(l.len)}` : `\\frac{${G(l.q1)}+${neg(l.q2, G)}}{2}\\times ${G(l.len)}`], NN(Q));
      if (Q) { const xc = l.x + l.len * (l.q1 + 2 * l.q2) / 3 / (l.q1 + l.q2); calc('x_{C}', same ? 'x_{1}+\\frac{l}{2}' : 'x_{1}+\\frac{l}{3}\\times\\frac{q_{1}+2q_{2}}{q_{1}+q_{2}}', '', [same ? `${G(l.x)}+\\frac{${G(l.len)}}{2}` : `${G(l.x)}+\\frac{${G(l.len)}}{3}\\times\\frac{${G(l.q1)}+2\\times ${neg(l.q2, G)}}{${G(l.q1)}+${neg(l.q2, G)}}`], N(xc) + U('mm')); }
      eq(`F_{y${k}}=${sy < 0 ? '-' : ''}F_{q${k}}\\sin ${A}=${NN(sy * Q * sn)},\\quad F_{z${k}}=F_{q${k}}\\cos ${A}=${NN(abs(Q * cs) < 1e-9 ? 0 : Q * cs)}`);
    }
  }
  if (l.type === 'couple') p(`${k}. ${l.name}${where}：作用在${l.plane === 'V' ? '铅垂' : '水平'}面内，$M_{e}=${G(l.M)}${U('N·m')}$（顺时针为正）。`);
  if (l.type === 'torque') p(`${k}. ${l.name}${where}：$T=${NM(v.T)}$${l.auto ? '（由扭矩平衡 $\\sum T=0$ 确定）' : ''}。`);
  if (l.type === 'axial') p(`${k}. ${l.name}${where}：$F_{x}=${G(l.F)}${U('N')}$（向右为正）。`);
  if (l.type === 'ecc') {
    p(`${k}. ${l.name}${where}：$F=${G(l.F)}${U('N')}$，偏心距 $e=${G(l.e)}${U('mm')}$，偏心臂方位角 $\\theta=${A}$，${l.mode === 'trans' ? '力垂直于偏心臂，向轴线平移后得横向力和扭矩' : '力平行于轴线'}。`);
    if (l.mode === 'trans') { project([[-1, 'F', l.F, 'cos']], [[1, 'F', l.F, 'sin']]); calc(`T_{${k}}`, 'Fe', '', [`${neg(l.F, G)}\\times ${G(l.e)}${U('N·mm')}`], NM(v.T)); } else couple('Fe', '', l.F, l.e);
  }
  if (l.type === 'gear') {
    p(`${k}. ${l.name}${where}：分度圆直径 $d=${G(l.d)}${U('mm')}$，啮合点方位角 $\\theta=${A}$。`);
    if (l.mode === 'P') calc('T', '9550\\frac{P}{n}', `$P=${G(l.P)}${U('kW')}$，$n=${G(l.n)}${U('r/min')}$`, [`9550\\times\\frac{${G(l.P)}}{${G(l.n)}}`], NM(T));
    if (l.mode === 'auto') p(`由扭矩平衡 $\\sum T=0$ 得 $T=${NM(T)}$。`);
    if (l.mode === 'forces' || l.mode === 'Ft') {
      if (l.mode === 'forces') eq(`F_{t}=${G(l.Ft)}${U('N')},\\quad F_{r}=${G(l.Fr)}${U('N')},\\quad F_{a}=${G(l.Fa)}${U('N')}`);
      calc('T', 'F_{t}\\frac{d}{2}', `$F_{t}=${G(l.Ft)}${U('N')}$，$d=${G(l.d)}${U('mm')}$`, [`${G(l.Ft)}\\times\\frac{${G(l.d)}}{2}`, `${N(T)}${U('N·mm')}`], NM(T));
    } else calc('F_{t}', '\\frac{2T}{d}', `$T=${NM(T)}=${N(T)}${U('N·mm')}$，$d=${G(l.d)}${U('mm')}$`, [`\\frac{2\\times ${N(T)}}{${G(l.d)}}`, `\\frac{${N(2 * T)}}{${G(l.d)}}`], NN(v.Ft));
    if (l.mode !== 'forces') {
      const h = l.kind === 'helical', al = l.alpha * Math.PI / 180, be = l.beta * Math.PI / 180, F = N(v.Ft), a = `${G(l.alpha)}^{\\circ}`, B = `${G(l.beta)}^{\\circ}`;
      if (h) { calc('F_{r}', '\\frac{F_{t}\\tan\\alpha_{n}}{\\cos\\beta}', `$F_{t}=${F}${U('N')}$，$\\alpha_{n}=${a}$，$\\beta=${B}$`, [`\\frac{${F}\\times\\tan ${a}}{\\cos ${B}}`, `\\frac{${F}\\times ${N(Math.tan(al))}}{${N(Math.cos(be))}}`], NN(v.Fr)); calc('F_{a}', 'F_{t}\\tan\\beta', '', [`${F}\\times\\tan ${B}`, `${F}\\times ${N(Math.tan(be))}`], NN(abs(v.Fa))); if (v.Fa) p(`轮齿为${l.hand === 'R' ? '右' : '左'}旋，按左右手定则，轴向力向${v.Fa > 0 ? '右' : '左'}。`); }
      else calc('F_{r}', 'F_{t}\\tan\\alpha', `$F_{t}=${F}${U('N')}$，$\\alpha=${a}$`, [`${F}\\times\\tan ${a}`, `${F}\\times ${N(Math.tan(al))}`], NN(v.Fr));
    }
    if (l.G) p(`计入零件自重 $G=${G(l.G)}${U('N')}$。`);
    p(detail ? `沿坐标轴分解。啮合点在 $\\theta=${A}$ 处，径向力指向轴心，圆周力垂直于半径且产生${s > 0 ? '正' : '负'}向扭矩：` : '沿坐标轴分解：');
    project([[-s, 'F_{t}', v.Ft, 'cos'], [-1, 'F_{r}', v.Fr, 'sin'], ...weight], [[s, 'F_{t}', v.Ft, 'sin'], [-1, 'F_{r}', v.Fr, 'cos']]);
    couple('F_{a}\\frac{d}{2}', `$F_{a}=${NN(v.Fa)}$（向右为正），$d=${G(l.d)}${U('mm')}$`, v.Fa, l.d / 2);
  }
  if (l.type === 'pulley') {
    p(`${k}. ${l.name}${where}：直径 $D=${G(l.D)}${U('mm')}$，带拉力方位角 $\\theta=${A}$（紧、松边近似平行）。`);
    if (l.mode === 'auto') p(`由扭矩平衡 $\\sum T=0$ 得 $T=${NM(T)}$。`);
    if (l.mode === 'F') calc('T', '\\left(F_{1}-F_{2}\\right)\\frac{D}{2}', `$F_{1}=${G(l.F1)}${U('N')}$，$F_{2}=${G(l.F2)}${U('N')}$`, [`\\left(${G(l.F1)}-${G(l.F2)}\\right)\\times\\frac{${G(l.D)}}{2}`, `${N(T)}${U('N·mm')}`], NM(T));
    else {
      p(`已知 $F_{1}/F_{2}=${G(l.k)}$，由 $T=(F_{1}-F_{2})D/2$ 得`);
      calc('F_{2}', `\\frac{2T}{D\\left(${G(l.k)}-1\\right)}`, `$T=${N(T)}${U('N·mm')}$，$D=${G(l.D)}${U('mm')}$`, [`\\frac{2\\times ${N(T)}}{${G(l.D)}\\times\\left(${G(l.k)}-1\\right)}`, `\\frac{${N(2 * T)}}{${N(l.D * (l.k - 1))}}`], NN(v.F2));
      calc('F_{1}', `${G(l.k)}F_{2}`, '', [`${G(l.k)}\\times ${N(v.F2)}`], NN(v.F1));
    }
    calc('F_{Q}', 'F_{1}+F_{2}', '', [`${N(v.F1)}+${N(v.F2)}`], NN(v.Q)); if (l.G) p(`计入零件自重 $G=${G(l.G)}${U('N')}$。`); project([[1, 'F_{Q}', v.Q, 'sin'], ...weight], [[1, 'F_{Q}', v.Q, 'cos']]);
  }
}

function torqueBalance(r, w) {
  const t = r.prims.filter(q => q.k === 'T' && !q.react); if (!t.length || !w.detail) return;
  w.p('**扭矩平衡校验**（右端看逆时针为正）：'); w.calc('\\sum T', '', '', [sum(t.map(q => ({ v: q.v / 1e3, s: N(abs(q.v / 1e3)) }))).sub], r.R.T ? `${N(-r.R.T / 1e3)}${U('N·m')}\\text{（由固定端平衡）}` : `0`);
}

function reactions(m, r, w) {
  const { p, eq, calc, detail, b } = w, simple = m.support.type === 'simple', o = simple ? m.support.a : m.support.type === 'fixL' ? 0 : r.L;
  for (const [pl, c, name] of [['V', 'y', '铅垂面'], ['H', 'z', '水平面']]) {
    const ext = r.prims.filter(q => !q.react && q.plane === pl); p(`**${name}：**${ext.length ? '' : '无外载荷，支反力为零。'}`); if (!ext.length) continue;
    // 力平衡按显示坐标投影，力矩平衡仍按图上实际方向取矩。
    const sign = pl === 'V' ? ySign(m) : 1;
    const mom = [], frc = [];
    for (const q of ext) {
      const F = q.k === 'F' ? q.v : q.k === 'Q' ? distPart(q, q.b).F : 0;
      const arm = q.k === 'F' ? q.x - o : q.k === 'Q' ? q.b - o - (F ? distPart(q, q.b).M / F : 0) : 0;
      if (F) { frc.push({ v: sign * F, s: N(abs(F)) }); if (abs(arm) > 1e-9) mom.push({ v: F * arm, s: `${N(abs(F))}\\times ${N(abs(arm))}` }); }
      if (q.k === 'M') mom.push({ v: -q.v, s: N(abs(q.v)) });
    }
    const join = (t, k = 's') => t.map(q => signed(q.v, k === 's' ? q.s : N(abs(q.v)))).join(''), minus = t => sum(t.map(q => ({ v: -q.v, s: q.s })));
    if (simple) {
      const l = m.support.b - m.support.a, B = `F_{B${c}}`, A = `F_{A${c}}`, RB = sign * r.R['FB' + c], RA = sign * r.R['FA' + c];
      const momentB = (sign < 0 ? '-' : '') + B;
      eq(`\\sum M_{A}=0:\\quad ${momentB}\\times ${G(l)}${join(mom)}=0`);
      if (detail) { if (mom.length) eq(`${momentB}\\times ${G(l)}${join(mom, 'v')}=0`); const q = sign < 0 ? sum(mom) : minus(mom); calc(B, '', '', [`\\frac{${q.sub}}{${G(l)}}`, `\\frac{${q.ev}}{${G(l)}}`, `\\frac{${N(RB * l)}}{${G(l)}}`], N(RB) + U('N')); }
      else eq(`${B}=${N(RB)}${U('N')}`);
      eq(`\\sum F_{${c}}=0:\\quad ${A}+${B}${join(frc)}=0`);
      if (detail) calc(A, '', '', [sum([...frc, { v: RB, s: N(abs(RB)) }].map(q => ({ v: -q.v, s: q.s }))).sub], N(RA) + U('N')); else eq(`${A}=${N(RA)}${U('N')}`);
      if (detail) p(`校核 $\\sum M_{B}=0$：$${lead(sum([{ v: -sign * RA * l, s: `${N(abs(RA))}\\times ${G(l)}` }, ...ext.map(q => { const F = q.k === 'F' ? q.v : q.k === 'Q' ? distPart(q, q.b).F : 0, x = q.k === 'Q' && F ? q.b - distPart(q, q.b).M / F : q.x; return q.k === 'M' ? { v: -q.v, s: N(abs(q.v)) } : { v: F * (x - m.support.b), s: `${N(abs(F))}\\times ${N(abs(x - m.support.b))}` }; }).filter(q => q.v)]).sub)}\\approx 0$，支反力正确。`);
    } else {
      eq(`\\sum F_{${c}}=0:\\quad F_{A${c}}${join(frc)}=0`); if (detail) calc(`F_{A${c}}`, '', '', [minus(frc).sub], N(sign * r.R['FA' + c]) + U('N')); else eq(`F_{A${c}}=${N(sign * r.R['FA' + c])}${U('N')}`);
      eq(`\\sum M_{A}=0:\\quad -M_{A${c}}${join(mom)}=0`); if (detail) calc(`M_{A${c}}`, '', '', [sum(mom).sub, sum(mom).ev + U('N·mm')], N(r.R['MA' + c] / 1e3) + U('N·m')); else eq(`M_{A${c}}=${N(r.R['MA' + c] / 1e3)}${U('N·m')}`);
    }
  }
  if (r.R.Fx) { p('**轴向：**'); eq(`\\sum F_{x}=0:\\quad F_{${r.R.thrust}x}${r.prims.filter(q => q.k === 'N' && !q.react).map(q => signed(q.v, N(abs(q.v)))).join('')}=0`, `F_{${r.R.thrust}x}=${N(r.R.Fx)}${U('N')}`); }
  if (r.R.T) { p('**扭转：**'); eq(`\\sum T=0:\\quad T_{A}=${N(r.R.T / 1e3)}${U('N·m')}`); }
  p('负号表示实际方向与坐标轴正向（力）或顺时针方向（力偶）相反。');
}

function momentTerms(r, pt, pl) {
  const t = [];
  for (const p of r.prims) {
    if (p.plane !== pl) continue;
    if (p.k === 'Q') { const d = distPart(p, pt.x); if (abs(d.F) > 1e-9) t.push({ v: d.M, s: `${N(abs(d.F))}\\times ${N(abs(d.M / d.F))}` }); continue; }
    if (!(pt.side === '-' ? p.x < pt.x - 1e-9 : p.x <= pt.x + 1e-9)) continue;
    if (p.k === 'F' && pt.x - p.x > 1e-9) t.push({ v: p.v * (pt.x - p.x), s: `${N(abs(p.v))}\\times ${N(pt.x - p.x)}` });
    if (p.k === 'M') t.push({ v: p.v, s: N(abs(p.v)) });
  }
  return t;
}
/** 某截面的 M_V、M_H、M、T、F_N */
function internalEqs(r, d, w) {
  const { calc, eq, detail } = w, M = Math.hypot(d.MV, d.MH);
  if (w.again(`I${d.x.toFixed(4)}|${N(d.MV)}|${N(d.MH)}|${N(d.T)}|${N(d.N)}`)) return w.p(`内力同前：$M=${N(M / 1e3)}${U('N·m')}$，$T=${N(d.T / 1e3)}${U('N·m')}$${d.N ? `，$F_{N}=${N(d.N)}${U('N')}$` : ''}。`);
  for (const [pl, v] of [['V', d.MV], ['H', d.MH]]) {
    const t = momentTerms(r, d, pl), q = sum(t);
    if (!detail) eq(`M_{${pl}}=${q.sub}=${N(v)}${U('N·mm')}`); else if (!t.length || abs(v) < 1e-3) eq(`M_{${pl}}=${t.length > 1 ? `${q.sub}=` : ''}0`); else calc(`M_{${pl}}`, '', '', [q.sub, t.length > 1 ? q.ev : ''], `${N(v)}${U('N·mm')}=${N(v / 1e3)}${U('N·m')}`);
  }
  if (detail && M < 1e-3) eq('M=0'); else calc('M', '\\sqrt{M_{V}^{2}+M_{H}^{2}}', '', [`\\sqrt{${sq(d.MV / 1e3)}+${sq(d.MH / 1e3)}}`, detail ? `\\sqrt{${N((d.MV / 1e3) ** 2)}+${N((d.MH / 1e3) ** 2)}}` : ''], `${N(M / 1e3)}${U('N·m')}`);
  if (detail) {
    for (const [k, nm, u, f] of [['T', 'T', 'N·m', 1e3], ['N', 'F_{N}', 'N', 1]]) {
      const t = r.prims.filter(q => q.k === k && (d.side === '-' ? q.x < d.x - 1e-9 : q.x <= d.x + 1e-9)).map(q => ({ v: q.v / f, s: N(abs(q.v / f)) }));
      if (k === 'T' || t.length) calc(nm, t.length ? `-\\sum ${k === 'T' ? 'T_{i}' : 'F_{xi}'}` : '', '', [t.length ? `-\\left(${sum(t).sub}\\right)` : `0${U(u)}`], t.length ? `${N(d[k] / f)}${U(u)}` : '');
    }
  } else eq(`T=${N(abs(d.T) / 1e3)}${U('N·m')}${d.N ? `,\\quad F_{N}=${N(d.N)}${U('N')}` : ''}`);
}
function sectionEqs(m, s, w) {
  if (w.again(`S${s.d}|${s.d0}|${s.key ? s.key.id : ''}`)) return w.p(`截面系数同前：$W=${N(s.W)}${U('mm')}^{3}$，$W_{t}=${N(s.Wt)}${U('mm')}^{3}$。`);
  const ho = s.d0 ? `\\left[1-\\left(\\frac{${G(s.d0)}}{${G(s.d)}}\\right)^{4}\\right]` : '', hs = s.d0 ? '\\left(1-\\alpha^{4}\\right)' : '', key = s.key;
  const kf = key ? '-\\frac{bt\\left(d-t\\right)^{2}}{2d}' : '', kn = key ? `-\\frac{${G(key.b)}\\times ${G(key.t)}\\times ${G(s.d - key.t)}^{2}}{2\\times ${G(s.d)}}` : '';
  const given = [`$d=${G(s.d)}${U('mm')}$`, s.d0 && `$\\alpha=d_{0}/d=${N(s.d0 / s.d)}$`, key && `$b=${G(key.b)}${U('mm')}$，$t=${G(key.t)}${U('mm')}$`].filter(Boolean).join('，');
  for (const [nm, c, val, gv] of [['W', m.approxW ? '0.1' : '\\frac{\\pi}{32}', s.W, given], ['W_{t}', m.approxW ? '0.2' : '\\frac{\\pi}{16}', s.Wt, '']])
    w.calc(nm, `${c}d^{3}${hs}${kf}`, gv, [`${c}\\times ${G(s.d)}^{3}${ho}${kn}`, w.detail && key ? `${N(val + s.cut)}-${N(s.cut)}` : ''], `${N(val)}${U('mm')}^{3}`);
}
function stressEqs(d, w) {
  const F = N(abs(d.N)), A = N(d.sec.A);
  if (d.N && w.detail) w.eq(`A=${A}${U('mm')}^{2}`);
  w.calc('\\sigma', `\\frac{M}{W}${d.N ? '+\\frac{\\left|F_{N}\\right|}{A}' : ''}`, '', [`\\frac{${N(d.M)}}{${N(d.sec.W)}}${d.N ? `+\\frac{${F}}{${A}}` : ''}`, w.detail && d.N ? `${N(d.sb)}+${N(d.sn)}` : ''], `${N(d.sigma)}${U('MPa')}`);
  w.calc('\\tau', '\\frac{T}{W_{t}}', '', [`\\frac{${N(abs(d.T))}}{${N(d.sec.Wt)}}`], `${N(d.tau)}${U('MPa')}`);
}
function theoryEq(d, k, w) {
  const c = k === 3 ? 4 : 3, alt = !d.N && !d.sec.key ? `=\\frac{\\sqrt{M^{2}+${k === 3 ? '' : '0.75'}T^{2}}}{W}` : '', v = k === 3 ? d.r3 : d.r4;
  w.calc(`\\sigma_{r${k}}`, `\\sqrt{\\sigma^{2}+${c}\\tau^{2}}${alt}`, '', [`\\sqrt{${N(d.sigma)}^{2}+${c}\\times ${N(d.tau)}^{2}}`, w.detail ? `\\sqrt{${N(d.sigma ** 2)}+${N(c * d.tau ** 2)}}` : ''], `${N(v)}${U('MPa')}`);
}
function ncaEq(m, d, w) {
  const Mc = d.Mca;
  w.calc('M_{ca}', '\\sqrt{M^{2}+\\left(\\alpha T\\right)^{2}}', '', [`\\sqrt{${N(d.M)}^{2}+\\left(${G(m.alphaT)}\\times ${N(abs(d.T))}\\right)^{2}}`], N(Mc) + U('N·mm'));
  w.calc('\\sigma_{ca}', '\\frac{M_{ca}}{W}', '', [`\\frac{${N(Mc)}}{${N(d.sec.W)}}`], N(d.ca) + U('MPa'));
}

/** 系数来源（仅详细过程）：写出查表与线性插值 */
function coefEqs(m, s, w) {
  const { p, calc } = w, sb = m.mat.sb, ov = m.overrides?.[s.id] || {}, f = m.feats.find(q => q.id === s.id), i = SB.findIndex(v => v >= sb);
  const table = (nm, row, final) => {
    if (i <= 0 || SB[i] === sb) return p(`$${nm}$：$\\sigma_{b}=${G(sb)}${U('MPa')}$，查表得 $${nm}=${N(final)}$。`);
    const [a, z, k1, k2] = [SB[i - 1], SB[i], row[i - 1], row[i]]; p(`$${nm}$：查表，$\\sigma_{b}=${a}${U('MPa')}$ 时为 $${k1}$，$\\sigma_{b}=${z}${U('MPa')}$ 时为 $${k2}$，按 $\\sigma_{b}=${G(sb)}${U('MPa')}$ 线性插值：`);
    calc(nm, '', '', [`${k1}+\\frac{${k2}-${k1}}{${z}-${a}}\\times\\left(${G(sb)}-${a}\\right)`], N(final));
  };
  if (ov.ks > 0 || ov.kt > 0) p(`有效应力集中系数取给定值：$k_{\\sigma}=${N(s.c.ks)}$，$k_{\\tau}=${N(s.c.kt)}$。`);
  else if (w.again(`K${f ? f.type + f.kind : s.id}`)) p(`有效应力集中系数同前：$k_{\\sigma}=${N(s.c.ks)}$，$k_{\\tau}=${N(s.c.kt)}$。`);
  else if (f) { const rows = f.type === 'key' ? [KEY[f.kind], KEY.T] : FIT[f.kind]; table('k_{\\sigma}', rows[0], s.c.ks); table('k_{\\tau}', rows[1], s.c.kt); }
  else if (s.id.startsWith('shoulder')) {
    const j = +s.id.slice(8), D = Math.max(m.shaft[j].d, m.shaft[j + 1].d), d = Math.min(m.shaft[j].d, m.shaft[j + 1].d), q = m.shaft[j].r || 0.2;
    w.eq(`\\frac{D-d}{r}=\\frac{${G(D)}-${G(d)}}{${G(q)}}=${N((D - d) / q)},\\quad\\frac{r}{d}=\\frac{${G(q)}}{${G(d)}}=${N(q / d)}`);
    p(`由 $(D-d)/r$、$r/d$ 和 $\\sigma_{b}=${G(sb)}${U('MPa')}$ 查圆角有效应力集中系数表并线性插值，得 $k_{\\sigma}=${N(s.c.ks)}$，$k_{\\tau}=${N(s.c.kt)}$。`);
  } else p('该处无应力集中，$k_{\\sigma}=k_{\\tau}=1$。');
  p(`${ov.es > 0 || ov.et > 0 ? '尺寸系数取给定值' : `由 $d=${G(s.pt.sec.d)}${U('mm')}$（${m.mat.kind === 'alloy' ? '合金钢' : '碳钢'}）查尺寸系数表`}：$\\varepsilon_{\\sigma}=${N(s.c.es)}$，$\\varepsilon_{\\tau}=${N(s.c.et)}$。`);
  const B = SURFACES[m.surface][1], lo = sb < 800 ? 0 : 1, sx = [400, 800, 1200];
  if (ov.beta > 0 || w.again('beta') || B[lo] === B[lo + 1] || sb <= 400 || sb >= 1200 || sb === 800) p(`表面质量系数（${surfaceName(m.surface)}）$\\beta=${N(s.c.beta)}$。`);
  else { p(`表面质量系数（${surfaceName(m.surface)}）：$\\sigma_{b}=${sx[lo]}${U('MPa')}$ 时为 $${B[lo]}$，$${sx[lo + 1]}${U('MPa')}$ 时为 $${B[lo + 1]}$，线性插值：`); calc('\\beta', '', '', [`${B[lo]}+\\frac{${B[lo + 1]}-${B[lo]}}{${sx[lo + 1]}-${sx[lo]}}\\times\\left(${G(sb)}-${sx[lo]}\\right)`], N(s.c.beta)); }
}
function fatigueEqs(m, s, w) {
  const { p, eq, calc, detail } = w, q = s.pt, mt = m.mat; sectionEqs(m, q.sec, w); if (detail) coefEqs(m, s, w);
  calc('\\sigma_{a}', '\\frac{M}{W}', '', [`\\frac{${N(q.M)}}{${N(q.sec.W)}}`], `${N(s.sa)}${U('MPa')}`);
  if (s.sm) calc('\\sigma_{m}', '\\frac{\\left|F_{N}\\right|}{A}', '', [`\\frac{${N(abs(q.N))}}{${N(q.sec.A)}}`], `${N(s.sm)}${U('MPa')}`);
  calc('\\tau', '\\frac{T}{W_{t}}', '', [`\\frac{${N(abs(q.T))}}{${N(q.sec.Wt)}}`], `${N(q.tau)}${U('MPa')}`);
  eq(`\\tau_{a}=${{ pulse: '\\frac{\\tau}{2}=', sym: '\\tau=', static: '' }[m.torqueCycle]}${N(s.ta)}${U('MPa')},\\quad\\tau_{m}=${{ pulse: '\\frac{\\tau}{2}=', sym: '', static: '\\tau=' }[m.torqueCycle]}${N(s.tm)}${U('MPa')}`);
  p('综合影响系数：');
  for (const [g, k, e, K] of [['\\sigma', s.c.ks, s.c.es, s.Ks], ['\\tau', s.c.kt, s.c.et, s.Kt]])
    m.kForm === 'liu' ? calc(`K_{${g}}`, `\\frac{k_{${g}}}{\\varepsilon_{${g}}\\beta}`, '', [`\\frac{${N(k)}}{${N(e)}\\times ${N(s.c.beta)}}`], N(K)) : calc(`K_{${g}}`, `\\frac{k_{${g}}}{\\varepsilon_{${g}}}+\\frac{1}{\\beta}-1`, '', [`\\frac{${N(k)}}{${N(e)}}+\\frac{1}{${N(s.c.beta)}}-1`, detail ? `${N(k / e)}+${N(1 / s.c.beta)}-1` : ''], N(K));
  const showS = v => safetyNumber(v, m.Sreq);
  const safety = (g, lim, K, a, ps, mm, S) => Number.isFinite(S) && calc(`S_{${g}}`, `\\frac{${g}_{-1}}{K_{${g}}${g}_{a}+\\psi_{${g}}${g}_{m}}`, `$${g}_{-1}=${G(lim)}${U('MPa')}$，$\\psi_{${g}}=${G(ps)}$`, [`\\frac{${G(lim)}}{${N(K)}\\times ${N(a)}+${G(ps)}\\times ${N(mm)}}`, detail ? `\\frac{${G(lim)}}{${N(K * a + ps * mm)}}` : ''], showS(S));
  safety('\\sigma', mt.s1, s.Ks, s.sa, s.psiS, s.sm, s.Ss); safety('\\tau', mt.t1, s.Kt, s.ta, s.psiT, s.tm, s.St);
  if (Number.isFinite(s.Ss) && Number.isFinite(s.St)) calc('S', '\\frac{S_{\\sigma}S_{\\tau}}{\\sqrt{S_{\\sigma}^{2}+S_{\\tau}^{2}}}', '', [`\\frac{${N(s.Ss)}\\times ${N(s.St)}}{\\sqrt{${N(s.Ss)}^{2}+${N(s.St)}^{2}}}`, detail ? `\\frac{${N(s.Ss * s.St)}}{${N(Math.hypot(s.Ss, s.St))}}` : ''], showS(s.S));
  else p(`该截面由${Number.isFinite(s.Ss) ? '正应力' : '切应力'}项控制，$S=S_{${Number.isFinite(s.Ss) ? '\\sigma' : '\\tau'}}=${showS(s.S)}$。`);
}
const verdict = (ok, tex) => ({ t: 'p', text: `${tex}，**${ok ? '满足强度条件' : '不满足强度条件'}**。` });

export function reportFigure(m, r, id) {
  const { labels, edits, marks } = m.figs?.[id] || {};
  const o = { labels, edits, marks, fs: m.figFs || 1 };
  switch (id) {
    case 'shaft': return figShaft(m, o);
    case 'scene': return figScene(m, r, { ...o, mode: m.view });
    case 'loads': return figLoads(m, r, o);
    case 'diagrams': return figDiagrams(m, r, diagramKeys(m), o);
  }
}

export function buildReport(m, r) {
  const b = [], detail = !!m.detail, w = writer(b, detail), { p, eq } = w, H = (text, lv = 1) => b.push({ t: 'h', lv, text });
  let ch = 0; const CN = '一二三四五六七八九十', chapter = s => H(`${CN[ch++]}、${s}`);
  let fig = 0;
  const figure = (id, cap) => b.push({ t: 'fig', id, ...reportFigure(m, r, id), cap: `图 ${++fig}　${cap}`, scale: m.figs?.[id]?.w || 1, align: m.figs?.[id]?.align || 'center' });
  let tab = 0; const table = (cap, head, rows, keepNext = false) => b.push({ t: 'table', keepNext, cap: `表 ${++tab}　${cap}`, head, rows });
  const c = m.checks, lt = letters(m), mt = m.mat, simple = m.support.type === 'simple';
  const nameAt = x => { const o = lt.find(q => abs(q.x - x) < 1e-6); return o ? `截面 $${o.s}$（$x=${N(x)}${U('mm')}$）` : `$x=${N(x)}${U('mm')}$ 处截面`; };

  const sideName = p => { const [u, v] = ['-', '+'].map(s => internalAt(r.prims, p.x, s)), jump = ['MV', 'MH', 'T', 'N'].some(k => abs(u[k] - v[k]) > 1e-6 * (1 + abs(u[k]))); return jump ? (p.side === '-' ? '左侧' : '右侧') : ''; };
  b.push({ t: 'title', text: m.title || '轴的强度校核' });
  chapter('已知条件');
  const style = STYLES[styleOf(m)];
  p(`校核风格：${style?.name || '自定义'}。校核项目：${r.checks.map(k => k.name.split(' ')[0]).join('、')}。`);
  p(`轴总长 $L=${N(r.L)}${U('mm')}$，${simple ? `由轴承 $A$（$x=${N(m.support.a)}${U('mm')}$）和轴承 $B$（$x=${N(m.support.b)}${U('mm')}$）支承，简化为铰支座，轴向力由轴承 $${r.R.thrust}$ 承受` : `${m.support.type === 'fixL' ? '左' : '右'}端 $A$ 固定`}。轴的结构尺寸见图 1。`);
  figure('shaft', '轴的结构简图（单位：mm）');
  p(`材料：${mt.name}，$\\sigma_{s}=${N(mt.ss)}${U('MPa')}$${c.fatigue ? `，$\\sigma_{b}=${N(mt.sb)}${U('MPa')}$，$\\sigma_{-1}=${N(mt.s1)}${U('MPa')}$，$\\tau_{-1}=${N(mt.t1)}${U('MPa')}$` : ''}${c.eqM ? `，$[\\sigma_{-1}]=${N(mt.p1)}${U('MPa')}$` : ''}${c.stiff ? `，$E=${N(mt.E)}${U('GPa')}$，$G=${N(mt.G)}${U('GPa')}$` : ''}。`);
  if (c.th3 || c.th4) m.allow.mode === 'direct' ? p(`许用应力 $[\\sigma]=${N(r.allow)}${U('MPa')}$。`) : (p('许用应力'), eq(`[\\sigma]=\\frac{\\sigma_{s}}{n_{s}}=\\frac{${N(mt.ss)}}{${N(m.allow.ns)}}=${N(r.allow)}${U('MPa')}`));
  p(`坐标系：$x$ 轴沿轴线向右，$y$ 轴铅垂${ySign(m) > 0 ? '向上' : '向下'}，$z$ 轴水平指向读者。方位角在 $yz$ 平面内由 $+z$ 量向铅垂上方（$${ySign(m) > 0 ? '+' : '-'}y$）。`);

  chapter('外力分析');
  p(`轴的受力如图 2 所示${m.view === 'simple' ? '（各力已向轴线简化）' : ''}。图 2、图 3 中箭头表示力的实际方向，数值只标大小。`);
  figure('scene', m.view === 'simple' ? '轴的受力简图' : '轴的受力图');
  if (detail) p('以下按“公式 → 代入已知量 → 逐步演算 → 结果”书写。为便于阅读，中间数值显示 4 位有效数字，运算按全精度进行，末位可能有微小差异。');
  r.loads.forEach((o, i) => loadSteps(o, i, w, ySign(m))); torqueBalance(r, w);
  p('将各力向轴线简化并分解到两个平面，得轴的计算简图，见图 3。'); figure('loads', '轴的计算简图');
  chapter('求支反力'); reactions(m, r, w);

  chapter('内力分析');
  p(`取截面左段，铅垂面向上（$${ySign(m) > 0 ? '+' : '-'}y$）、水平面向 $+z$ 的力${m.showShear ? '产生正剪力和正弯矩' : '产生正弯矩'}。顺时针力偶产生正弯矩，轴力以拉为正。图 4 中正值画在基线${m.diagramPositive === 'down' ? '下' : '上'}方。`);
  if (c.eqM) p(`图中 $M_{ca}$ 为当量弯矩，按折合系数 $\\alpha=${N(m.alphaT)}$ 计算。`);
  figure('diagrams', '轴的内力图');
  if (detail) for (const o of lt) {
    const v = ['-', '+'].map(side => ({ x: o.x, side, ...internalAt(r.prims, o.x, side) })), same = ['MV', 'MH', 'T', 'N'].every(k => abs(v[0][k] - v[1][k]) < 1e-6 * (1 + abs(v[0][k])));
    const use = o.x < 1e-9 ? [v[1]] : o.x > r.L - 1e-9 ? [v[0]] : same ? [v[1]] : v;
    for (const q of use) { p(`**截面 $${o.s}$${use.length > 1 ? (q.side === '-' ? ' 左侧' : ' 右侧') : ''}（$x=${G(o.x)}${U('mm')}$）：**`); internalEqs(r, q, w); }
  }
  const rows = [];
  for (const e of [...new Set([...lt.map(o => o.x), ...(r.critical ? [r.critical.x] : [])])].sort((a, z) => a - z)) {
    const v = ['-', '+'].map(s => internalAt(r.prims, e, s)), same = ['MV', 'MH', 'T', 'N'].every(k => abs(v[0][k] - v[1][k]) < 1e-6 * (1 + abs(v[0][k]))), o = lt.find(q => abs(q.x - e) < 1e-6);
    (same ? [['', v[0]]] : [['左', v[0]], ['右', v[1]]]).forEach(([s, q]) => rows.push([`${o ? `$${o.s}$` : '危险截面'}${s}`, N(e), ...[q.MV, q.MH, Math.hypot(q.MV, q.MH), q.T].map(z => N(z / 1e3)), N(q.N)].map((t, i) => (i ? `$${t}$` : t))));
  }
  table('主要截面的内力', ['截面', '$x$/mm', '$M_{V}$/(N·m)', '$M_{H}$/(N·m)', '$M$/(N·m)', '$T$/(N·m)', '$F_{N}$/N'], rows);

  if (c.th3 || c.th4 || c.eqM) {
    const theory = c.th3 || c.th4;
    chapter(theory ? '静强度校核' : '弯扭合成强度校核');
    H('1. 危险截面的确定', 2);
    p(`按所选准则逐段比较，圆轴抗弯截面系数按${m.approxW ? '近似' : '精确'}式计算${m.feats.some(f => f.type === 'key') ? '，键槽区单独折减' : ''}。`);
    if (c.eqM) p(`考虑弯曲和扭转的循环特性，取折合系数 $\\alpha=${N(m.alphaT)}$，当量弯矩 $M_{ca}=\\sqrt{M^{2}+\\left(\\alpha T\\right)^{2}}$。`);
    const columns = [
      ['$x$/mm', z => z.x], ['$M$/(N·m)', z => z.M / 1e3], ['$T$/(N·m)', z => abs(z.T) / 1e3],
    ];
    if (theory) columns.push(['$\\sigma$/MPa', z => z.sigma], ['$\\tau$/MPa', z => z.tau]);
    if (c.th3) columns.push(['$\\sigma_{r3}$/MPa', z => z.r3]);
    if (c.th4) columns.push(['$\\sigma_{r4}$/MPa', z => z.r4]);
    if (c.eqM) {
      if (!theory) columns.push(['$W$/mm³', z => z.sec.W], ['$M_{ca}$/(N·m)', z => z.Mca / 1e3]);
      columns.push(['$\\sigma_{ca}$/MPa', z => z.ca]);
    }
    table('各轴段危险截面的应力', ['轴径/mm', ...columns.map(([title]) => title)],
      r.zoneMax.map(z => [`$\\varphi ${N(z.sec.d)}$${z.sec.key ? '（键槽）' : ''}`, ...columns.map(([, get]) => `$${N(get(z))}$`)]));
    if (detail) r.zoneMax.forEach((z, i) => {
      p(`**（${i + 1}）$\\varphi ${G(z.sec.d)}$ 轴段${z.sec.key ? '键槽处' : ''}，${nameAt(z.x)}${sideName(z)}：**`); internalEqs(r, z, w); sectionEqs(m, z.sec, w); if (theory) stressEqs(z, w);
      if (c.th3) theoryEq(z, 3, w); if (c.th4) theoryEq(z, 4, w); if (c.eqM) ncaEq(m, z, w);
    });
    if (c.th3 || c.th4) {
      const d = c.th3 ? r.d3 : r.d4; H('2. 按强度理论校核', 2);
      p(`由表 2，危险截面为${nameAt(d.x)}${sideName(d)}，直径 $d=${N(d.sec.d)}${U('mm')}$。`); if (detail) p(`其内力、截面系数和应力已在上面算出：$\\sigma=${N(d.sigma)}${U('MPa')}$，$\\tau=${N(d.tau)}${U('MPa')}$。`); else { internalEqs(r, d, w); sectionEqs(m, d.sec, w); } if (d.N && !detail) eq(`A=${N(d.sec.A)}${U('mm')}^{2}`); if (!detail) stressEqs(d, w);
      if (c.th3) { p('按第三强度理论（最大切应力理论）：'); theoryEq(d, 3, w); verd(r, 'th3', '\\sigma_{r3}', '[\\sigma]'); }
      if (c.th4) {
        p('按第四强度理论（畸变能密度理论）：'); const q = r.d4;
        if (abs(q.x - d.x) > 1e-6 || q.side !== d.side) { p(`其危险截面为${nameAt(q.x)}${sideName(q)}，$\\sigma=${N(q.sigma)}${U('MPa')}$，$\\tau=${N(q.tau)}${U('MPa')}$。`); }
        theoryEq(q, 4, w); verd(r, 'th4', '\\sigma_{r4}', '[\\sigma]');
      }
    }
    if (c.eqM) {
      const d = r.dca; H(`${c.th3 || c.th4 ? 3 : 2}. 按当量弯矩法校核（机械设计）`, 2);
      p(`危险截面为${nameAt(d.x)}${sideName(d)}，$M=${N(d.M / 1e3)}${U('N·m')}$，$T=${N(abs(d.T) / 1e3)}${U('N·m')}$，$W=${N(d.sec.W)}${U('mm')}^{3}$。`);
      if (!theory && !detail) { internalEqs(r, d, w); sectionEqs(m, d.sec, w); }
      ncaEq(m, d, w); verd(r, 'eqM', '\\sigma_{ca}', '[\\sigma_{-1}]');
    }
  }
  function verd(res, id, a, lim) { const k = res.checks.find(q => q.id === id); b.push(verdict(k.pass, `$${a}=${N(k.value)}${U('MPa')}${k.pass ? '\\le' : '\\gt'}${lim}=${N(k.limit)}${U('MPa')}$`)); }

  const showS = v => safetyNumber(v, m.Sreq), req = safetyNumber(m.Sreq, r.siteMin?.S);
  if (c.fatigue) {
    chapter('疲劳强度校核');
    p(`弯曲应力按对称循环处理，轴力引起的正应力为平均应力；扭转切应力按${{ pulse: '脉动循环，$\\tau_{a}=\\tau_{m}=\\tau/2$', sym: '对称循环，$\\tau_{a}=\\tau$，$\\tau_{m}=0$', static: '静应力，$\\tau_{a}=0$，$\\tau_{m}=\\tau$' }[m.torqueCycle]}。表面加工方法为${surfaceName(m.surface)}，$\\psi_{\\sigma}=${N(mt.psi)}$，$\\psi_{\\tau}=${N(mt.psi / 2)}$，许用安全系数 $[S]=${req}$。`);
    const side = q => q.side === '-' ? '左' : '右';
    const location = q => `${nameAt(q.x)}${side(q)}侧`;
    table('各危险截面的疲劳安全系数', ['截面', '$x$/mm', '$k_{\\sigma}$', '$k_{\\tau}$', '$\\varepsilon_{\\sigma}$', '$\\varepsilon_{\\tau}$', '$\\beta$', '$S_{\\sigma}$', '$S_{\\tau}$', '$S$'],
      r.sites.map(s => [s.name, `$${N(s.pt.x)}$${side(s.pt)}`, ...[s.c.ks, s.c.kt, s.c.es, s.c.et, s.c.beta].map(v => `$${N(v)}$`), ...[s.Ss, s.St, s.S].map(v => `$${showS(v)}$`)]));
    const s = r.siteMin, intro = q => `$M=${N(q.M / 1e3)}${U('N·m')}$，$T=${N(abs(q.T) / 1e3)}${U('N·m')}$${q.N ? `，$F_{N}=${N(q.N)}${U('N')}$` : ''}`;
    if (detail) r.sites.forEach((k, i) => { p(`**（${i + 1}）${k.name}，${location(k.pt)}：**${intro(k.pt)}。`); fatigueEqs(m, k, w); });
    p(`安全系数最小的截面为${s.name}，${location(s.pt)}${detail ? '，计算过程见上' : `。该截面 ${intro(s.pt)}`}。`); if (!detail) fatigueEqs(m, s, w);
    const ok = s.S >= m.Sreq; b.push(verdict(ok, `$S=${showS(s.S)}${ok ? '\\ge' : '\\lt'}[S]=${req}$`));
  }
  if (c.stiff) {
    chapter('刚度校核'); p('由挠曲线近似微分方程分段积分，由支承条件确定积分常数，再将两平面内的挠度合成（键槽对刚度的影响略去）：');
    eq(`y''=\\frac{M\\left(x\\right)}{EI},\\quad y=\\sqrt{y_{V}^{2}+y_{H}^{2}}`.replace("''", "^{″}"), `y_{\\max}=${N(r.stiff.ymax)}${U('mm')}\\text{（}x=${N(r.stiff.yx)}${U('mm')}\\text{）}`);
    if (detail) {
      p('各轴段的惯性矩与抗弯刚度：');
      m.shaft.forEach((g, i) => { const h = g.d0 ? `\\left[1-\\left(\\frac{${G(g.d0)}}{${G(g.d)}}\\right)^{4}\\right]` : '', I = Math.PI * (g.d ** 4 - (g.d0 || 0) ** 4) / 64; w.calc(`I_{${i + 1}}`, `\\frac{\\pi d^{4}}{64}${g.d0 ? '\\left(1-\\alpha^{4}\\right)' : ''}`, `$d=${G(g.d)}${U('mm')}$`, [`\\frac{\\pi\\times ${G(g.d)}^{4}}{64}${h}`], `${N(I)}${U('mm')}^{4}`); eq(`EI_{${i + 1}}=${G(mt.E)}\\times 10^{3}\\times ${N(I)}=${N(mt.E * 1e3 * I)}${U('N·mm')}^{2}`); });
      p('挠度由程序沿轴线分段数值积分求得（每段按辛普森公式积分两次），故此处只给出结果，不列逐点代数式。');
    }
    const [ky, kp] = ['y', 'phi'].map(i => r.checks.find(q => q.id === i));
    p(`$y_{\\max}${ky.pass ? '\\le' : '\\gt'}[y]=${N(ky.limit)}${U('mm')}$，**${ky.pass ? '满足' : '不满足'}刚度条件**。`);
    if (r.stiff.phi > 0) {
      const g = m.shaft[segAt(m, r.stiff.phiX)], T = abs(internalAt(r.prims, r.stiff.phiX).T), Ip = Math.PI * (g.d ** 4 - (g.d0 || 0) ** 4) / 32;
      p(`单位长度扭转角最大处在 $\\varphi ${G(g.d)}$ 轴段：`); w.calc('I_{p}', `\\frac{\\pi d^{4}}{32}${g.d0 ? '\\left(1-\\alpha^{4}\\right)' : ''}`, '', [`\\frac{\\pi\\times ${G(g.d)}^{4}}{32}${g.d0 ? `\\left[1-\\left(\\frac{${G(g.d0)}}{${G(g.d)}}\\right)^{4}\\right]` : ''}`], `${N(Ip)}${U('mm')}^{4}`);
      w.calc('\\varphi^{′}_{\\max}', '\\frac{T}{GI_{p}}\\times\\frac{180^{\\circ}}{\\pi}', '', [`\\frac{${N(T)}}{${G(mt.G)}\\times 10^{3}\\times ${N(Ip)}}\\times\\frac{180}{\\pi}\\times 10^{3}`], `${N(r.stiff.phi)}^{\\circ}\\mathrm{/m}`);
    }
    p(`$\\varphi^{′}_{\\max}${kp.pass ? '\\le' : '\\gt'}[\\varphi^{′}]=${N(kp.limit)}^{\\circ}\\mathrm{/m}$，**${kp.pass ? '满足' : '不满足'}刚度条件**。`);
  }
  chapter('结论');
  table('校核结果汇总', ['校核项目', '计算值', '许用值', '结论'], r.checks.map(k => [k.name.replace('σr3', '$\\sigma_{r3}$').replace('σr4', '$\\sigma_{r4}$').replace('σca', '$\\sigma_{ca}$'), `$${k.id === 'fatigue' ? showS(k.value) : N(k.value)}$ ${k.unit}`, `$${k.ge ? '\\ge' : '\\le'}${k.id === 'fatigue' ? req : N(k.limit)}$ ${k.unit}`, k.pass ? '合格' : '不合格']), true);
  p(r.pass ? '综上，该轴满足全部所选校核条件，**安全**。' : `综上，该轴**不满足**：${r.checks.filter(k => !k.pass).map(k => k.name.split(' ')[0]).join('、')}。可增大轴径、改用强度更高的材料、调整支承或载荷位置，或减小应力集中。`);
  if (r.warnings.length) { p('**说明：**'); r.warnings.forEach(w => p(w + '。')); }
  return arrange(b, m.figs || {});
}
/** 按用户设定把图上移或下移若干段；图不越过标题和其他图，保证“见图 n”的顺序不乱 */
function arrange(b, figs) {
  for (const id of Object.keys(figs)) {
    let n = figs[id].shift || 0; const d = Math.sign(n);
    for (let i = b.findIndex(q => q.id === id); n && i > 0; n -= d, i += d) { const o = b[i + d]; if (!o || o.t === 'fig' || o.t === 'title' || (o.t === 'h' && o.lv === 1)) break; [b[i], b[i + d]] = [o, b[i]]; }
  }
  return b;
}
