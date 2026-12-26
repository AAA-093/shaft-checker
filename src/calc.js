// 计算核心。内部单位：N、mm、MPa、N·mm；模型中的力偶与扭矩用 N·m。
// 约定：x 沿轴线向右，y 向上（铅垂面 V），z 指向读者（水平面 H）。
// 弯矩以左段为研究对象：向上（+z）的力、顺时针力偶使弯矩为正；轴力受拉为正。
import { SURFACES, kFillet, kFit, kKey, sizeFactor, surfaceFactor } from './tables.js';

const rad = a => a * Math.PI / 180;
const clean = v => (Math.abs(v) < 1e-9 ? 0 : v);

// 接触点方位 ang：0° 为 +z，90° 为 +y。切向单位矢取使力对轴线产生 +T 的方向。
function dirs(ang) {
  const s = Math.sin(rad(ang)), c = Math.cos(rad(ang));
  return { u: { V: s, H: c }, t: { V: -c, H: s } };
}

/** 已知扭矩的符号值（N·mm）；auto 时返回 null */
export function givenTorque(l) {
  const s = l.sgn ?? 1;
  switch (l.type) {
    case 'torque': return l.auto ? null : l.T * 1e3;
    case 'gear':
      if (l.mode === 'auto') return null;
      if (l.mode === 'P') return s * 9.55e6 * l.P / l.n;
      if (l.mode === 'T') return s * l.T * 1e3;
      return s * l.Ft * l.d / 2;
    case 'pulley':
      if (l.mode === 'auto') return null;
      if (l.mode === 'F') return s * (l.F1 - l.F2) * l.D / 2;
      return s * l.T * 1e3;
    case 'ecc': return l.mode === 'trans' ? l.F * l.e : 0;
  }
  return 0;
}

/** 斜齿轮轴向力的方向（+1 向右）。合力垂直于齿线，故只取决于旋向与啮合力对轴的扭矩转向 s，等价于左右手定则 */
const faSign = (hand, s) => (hand === 'R' ? -s : s);
/** 旧文件直接保存轴向力方向 faDir：换算为旋向，计算结果不变 */
export function migrate(m) {
  const sum = m.loads.reduce((a, l) => a + (givenTorque(l) || 0), 0);
  for (const l of m.loads) if (l.type === 'gear' && 'faDir' in l) {
    const s = Math.sign(givenTorque(l) ?? -sum) || 1;
    l.hand ??= faSign('L', s) === l.faDir ? 'L' : 'R'; delete l.faDir;
  }
  return m;
}

/** 把一个载荷分解为基本载荷 prims，并给出分解中间量 v（用于报告） */
export function decompose(l, T) {
  const prims = [], x = l.x, v = { T };
  const F = (V, H) => { for (const [plane, val] of [['V', V], ['H', H]]) if (clean(val)) prims.push({ k: 'F', plane, x, v: val }); v.Fy = clean(V); v.Fz = clean(H); };
  const axialAt = (Fa, u, r) => {
    if (!Fa) return;
    prims.push({ k: 'N', x, v: Fa });
    for (const plane of ['V', 'H']) if (clean(u[plane])) prims.push({ k: 'M', plane, x, v: Fa * r * u[plane] });
    v.MV = clean(Fa * r * u.V); v.MH = clean(Fa * r * u.H);
  };
  if (T) prims.push({ k: 'T', x, v: T });
  if (l.type === 'force') { const { u } = dirs(l.ang); F(l.F * u.V, l.F * u.H); }
  if (l.type === 'dist') {
    const { u } = dirs(l.ang);
    for (const plane of ['V', 'H']) if (clean(u[plane])) prims.push({ k: 'Q', plane, x, b: x + l.len, q1: l.q1 * u[plane], q2: l.q2 * u[plane] });
  }
  if (l.type === 'couple') prims.push({ k: 'M', plane: l.plane, x, v: l.M * 1e3 });
  if (l.type === 'axial') prims.push({ k: 'N', x, v: l.F });
  if (l.type === 'ecc') {
    const { u, t } = dirs(l.ang);
    if (l.mode === 'axial') axialAt(l.F, u, l.e); else F(l.F * t.V, l.F * t.H);
  }
  if (l.type === 'gear') {
    const { u, t } = dirs(l.ang), r = l.d / 2, s = Math.sign(T) || 1, given = l.mode === 'forces';
    const helical = !given && l.kind === 'helical', b = helical ? rad(l.beta) : 0;
    const Ft = Math.abs(T) / r, Fr = given ? l.Fr : Ft * Math.tan(rad(l.alpha)) / Math.cos(b);
    const Fa = given ? l.Fa : helical ? Ft * Math.tan(b) * faSign(l.hand, s) : 0;
    Object.assign(v, { Ft, Fr, Fa });
    F(s * Ft * t.V - Fr * u.V - (l.G || 0), s * Ft * t.H - Fr * u.H);
    axialAt(Fa, u, r);
  }
  if (l.type === 'pulley') {
    const { u } = dirs(l.ang);
    const F2 = l.mode === 'F' ? l.F2 : 2 * Math.abs(T) / l.D / (l.k - 1), F1 = l.mode === 'F' ? l.F1 : l.k * F2;
    Object.assign(v, { F1, F2, Q: F1 + F2 });
    F((F1 + F2) * u.V - (l.G || 0), (F1 + F2) * u.H);
  }
  return { prims, v };
}

