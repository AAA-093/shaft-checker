import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, applyStyle, base, makeLoad, styleOf } from '../src/model.js';
import { solve } from '../src/calc.js';
import { diagramKeys, figDiagrams, figLoads, figScene, figShaft } from '../src/figs.js';
import { buildReport } from '../src/report.js';

test('切换校核风格保留当前轴、载荷、材料、刚度和绘图设置，手调后按实际配置识别', () => {
  const m = EXAMPLES.reducer.make();
  m.checks.stiff = true;
  m.yPositive = 'down';
  m.alphaT = 0.3;
  const saved = structuredClone(m);
  applyStyle(m, 'mechanics');
  assert.equal(styleOf(m), 'mechanics');
  assert.equal(m.approxW, false);
  assert.deepEqual(solve(m).checks.map(c => c.id), ['th3', 'th4', 'y', 'phi']);
  m.checks.th3 = false;
  assert.equal(styleOf(m), undefined);
  const r = solve(m);
  assert.equal(r.critical, r.d4);
  applyStyle(m, 'design');
  assert.deepEqual(m, saved);
  assert.equal(styleOf(JSON.parse(JSON.stringify(m))), 'design');
  assert.deepEqual(solve(m).checks.map(c => c.id), ['eqM', 'fatigue', 'y', 'phi']);
});

test('同一轴段的危险截面随校核准则改变，表格与内力图采用对应的量', () => {
  const m = base();
  // 50 mm 处 M=50、T=250；200 mm 处 M=200、T=0（N·m）。
  m.loads = [makeLoad('force', 200), makeLoad('torque', 0, { T: 250 }), makeLoad('torque', 50, { auto: true })];
  for (const key of ['mechanics', 'design']) {
    applyStyle(m, key);
    const r = solve(m), blocks = buildReport(m, r), design = key === 'design';
    assert.equal(r.critical.x, design ? 200 : 50);
    assert.deepEqual(r.zoneMax, [r.critical]);
    const table = blocks.find(b => b.t === 'table' && b.cap.includes('各轴段'));
    assert.equal(table.rows[0][1], design ? '$200$' : '$50$');
    assert.equal(table.head.join('').includes('r3'), !design);
    assert.equal(table.head.join('').includes('M_{ca}'), design);
    assert.equal(blocks.find(b => b.id === 'diagrams').keys.includes('Mca'), design);
    if (design) {
      assert.equal(r.critical.Mca, 200000);
      assert.equal(r.critical.ca, 16);
      assert.equal(r.critical.sec.W, 12500);
    }
  }
});

test('改变 +y 只换算铅垂力分量；受力箭头、弯矩、扭矩和强度不变', () => {
  const m = EXAMPLES.reducer.make(), before = solve(m);
  const arrows = svg => svg.match(/<path [^>]*stroke-width="1.3"[^>]*>/g);
  const scene = () => figScene(m, before, { mode: 'simple' });
  const up = scene();
  m.yPositive = 'down';
  const down = scene(), r = solve(m);
  assert.deepEqual(arrows(up.svg), arrows(down.svg));
  assert.deepEqual(r.curve, before.curve);
  assert.deepEqual(r.checks, before.checks);
  assert.match(up.svg, /\*F\*_y1_=1839 N/);
  assert.match(down.svg, /\*F\*_y1_=1839 N/);
  assert.match(figLoads(m, r).svg, /\*F\*_Ay_=1869 N/);
  assert.match(figLoads(m, r).svg, /\*F\*_By_=29.58 N/);
  for (const fig of [down, figShaft(m), figLoads(m, r)]) {
    const y = label => fig.placed.find(t => t.s === label).b[1];
    assert.ok(y('*y*') > y('*x*'));
  }
  const eqs = buildReport(m, r).filter(b => b.t === 'eq').map(b => b.tex).join(' ');
  for (const term of ['F_{y1}=1839', 'F_{Ay}=-1869', 'F_{By}=29.58', 'F_{Az}=-3327', '-F_{By}\\times 212']) assert.ok(eqs.includes(term), term);
});

test('内力纵轴向下：正负值、箭头和剖面线换侧，左右极限与数值不变', () => {
  const m = EXAMPLES.reducer.make(), r = solve(m);
  m.showShear = true;
  const keys = diagramKeys(m);
  assert.equal(keys.length, 8);
  for (const key of keys) {
    const draw = diagramPositive => figDiagrams({ ...m, diagramPositive }, r, [key]);
    const up = draw('up'), down = draw('down');
    assert.deepEqual(up.placed.map(t => t.s), down.placed.map(t => t.s));
    const lines = g => [...g.svg.matchAll(/d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)" stroke="currentColor" stroke-width="(1|0.45)"/g)]
      .filter(q => q[1] === q[3]).map(q => Number((q[4] - q[2]).toFixed(2)));
    const a = lines(up), b = lines(down);
    assert.ok(a[0] < 0 && b[0] > 0 && a.length > 1);
    assert.deepEqual(a, b.map(v => -v));
  }
  m.diagramPositive = 'down';
  const diagram = buildReport(m, r).find(b => b.id === 'diagrams');
  assert.deepEqual(diagram.keys, keys);
  assert.match(diagram.svg, /\(h\)/);
  assert.doesNotMatch(diagram.svg, /undefined|NaN/);
});
