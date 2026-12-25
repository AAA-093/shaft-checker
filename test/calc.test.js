import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, section, internalAt } from '../src/calc.js';
import { base, makeLoad, EXAMPLES } from '../src/model.js';
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1e-9, Math.abs(b)) + 1e-9, `${a} ≠ ${b}`);
const beam = (loads, over = {}) => Object.assign(base(), { shaft: [{ L: 1000, d: 40, d0: 0, r: 0 }], support: { type: 'simple', a: 0, b: 1000, thrust: 'a' }, loads }, over);
const stiff = { th3: true, th4: true, eqM: true, fatigue: true, stiff: true };

test('简支梁跨中集中力：M=FL/4，挠度=FL³/48EI', () => {
  const r = solve(beam([makeLoad('force', 500, { F: 1000 })], { checks: stiff }));
  near(r.R.FAy, 500); near(r.d3.M, 250000);
  near(r.stiff.ymax, 1000 * 1e9 / (48 * 206e3 * Math.PI * 40 ** 4 / 64));
});
test('均布力：M=qL²/8，挠度=5qL⁴/384EI；部分三角形分布的平衡', () => {
  const r = solve(beam([makeLoad('dist', 0, { len: 1000, q1: 2, q2: 2 })], { checks: stiff }));
  near(r.d3.M, 2 * 1e6 / 8); near(r.d3.x, 500, 1e-2);
  near(r.stiff.ymax, 5 * 2 * 1e12 / (384 * 206e3 * Math.PI * 40 ** 4 / 64));
  const t = solve(beam([makeLoad('dist', 200, { len: 300, q1: 0, q2: 6 })]));
  near(t.R.FBy, 900 * 400 / 1000); near(internalAt(t.prims, 1000, '-').MV + 1, 1, 1e-6);
});
test('外伸梁与悬臂梁（左、右固定）', () => {
  const o = solve(beam([makeLoad('force', 1000, { F: 100 })], { support: { type: 'simple', a: 0, b: 800, thrust: 'a' } }));
  near(o.R.FAy, -25); near(o.R.FBy, 125); near(o.d3.MV, -20000);
  for (const type of ['fixL', 'fixR']) {
    const r = solve(beam([makeLoad('force', type === 'fixL' ? 1000 : 0, { F: 100 })], { support: { type, a: 0, b: 1000, thrust: 'a' }, checks: stiff }));
    near(r.d3.MV, -100000); near(r.d3.x + 1, type === 'fixL' ? 1 : 1001); near(r.stiff.ymax, 100 * 1e9 / (3 * 206e3 * Math.PI * 40 ** 4 / 64));
  }
});
test('两个平面的弯矩合成、集中力偶跳变', () => {
  const r = solve(beam([makeLoad('force', 500, { F: 300, ang: 270 }), makeLoad('force', 500, { F: 400, ang: 0 })]));
  near(r.d3.M, 125000);
  const c = solve(beam([makeLoad('couple', 400, { M: 100 })]));
  near(internalAt(c.prims, 400, '+').MV - internalAt(c.prims, 400, '-').MV, 1e5); near(c.R.FAy, -100);
});
test('齿轮：圆周力对轴线之矩等于扭矩，径向力指向轴心', () => {
  for (const ang of [0, 37, 90, 200]) for (const sgn of [1, -1]) {
    const m = beam([makeLoad('gear', 300, { mode: 'T', T: 100, d: 200, sgn, ang }), makeLoad('torque', 700, { auto: true })]);
    const r = solve(m), v = r.loads[0].v, a = ang * Math.PI / 180, y = 100 * Math.sin(a), z = 100 * Math.cos(a);
    near(y * v.Fz - z * v.Fy, sgn * 1e5); near(-(v.Fy * Math.sin(a) + v.Fz * Math.cos(a)), v.Fr);
    near(v.Ft, 1000); near(v.Fr, 1000 * Math.tan(Math.PI / 9)); near(Math.abs(internalAt(r.prims, 500).T), 1e5);
  }
});
test('斜齿轮分力与功率换算', () => {
  const r = solve(beam([makeLoad('gear', 300, { mode: 'P', P: 10, n: 955, kind: 'helical', beta: 15, d: 200 }), makeLoad('torque', 700, { auto: true })]));
  const v = r.loads[0].v, b = Math.PI / 12; near(v.T, 1e5); near(v.Fr, 1000 * Math.tan(Math.PI / 9) / Math.cos(b)); near(v.Fa, 1000 * Math.tan(b)); near(r.R.Fx, -v.Fa);
});
test('偏心力：横向产生弯+扭，轴向产生弯+拉', () => {
  const r = solve(EXAMPLES.cantilever.make()), W = Math.PI * 27000 / 32;
  near(r.d3.M, 225000); near(r.d3.r3, Math.hypot(225000, 210000) / W); near(r.d4.r4, Math.sqrt(225000 ** 2 + 0.75 * 210000 ** 2) / W);
  const a = solve(beam([makeLoad('ecc', 1000, { mode: 'axial', F: 1000, e: 10, ang: 90 })], { support: { type: 'fixL', a: 0, b: 1000, thrust: 'a' } }));
  near(a.d3.M, 10000); near(a.d3.N, 1000); near(a.d3.sigma, 10000 / (Math.PI * 64000 / 32) + 1000 / (Math.PI * 400));
});
test('减速器输出轴算例：支反力、弯矩、当量应力', () => {
  const m = EXAMPLES.reducer.make(); m.approxW = true; m.feats = [];
  const r = solve(m), c = internalAt(r.prims, 95, '-'), d = internalAt(r.prims, 95, '+');
  near(r.R.FAz, -3327); near(r.R.FBz, -1675); near(r.R.FAy, 1869); near(r.R.FBy, -30, 0.03);
  near(Math.abs(c.MH), 236217); near(c.MV, 132699); near(d.MV, -4140, 0.03);
  near(Math.hypot(c.MV, c.MH), 270938); near(Math.hypot(d.MV, d.MH), 236253); near(Math.abs(d.T), 960000);
  near(Math.hypot(270938, 0.6 * 960000) / section(m, 1).W, 18.6, 5e-3);
});
test('疲劳：覆盖系数后 Kσ=2.80、Kτ=1.62，两种综合系数公式', () => {
  const m = EXAMPLES.reducer.make(); m.overrides.shoulder1 = { ks: 1.82, kt: 1.26, es: 0.67, et: 0.82, beta: 0.92 };
  let s = solve(m).sites.find(o => o.id === 'shoulder1'); near(s.Ks, 2.8, 3e-3); near(s.Kt, 1.62, 3e-3); assert.equal(s.pt.sec.d, 70);
  near(s.S, 1 / Math.hypot(1 / s.Ss, 1 / s.St));
  m.kForm = 'liu'; s = solve(m).sites.find(o => o.id === 'shoulder1'); near(s.Ks, 1.82 / 0.67 / 0.92);
});
test('键槽截面系数对照手册：φ70，20×12 → Z=29.5、Zp=63.2 cm³；空心轴', () => {
  const m = base(); m.shaft = [{ L: 10, d: 70, d0: 0, r: 0 }]; const s = section(m, 0, { b: 20, t: 7.5 });
  near(s.W, 29500, 2e-3); near(s.Wt, 63200, 2e-3);
  m.shaft[0].d0 = 35; near(section(m, 0).W, Math.PI * 343000 / 32 * (15 / 16));
});
test('台肩：较小直径一侧控制', () => {
  const m = beam([makeLoad('force', 500, { F: 1000 })], { shaft: [{ L: 480, d: 30, d0: 0, r: 2 }, { L: 520, d: 60, d0: 0, r: 0 }] });
  const r = solve(m); assert.equal(r.d3.x, 480); assert.equal(r.d3.sec.d, 30);
});
test('错误输入给出中文提示而不是硬算', () => {
  const bad = (m, re) => { const r = solve(m); assert.equal(r.ok, false); assert.match(r.errors.join(), re); };
  bad(beam([makeLoad('torque', 500)]), /扭矩不平衡/);
  bad(beam([makeLoad('torque', 5, { auto: true }), makeLoad('torque', 9, { auto: true })]), /只能有一个/);
  bad(beam([makeLoad('force', 1200)]), /超出轴的范围/); bad(beam([makeLoad('force', 200, { F: null })]), /未填写/);
  bad(beam([], { shaft: [{ L: 1000, d: 40, d0: 40, r: 0 }] }), /内径/); bad(beam([]), /还没有/);
  bad(beam([], { support: { type: 'simple', a: 500, b: 500, thrust: 'a' } }), /重合/);
});
test('纯扭转与全部示例都有有限结果', () => {
  const r = solve(beam([makeLoad('torque', 100, { T: 100 }), makeLoad('torque', 900, { auto: true })], { checks: stiff }));
  near(r.d3.tau, 1e5 / (Math.PI * 64000 / 16)); near(r.stiff.phi, 1e5 / (80e3 * Math.PI * 40 ** 4 / 32) * 1e3 * 180 / Math.PI);
  assert.ok(Number.isFinite(r.siteMin.S));
  for (const e of Object.values(EXAMPLES)) { const o = solve(e.make()); assert.ok(o.ok, JSON.stringify(o.errors)); assert.ok(o.checks.every(c => Number.isFinite(c.value))); }
});