// Q 载荷在 x 左侧部分的合力与对 x 的矩
export function distPart(p, x) {
  const X = x - p.x, len = p.b - p.x, s = Math.max(0, Math.min(X, len)), k = (p.q2 - p.q1) / len;
  return { F: p.q1 * s + k * s * s / 2, M: p.q1 * (s * X - s * s / 2) + k * (X * s * s / 2 - s ** 3 / 3) };
}
const before = (p, x, side) => (side === '-' ? p.x < x - 1e-9 : p.x <= x + 1e-9);

export function internalAt(prims, x, side = '+') {
  const o = { FV: 0, FH: 0, MV: 0, MH: 0, N: 0, T: 0 };
  for (const p of prims) {
    if (p.k === 'Q') { const d = distPart(p, x); o['F' + p.plane] += d.F; o['M' + p.plane] += d.M; continue; }
    if (!before(p, x, side)) continue;
    if (p.k === 'F') { o['F' + p.plane] += p.v; o['M' + p.plane] += p.v * (x - p.x); }
    if (p.k === 'M') o['M' + p.plane] += p.v;
    if (p.k === 'N') o.N -= p.v;
    if (p.k === 'T') o.T -= p.v;
  }
  return o;
}

export const length = m => m.shaft.reduce((s, g) => s + g.L, 0);
export const bounds = m => { const b = [0]; for (const s of m.shaft) b.push(b[b.length - 1] + s.L); return b; };
export function segAt(m, x, side = '+') {
  const b = bounds(m);
  for (let i = 0; i < m.shaft.length; i++) if (side === '-' ? x <= b[i + 1] + 1e-9 : x < b[i + 1] - 1e-9) return i;
  return m.shaft.length - 1;
}

/** 截面几何；key 为键槽特征或 undefined */
export function section(m, seg, key) {
  const { d, d0 = 0 } = m.shaft[seg], a4 = 1 - (d0 / d) ** 4, c = m.approxW ? 0.1 : Math.PI / 32;
  const cut = key ? key.b * key.t * (d - key.t) ** 2 / (2 * d) : 0;
  return { d, d0, key, cut, W: c * d ** 3 * a4 - cut, Wt: 2 * c * d ** 3 * a4 - cut, A: Math.PI * (d * d - d0 * d0) / 4 - (key ? key.b * key.t : 0) };
}

