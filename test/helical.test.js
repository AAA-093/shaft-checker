import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, migrate } from '../src/calc.js';
import { figScene } from '../src/figs.js';
import { base, makeLoad } from '../src/model.js';

const model = (g, extra = []) => Object.assign(base(), { loads: [makeLoad('gear', 200, { kind: 'helical', beta: 15, ...g }), makeLoad('torque', 350, { auto: true }), ...extra] });
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

test('斜齿轮：合力垂直于齿线，轴向力随旋向和扭矩转向改变', () => {
  for (const hand of ['L', 'R']) for (const sgn of [1, -1]) for (const ang of [0, 37, 90, 180, 270]) {
    const v = solve(model({ hand, sgn, ang })).loads[0].v, a = ang * Math.PI / 180, r = [0, Math.sin(a), Math.cos(a)];
    // 右旋齿线：沿 +x 前进时绕 +x 轴按右手方向转动
    const c = cross([1, 0, 0], r), k = Math.tan(15 * Math.PI / 180) * (hand === 'R' ? 1 : -1), line = [1, k * c[1], k * c[2]];
    const tangent = [0, v.Fy + v.Fr * r[1], v.Fz + v.Fr * r[2]];
    assert.ok(Math.abs(v.Fa * line[0] + tangent[1] * line[1] + tangent[2] * line[2]) < 1e-6 * v.Ft, `${hand} ${sgn} ${ang}`);
    // 左右手定则（主动轮）：主动轮转向与所受啮合扭矩相反；右旋用右手，拇指即轴向力方向
    assert.equal(Math.sign(v.Fa), -sgn * (hand === 'R' ? 1 : -1));
  }
});
test('一对啮合斜齿轮：旋向相反，轴向力等值反向', () => {
  // 两轮在各自轴上所受啮合扭矩同号（外啮合，切向力相反、半径方向也相反）
  const a = solve(model({ hand: 'R', ang: 0 })).loads[0].v, b = solve(model({ hand: 'L', ang: 180 })).loads[0].v;
  for (const k of ['Fy', 'Fz', 'Fa']) assert.ok(Math.abs(a[k] + b[k]) < 1e-6, k);
});
test('旧文件只有轴向力方向：换算成旋向后结果不变', () => {
  for (const faDir of [1, -1]) for (const g of [{ mode: 'T', sgn: 1 }, { mode: 'T', sgn: -1 }, { mode: 'auto' }]) {
    const m = model(g); m.loads[0].faDir = faDir; delete m.loads[0].hand; if (g.mode === 'auto') Object.assign(m.loads[1], { auto: false, T: 150 });
    migrate(m); assert.equal(Math.sign(solve(m).loads[0].v.Fa), faDir); assert.ok(!('faDir' in m.loads[0]));
  }
});
const arrows = svg => [...svg.matchAll(/d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)" stroke="currentColor" stroke-width="1.3"/g)].map(q => q.slice(1).map(Number));
test('受力图：径向力箭头指向轴心', () => {
  for (const kind of ['spur', 'helical']) for (const [ang, down] of [[90, true], [270, false]]) {
    const m = model({ kind, ang }), v = arrows(figScene(m, solve(m), { mode: 'full' }).svg).filter(q => Math.abs(q[0] - q[2]) < 0.01);
    assert.equal(v.length, 1); assert.equal(v[0][3] > v[0][1], down, `${kind} ${ang}`);
  }
});
test('受力图：水平面力偶的转向与前侧受向右的轴向力一致', () => {
  // 前侧（+z，图中下方）受向右的力：由下方经右侧转向上方，箭头落在弧的左端
  const m = Object.assign(base(), { loads: [makeLoad('couple', 200, { plane: 'H', M: 100 })] });
  const e = Object.assign(base(), { loads: [makeLoad('ecc', 200, { mode: 'axial', F: 1000, e: 100, ang: 0 })] });
  assert.ok(solve(e).loads[0].v.MH > 0);
  for (const mode of ['full', 'simple']) for (const s of [1, -1]) {
    m.loads[0].M = 100 * s; const svg = figScene(m, solve(m), { mode }).svg, q = svg.match(/d="M([-\d.]+) [-\d.]+A[^"]*? 0 1 1 ([-\d.]+) [-\d.]+"[^>]*\/><path d="M([-\d.]+) /);
    const mid = (+q[1] + +q[2]) / 2; assert.equal(+q[3] < mid, s > 0, `${mode} ${s}`);
  }
});
