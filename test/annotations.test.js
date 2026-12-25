import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, base, makeLoad, readFigures } from '../src/model.js';
import { solve } from '../src/calc.js';
import { figLoads, figScene } from '../src/figs.js';
import { buildReport } from '../src/report.js';

const arrows = (fig, width = 1.3) => [...fig.svg.matchAll(/d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)" stroke="currentColor" stroke-width="([\d.]+)"/g)]
  .filter(m => +m[5] === width).map(m => m.slice(1, 5).map(Number));
const labels = fig => fig.placed.map(t => t.s);

test('外伸轴：正负支反力在两个平面按实际方向画箭头，换坐标仍标大小', () => {
  const m = base();
  m.support.b = 320;
  for (const [ang, sign] of [[225, 1], [45, -1]]) {
    m.loads = [makeLoad('force', 400, { F: 400 * Math.SQRT2, ang })];
    const r = solve(m);
    for (const c of ['y', 'z']) {
      assert.equal(Math.round(r.R['FA' + c]), -100 * sign);
      assert.equal(Math.round(r.R['FB' + c]), 500 * sign);
    }
    for (const yPositive of ['up', 'down']) {
      const g = figLoads({ ...m, yPositive }, r);
      for (const c of ['y', 'z']) {
        assert.ok(labels(g).includes(`*F*_A${c}_=100 N`));
        assert.ok(labels(g).includes(`*F*_B${c}_=500 N`));
      }
      for (const [x, dir] of [[84, sign], [488.8, -sign], [590, sign]]) {
        const vertical = arrows(g).filter(a => a[0] === x && a[2] === x);
        assert.deepEqual(vertical.map(a => Math.sign(a[3] - a[1])), [dir, dir]);
      }
    }
  }
});

test('受力图与计算简图：轴向力、负集度和负分量无负号，轴力内力图保留符号', () => {
  const m = base();
  m.loads = [makeLoad('force', 110, { ang: 225 }), makeLoad('axial', 300, { F: -345 }),
    makeLoad('dist', 150, { q1: -2, q2: -4, ang: 270 })];
  const r = solve(m);
  for (const mode of ['full', 'simple']) {
    const scene = figScene(m, r, { mode });
    assert.ok(labels(scene).includes('*q*=2～4 N/mm'));
    assert.ok(arrows(scene, mode === 'simple' ? 1.5 : 2).some(([x, y, x2, y2]) => y === y2 && x2 < x));
    for (const g of [scene, figLoads(m, r)]) assert.doesNotMatch(labels(g).join(' '), /−/);
  }
  assert.equal(r.R.Fx, 345);
  assert.ok(labels(buildReport(m, r).find(q => q.id === 'diagrams')).includes('−345'));
});

test('零力不虚构方向；全零的分布力不会产生无效坐标', () => {
  const m = base();
  m.loads.push(makeLoad('force', 75));
  const before = solve(m);
  m.loads.push(makeLoad('force', 120, { F: 0 }), makeLoad('axial', 200, { F: 0 }),
    makeLoad('ecc', 240, { F: 0 }), makeLoad('dist', 300, { q1: 0, q2: 0 }));
  const r = solve(m);
  assert.equal(r.ok, true);
  const scene = figScene(m, r, { mode: 'full' });
  assert.equal(arrows(scene).length, 1);
  assert.equal(arrows(scene, 2).length, 0);
  assert.deepEqual(arrows(figLoads(m, r)), arrows(figLoads(m, before)));
  assert.doesNotMatch(figLoads(m, r).svg, /NaN|Infinity/);
});

test('带符号的旧标注偏移正确迁移，内力图负号、图幅和对齐不变', () => {
  const o = readFigures({
    scene: { labels: { '*F*_x1_=−713 N#1': [4, 1], '*q*=−3～−7 N/mm#1': [9, 0] } },
    loads: { labels: { '*F*_Ay_=−1869 N#1': [6, 5] }, w: 0.85, align: 'right' },
    diagrams: { labels: { '−713#1': [8, 2] } },
  });
  assert.deepEqual(o.scene.labels, { '*F*_x1_=713 N#1': [4, 1], '*q*=3～7 N/mm#1': [9, 0] });
  assert.deepEqual(o.diagrams.labels, { '−713#1': [8, 2] });
  const m = EXAMPLES.reducer.make(), r = solve(m);
  const plot = figs => buildReport({ ...m, figs }, r).find(b => b.id === 'loads');
  const g = plot(o), xy = fig => fig.placed.find(t => t.s === '*F*_Ay_=1869 N').b, original = xy(plot({}));
  assert.equal(g.align, 'right');
  assert.equal(g.scale, 0.85);
  assert.deepEqual(xy(g).map((v, i) => Math.round(v - original[i])), [6, 5, 0, 0]);
});

test('编辑原字与新增标注仅改变指定图层，JSON 往返保持全部图形和原求解结果', () => {
  const m = EXAMPLES.reducer.make(), r = solve(m), before = buildReport(m, r);
  const marks = ['line', 'arrow', 'rect', 'ellipse'].map(kind => ({
    kind, height: 398, x: 210, y: 70, x2: 125, y2: 15, color: '#12579a', width: 2, dash: true,
  }));
  marks.push({ kind: 'text', height: 398, x: 164, y: 20, text: '支座 <A> & B', size: 14 });
  m.figs.loads = { marks, edits: { '*A*#1': { text: '支承 A', size: 16, color: '#1457a8' } } };
  const saved = JSON.parse(JSON.stringify(m));
  saved.figs = readFigures(saved.figs);
  assert.deepEqual(solve(saved), r);
  const after = buildReport(saved, r);
  assert.deepEqual(after.filter(b => b.id !== 'loads'), before.filter(b => b.id !== 'loads'));
  const g = after.find(b => b.id === 'loads'), was = before.find(b => b.id === 'loads');
  assert.equal(g.h, was.h);
  assert.equal(g.w, was.w);
  const rest = f => f.placed.filter(t => !['*A*', '支承 A'].includes(t.s));
  assert.deepEqual(rest(g), rest(was));
  assert.equal(labels(g).filter(s => s === '支承 A').length, 1);
  assert.equal(labels(g).filter(s => s === '*A*').length, 2);
  assert.match(g.svg, /支座 &lt;A&gt; &amp; B/);
  assert.equal((g.svg.match(/data-mark=/g) || []).length, 5);
  assert.match(g.svg, /<rect x="125" y="15" width="85" height="55"/);
  assert.match(g.svg, /<ellipse cx="167.5" cy="42.5"/);
  assert.doesNotMatch(g.svg, /data-end|NaN|undefined/);
});

test('拒绝无法安全绘制的外部标注，普通文字不被当成 SVG 标签', () => {
  const a = { kind: 'text', x: 50, y: 80, height: 398, text: '<script>x</script>' };
  for (const patch of [{ color: 'red" onload="x' }, { x: '10' }, { height: 0 }, { kind: 'bad' }, { text: '\u0000' }])
    assert.throws(() => readFigures({ loads: { marks: [{ ...a, ...patch }] } }), /标注/);
  const m = EXAMPLES.reducer.make();
  m.figs = readFigures({ loads: { marks: [a] } });
  assert.match(buildReport(m, solve(m)).find(b => b.id === 'loads').svg, /&lt;script&gt;x&lt;\/script&gt;/);
});