export function validate(m) {
  const e = [], L = length(m), num = v => typeof v === 'number' && Number.isFinite(v);
  m.shaft.forEach((s, i) => {
    if (!(s.L > 0) || !(s.d > 0)) e.push(`第 ${i + 1} 轴段：长度和直径必须大于 0`);
    else if (!num(s.d0 ?? 0) || (s.d0 ?? 0) < 0 || (s.d0 ?? 0) >= s.d) e.push(`第 ${i + 1} 轴段：内径必须小于外径`);
    if (i < m.shaft.length - 1 && !(s.r >= 0)) e.push(`第 ${i + 1} 轴段：请填写圆角半径 r`);
  });
  if (m.support.type === 'simple') {
    const { a, b } = m.support;
    if (!num(a) || !num(b)) e.push('请填写支承位置');
    else if (a < 0 || b > L || b > L + 1e-9 || a > L) e.push('支承位置超出轴的范围');
    else if (b - a < 1e-6) e.push('支承 A 必须在支承 B 的左侧，两者不能重合');
  }
  for (const l of [...m.loads, ...m.feats]) {
    const n = l.name || '构件';
    for (const f of needed(l)) if (!num(l[f])) { e.push(`${n}：有参数未填写（${LABEL[f] || f}）`); break; }
    const end = l.x + (l.len ?? 0);
    if (l.x < 0 || end > L + 1e-9) e.push(`${n}：位置超出轴的范围（0～${+L.toFixed(2)} mm）`);
    if ('len' in l && !(l.len > 0)) e.push(`${n}：长度必须大于 0`);
    for (const f of ['d', 'D', 'n']) if (needed(l).includes(f) && l[f] <= 0) e.push(`${n}：${LABEL[f]}必须大于 0`);
    if (l.type === 'pulley' && l.mode !== 'F' && !(l.k > 1)) e.push(`${n}：紧、松边拉力比必须大于 1`);
    if (l.type === 'pulley' && l.mode === 'F' && !(l.F1 >= l.F2)) e.push(`${n}：紧边拉力 F1 应不小于松边拉力 F2`);
    if (l.type === 'key' && num(l.x) && num(l.len) && l.x >= 0 && end <= L + 1e-9) {
      const i = segAt(m, l.x), j = segAt(m, end, '-'), s = m.shaft[i];
      if (i !== j) e.push(`${n}：键槽不能跨越轴肩`);
      else if (!(l.b > 0 && l.t > 0) || l.t >= (s.d - (s.d0 || 0)) / 2 || l.b >= s.d) e.push(`${n}：键槽尺寸与轴径 φ${s.d} 不匹配`);
    }
  }
  const mt = m.mat;
  if (!(mt.E > 0) || !(mt.G > 0)) e.push('材料：请填写 E 和 G');
  if ((m.checks.th3 || m.checks.th4) && (m.allow.mode === 'direct' ? !(m.allow.sigma > 0) : !(mt.ss > 0 && m.allow.ns > 0))) e.push('许用应力：请填写 [σ]，或填写 σs 和安全因数');
  if (m.checks.eqM && !(mt.p1 > 0)) e.push('材料：当量弯矩法需要 [σ₋₁]');
  if (m.checks.fatigue && !(mt.sb > 0 && mt.s1 > 0 && mt.t1 > 0 && mt.psi >= 0 && m.Sreq > 0)) e.push('材料：疲劳校核需要 σb、σ₋₁、τ₋₁、ψσ 和许用安全系数');
  if (m.checks.stiff && !(m.allow.y > 0 && m.allow.phi > 0)) e.push('刚度校核：请填写 [y] 和 [φ′]');
  return [...new Set(e)];
}
export const LABEL = { x: '位置', F: '力', ang: '方位角', len: '长度', q1: '起点集度', q2: '终点集度', M: '力偶矩', T: '扭矩', e: '偏心距', d: '直径', D: '直径', P: '功率', n: '转速', Ft: '圆周力', Fr: '径向力', Fa: '轴向力', alpha: '压力角', beta: '螺旋角', F1: '紧边拉力', F2: '松边拉力', k: '拉力比', b: '键槽宽', t: '键槽深' };
function needed(l) {
  const g = { T: ['T'], P: ['P', 'n'], Ft: ['Ft'], forces: ['Ft', 'Fr', 'Fa'], auto: [] };
  return ['x', ...({
    force: ['F', 'ang'], dist: ['len', 'q1', 'q2', 'ang'], couple: ['M'], torque: l.auto ? [] : ['T'], axial: ['F'], ecc: ['F', 'e', 'ang'],
    gear: ['d', 'ang', ...(g[l.mode] || []), ...(l.mode === 'forces' ? [] : ['alpha', ...(l.kind === 'helical' ? ['beta'] : [])])],
    pulley: ['D', 'ang', ...({ F: ['F1', 'F2'], T: ['T', 'k'], auto: ['k'] }[l.mode] || [])], key: ['len', 'b', 't'], fit: ['len'],
  }[l.type])];
}

export function moments(m, s) {
  const M = Math.hypot(s.MV, s.MH);
  return { M, Mca: Math.hypot(M, m.alphaT * s.T) };
}
export function stresses(m, s, sec) {
  const { M, Mca } = moments(m, s), sb = M / sec.W, sn = Math.abs(s.N) / sec.A, sigma = sb + sn, tau = Math.abs(s.T) / sec.Wt;
  return { M, Mca, sb, sn, sigma, tau, r3: Math.hypot(sigma, 2 * tau), r4: Math.hypot(sigma, Math.sqrt(3) * tau), ca: Mca / sec.W };
}

// 轴段、键槽和配合使用同一套单侧边界：起点取右侧，终点取左侧。
const inFeature = (p, f) => p.side === '-'
  ? p.x > f.x + 1e-9 && p.x <= f.x + f.len + 1e-9
  : p.x >= f.x - 1e-9 && p.x < f.x + f.len - 1e-9;

// 静应力最大处不一定最不利于疲劳。逐点使用实际截面和该处的覆盖参数，保留整条控制记录。
function fatigueSite(m, id, name, points, ks, kt) {
  const ov = Object.fromEntries(Object.entries(m.overrides?.[id] || {}).filter(([, v]) => v > 0));
  const beta = surfaceFactor(m.surface, m.mat.sb);
  const [amp, mean] = { pulse: [0.5, 0.5], sym: [1, 0], static: [0, 1] }[m.torqueCycle];
  let best;
  for (const pt of points) {
    const [es, et] = sizeFactor(pt.sec.d, m.mat.kind);
    const auto = { ks, kt, es, et, beta }, c = { ...auto, ...ov };
    const s = { id, name, pt, ks, kt, auto, c };
    s.Ks = m.kForm === 'liu' ? c.ks / (c.es * c.beta) : c.ks / c.es + 1 / c.beta - 1;
    s.Kt = m.kForm === 'liu' ? c.kt / (c.et * c.beta) : c.kt / c.et + 1 / c.beta - 1;
    s.sa = pt.sb; s.sm = pt.sn; s.ta = amp * pt.tau; s.tm = mean * pt.tau;
    s.psiS = m.mat.psi; s.psiT = m.mat.psi / 2;
    const ds = s.Ks * s.sa + s.psiS * s.sm, dt = s.Kt * s.ta + s.psiT * s.tm;
    s.Ss = ds > 1e-9 ? m.mat.s1 / ds : Infinity; s.St = dt > 1e-9 ? m.mat.t1 / dt : Infinity;
    s.S = s.Ss === Infinity ? s.St : s.St === Infinity ? s.Ss : s.Ss * s.St / Math.hypot(s.Ss, s.St);
    if (Number.isFinite(s.S) && s.S > 0 && (!best || s.S < best.S)) best = s;
  }
  return best;
}

export function solve(m) {
  const errors = validate(m);
  if (errors.length) return { ok: false, errors };
  const L = length(m), warnings = [];

  // 1. 扭矩平衡与载荷分解
  const given = m.loads.map(givenTorque), autos = given.filter(t => t === null).length;
  const sum = given.reduce((a, t) => a + (t || 0), 0), big = Math.max(0, ...given.map(t => Math.abs(t || 0)));
  if (autos > 1) return { ok: false, errors: ['只能有一个零件的扭矩“由平衡确定”'] };
  if (!autos && m.support.type === 'simple' && Math.abs(sum) > 1e-3 * big + 1e-6)
    return { ok: false, errors: [`扭矩不平衡：ΣT = ${(sum / 1e3).toFixed(2)} N·m。轴承不能承受扭矩，请检查各零件扭矩的大小和转向，或把其中一个设为“由平衡确定”`], imbalance: sum };
  const loads = m.loads.map((l, i) => ({ l, ...decompose(l, given[i] === null ? -sum : given[i]) }));
  const ext = loads.flatMap(o => o.prims);

  // 2. 支反力
  const R = {}, react = [], add = (k, x, v, plane, name) => { react.push({ k, x, v, plane, name, react: true }); };
  const simple = m.support.type === 'simple', x0 = m.support.type === 'fixR' ? L : 0;
  for (const plane of ['V', 'H']) {
    let sF = 0, sM = 0; const o = simple ? m.support.a : x0;
    for (const p of ext) {
      if (p.plane !== plane) continue;
      if (p.k === 'F') { sF += p.v; sM += p.v * (p.x - o); }
      if (p.k === 'M') sM -= p.v;
      if (p.k === 'Q') { const { F, M } = distPart(p, p.b); sF += F; sM += F * (p.b - o) - M; }
    }
    const c = plane === 'V' ? 'y' : 'z';
    if (simple) {
      const B = -sM / (m.support.b - m.support.a), A = -sF - B;
      R['FA' + c] = clean(A); R['FB' + c] = clean(B);
      add('F', m.support.a, clean(A), plane, `FA${c}`); add('F', m.support.b, clean(B), plane, `FB${c}`);
    } else {
      R['FA' + c] = clean(-sF); R['MA' + c] = clean(sM);
      add('F', x0, clean(-sF), plane, `FA${c}`); add('M', x0, clean(sM), plane, `MA${c}`);
    }
  }
  const sN = ext.reduce((s, p) => s + (p.k === 'N' ? p.v : 0), 0), xN = simple ? m.support[m.support.thrust] : x0;
  R.Fx = clean(-sN); R.thrust = simple ? m.support.thrust.toUpperCase() : 'A';
  if (R.Fx) add('N', xN, R.Fx, undefined, `F${R.thrust}x`);
  if (!simple) { R.T = clean(-ext.reduce((s, p) => s + (p.k === 'T' ? p.v : 0), 0)); if (R.T) add('T', x0, R.T, undefined, 'TA'); }
  const prims = [...react.filter(p => p.v), ...ext];

  // 3. 关键截面与采样点
  const bs = bounds(m), keys = m.feats.filter(f => f.type === 'key'), fits = m.feats.filter(f => f.type === 'fit');
  const ev = [...new Set([0, L, ...bs, ...prims.flatMap(p => (p.k === 'Q' ? [p.x, p.b] : [p.x])), ...m.feats.flatMap(f => [f.x, f.x + f.len]), ...(simple ? [m.support.a, m.support.b] : [])].map(v => +v.toFixed(6)))].sort((a, b) => a - b);
  const pts = [];
  for (let i = 0; i < ev.length; i++) {
    pts.push([ev[i], '-'], [ev[i], '+']);
    if (i + 1 < ev.length && prims.some(p => p.k === 'Q' && p.x < ev[i + 1] - 1e-9 && p.b > ev[i] + 1e-9))
      for (let j = 1; j < 400; j++) pts.push([ev[i] + (ev[i + 1] - ev[i]) * j / 400, '+']);
  }
  const curve = pts.map(([x, side]) => { const s = internalAt(prims, x, side); return { x, side, ...s, ...moments(m, s) }; });
  const samples = curve.filter(p => !(p.x === 0 && p.side === '-') && !(p.x >= L - 1e-9 && p.side === '+'));
  const evalAt = p => {
    const key = keys.find(k => inFeature(p, k));
    const seg = segAt(m, p.x, p.side), sec = section(m, seg, key);
    return { ...p, seg, sec, ...stresses(m, p, sec) };
  };
  const all = samples.map(evalAt);
  const maxBy = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) * (1 + 1e-9) ? b : a));

  // 4. 静强度：每个轴段（含键槽区）的最危险点，以及整体最危险点
  const zones = [];
  for (const p of all) {
    const id = p.seg + '|' + (p.sec.key ? p.sec.key.id : '');
    (zones.find(z => z.id === id) || zones[zones.push({ id, pts: [] }) - 1]).pts.push(p);
  }
  // 同一段上各准则的控制位置可能不同，表中保留各自的极值点。
  const metrics = [m.checks.th3 && 'r3', m.checks.th4 && 'r4', m.checks.eqM && 'ca'].filter(Boolean);
  const zoneMax = zones.flatMap(z => [...new Set(metrics.map(k => maxBy(z.pts, p => p[k])))])
    .filter(p => p.r3 > 0).sort((a, b) => a.x - b.x);
  const allow = m.allow.mode === 'direct' ? m.allow.sigma : m.mat.ss / m.allow.ns;
  const out = { ok: true, L, loads, prims, R, react, curve, events: ev, zoneMax, allow, warnings, checks: [] };
  if (!all.some(p => p.r3 > 0)) return { ok: false, errors: ['轴上还没有使其产生内力的载荷'] };
  out.d3 = maxBy(all, p => p.r3); out.d4 = maxBy(all, p => p.r4); out.dca = maxBy(all, p => p.ca);
  out.critical = m.checks.th3 ? out.d3 : m.checks.th4 ? out.d4 : m.checks.eqM ? out.dca : null;
  const chk = (id, name, value, limit, ge = false, unit = 'MPa') => out.checks.push({ id, name, value, limit, unit, ge, pass: ge ? value >= limit : value <= limit });
  if (m.checks.th3) chk('th3', '第三强度理论 σr3', out.d3.r3, allow);
  if (m.checks.th4) chk('th4', '第四强度理论 σr4', out.d4.r4, allow);
  if (m.checks.eqM) chk('eqM', '当量弯矩法 σca', out.dca.ca, m.mat.p1);

  // 5. 疲劳
  if (m.checks.fatigue) {
    const sites = [], plain = new Set(all), { sb } = m.mat;
    // 同一 x 的左右侧是不同的候选点。各特征独立验算，未被覆盖的点合并为一个普通轴段结果。
    const addSite = (id, name, points, ks, kt) => {
      const best = fatigueSite(m, id, name, points, ks, kt);
      if (best) sites.push(best);
    };
    for (let i = 0; i + 1 < m.shaft.length; i++) {
      const [p, q] = [m.shaft[i], m.shaft[i + 1]]; if (p.d === q.d) continue;
      const small = p.d < q.d ? i : i + 1, D = Math.max(p.d, q.d), d = Math.min(p.d, q.d), r = p.r;
      if (!(r > 0)) { warnings.push(`x = ${bs[i + 1]} mm 轴肩未设圆角，按 r = 0.2 mm 估算`); }
      const k = kFillet(D, d, r || 0.2, sb);
      const pt = all.find(o => Math.abs(o.x - bs[i + 1]) < 1e-6 && o.side === (small === i ? '-' : '+')); // 小直径一侧
      if (!pt) return { ok: false, errors: [`x = ${bs[i + 1]} mm 轴肩缺少小径侧疲劳截面，请检查轴段长度`] };
      if (!pt.r3) continue;
      if (k.outside) warnings.push(`x = ${+bs[i + 1].toFixed(2)} mm 轴肩：(D−d)/r = ${((D - d) / (r || 0.2)).toFixed(1)}、r/d = ${((r || 0.2) / d).toFixed(3)} 超出系数表范围，按边界值或插值取 Kσ、Kτ，建议手动核对`);
      plain.delete(pt);
      addSite('shoulder' + i, `轴肩（φ${p.d}/φ${q.d}，r = ${r || 0.2}）`, [pt], k.ks, k.kt);
    }
    for (const f of [...keys, ...fits]) {
      const points = all.filter(p => inFeature(p, f));
      if (!points.length) return { ok: false, errors: [`${f.name}：区间内没有可用的疲劳截面，请检查位置和长度`] };
      for (const pt of points) plain.delete(pt);
      if (f.type === 'key') addSite(f.id, `${f.name}（${f.kind} 型）`, points, ...kKey(f.kind, sb));
      else addSite(f.id, `${f.name}（H7/${f.kind}）`, points, ...kFit(f.kind, sb));
    }
    addSite('plain', '普通轴段', plain, 1, 1);
    if (!sites.length) return { ok: false, errors: ['各截面均无有限的疲劳安全系数，请检查载荷、循环方式和折算系数'] };
    out.sites = sites.sort((a, b) => a.pt.x - b.pt.x);
    out.siteMin = sites.reduce((a, b) => b.S < a.S ? b : a);
    out.critical ??= out.siteMin.pt;
    chk('fatigue', '疲劳安全系数 S', out.siteMin.S, m.Sreq, true, '');
  }

  // 6. 刚度：分段梯形积分两次
  if (m.checks.stiff) {
    out.stiff = stiffness(m, prims, ev, L);
    chk('y', '最大挠度 y', out.stiff.ymax, m.allow.y, false, 'mm');
    chk('phi', '单位长度扭转角 φ′', out.stiff.phi, m.allow.phi, false, '°/m');
  }
  out.pass = out.checks.length > 0 && out.checks.every(c => c.pass);
  return out;
}

function stiffness(m, prims, ev, L) {
  const xs = [0], I = [], th = { V: [0], H: [0] }, y = { V: [0], H: [0] };
  let phi = 0, phiX = 0;
  for (let e = 0; e + 1 < ev.length; e++) {
    const n = Math.max(8, Math.ceil((ev[e + 1] - ev[e]) / L * 800)), h = (ev[e + 1] - ev[e]) / n;
    const s = m.shaft[segAt(m, (ev[e] + ev[e + 1]) / 2)], Iz = Math.PI * (s.d ** 4 - (s.d0 || 0) ** 4) / 64;
    const T = Math.abs(internalAt(prims, (ev[e] + ev[e + 1]) / 2).T), ph = T / (m.mat.G * 1e3 * 2 * Iz) * 1e3 * 180 / Math.PI;
    if (ph > phi) { phi = ph; phiX = (ev[e] + ev[e + 1]) / 2; }
    let p = internalAt(prims, ev[e], '+');
    for (let j = 1; j <= n; j++) {
      const x = ev[e] + h * j, q = internalAt(prims, x, '-'), mid = internalAt(prims, x - h / 2, '+'), EI = m.mat.E * 1e3 * Iz;
      for (const pl of ['V', 'H']) {
        const a = p['M' + pl] / EI, b = mid['M' + pl] / EI, c = q['M' + pl] / EI, t0 = th[pl][th[pl].length - 1];
        th[pl].push(t0 + h * (a + 4 * b + c) / 6); y[pl].push(y[pl][y[pl].length - 1] + h * t0 + h * h * (a + 2 * b) / 6);
      }
      xs.push(x); I.push(Iz); p = q;
    }
  }
  const at = (arr, x) => { let i = xs.findIndex(v => v >= x - 1e-9); if (i <= 0) return arr[0]; const f = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return arr[i - 1] + f * (arr[i] - arr[i - 1]); };
  for (const pl of ['V', 'H']) {
    let c0, c1;
    if (m.support.type === 'simple') { const { a, b } = m.support; c1 = -(at(y[pl], b) - at(y[pl], a)) / (b - a); c0 = -at(y[pl], a) - c1 * a; }
    else { const x = m.support.type === 'fixL' ? 0 : L; c1 = -at(th[pl], x); c0 = -at(y[pl], x) - c1 * x; }
    y[pl] = y[pl].map((v, i) => v + c0 + c1 * xs[i]); th[pl] = th[pl].map(v => v + c1);
  }
  const mag = xs.map((_, i) => Math.hypot(y.V[i], y.H[i])), k = mag.indexOf(Math.max(...mag));
  return { xs, yV: y.V, yH: y.H, mag, ymax: mag[k], yx: xs[k], phi, phiX };
}
export const surfaceName = s => SURFACES[s][0];
