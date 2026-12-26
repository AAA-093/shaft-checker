import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/calc.js';
import { base, makeLoad, material } from '../src/model.js';
import { buildReport } from '../src/report.js';

const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9 * Math.max(1, Math.abs(expected)), value + ' ≠ ' + expected);
const fit = (x, len) => ({ id: 'fit1', name: '过盈配合 1', type: 'fit', kind: 'r6', x, len });
const key = (x, len) => ({ id: 'key1', name: '键槽 1', type: 'key', kind: 'A', x, len, b: 12, t: 5 });
const couple = (x, M) => makeLoad('couple', x, { plane: 'V', M });
function shaft(...feats) {
  return Object.assign(base(), {
    shaft: [{ d: 40, d0: 0, L: 100, r: 0 }], support: { type: 'fixL', a: 0, b: 100, thrust: 'a' },
    mat: material('45z'), surface: 'grind', kForm: 'pu', approxW: false, Sreq: 2,
    checks: { th3: false, th4: false, eqM: false, fatigue: true, stiff: false },
    loads: [makeLoad('axial', 40, { F: 100531 }), couple(60, 439.823), couple(90, -439.823)], feats,
  });
}

test('配合区间扩大后不能漏掉弯曲段：轴力控制静强度，60 mm 右侧控制疲劳', () => {
  // Ø40 实心轴，W = 2000π mm³。H7/r6 在 590 MPa 处插值得 kσ = 2.498。
  const expected = 255 / ((2.498 / 0.88) * (439823 / (2000 * Math.PI)));
  for (const [x, len] of [[65, 15], [20, 60]]) {
    const r = solve(shaft(fit(x, len))), s = r.siteMin;
    assert.equal(r.ok, true);
    near(s.S, expected);
    assert.equal(s, r.sites.find(q => q.id === 'fit1'));
    assert.equal(r.critical, s.pt);
    assert.deepEqual([s.pt.x, s.pt.side, s.pt.MV, s.pt.N], [Math.max(x, 60), '+', 439823, 0]);
    near(s.Ks, 2.498 / 0.88);
    near(s.sa, 439823 / (2000 * Math.PI));
    near(r.d3.sn, 100531 / (400 * Math.PI));
    assert.equal(r.checks[0].value, s.S);
    assert.equal(r.checks[0].pass, false);
    assert.equal(r.pass, false);
  }
});

test('无特征的普通轴段也逐点比较疲劳，保留 plain 覆盖入口', () => {
  const m = shaft(), r = solve(m);
  assert.deepEqual([r.siteMin.id, r.critical.x, r.critical.side], ['plain', 60, '+']);
  near(r.siteMin.S, 255 * 0.88 * 2000 * Math.PI / 439823);
  m.overrides.plain = { ks: 2 };
  const changed = solve(m);
  near(changed.siteMin.S, r.siteMin.S / 2);
  assert.equal(changed.pass, false);
});

test('空心轴键槽采用折减后的截面，区间内轴力的静应力较大仍按弯曲控制疲劳', () => {
  const m = shaft(key(20, 70));
  m.shaft[0].d0 = 20;
  for (const l of m.loads.slice(1)) l.plane = 'H';
  const r = solve(m), s = r.siteMin, W = 1875 * Math.PI - 918.75;
  assert.deepEqual([r.d3.x, r.d3.side, s.id, s.pt.x, s.pt.side], [20, '+', 'key1', 60, '+']);
  assert.equal(s.pt.sec.key, m.feats[0]);
  near(s.pt.sec.W, W);
  near(s.pt.sec.Wt, 3750 * Math.PI - 918.75);
  near(s.pt.sec.A, 300 * Math.PI - 60);
  near(s.S, 255 * 0.88 * W / (1.748 * 439823));
  assert.equal(r.pass, false);
});

test('特征只含起点右侧和终点左侧，跳变外的较大弯矩不计入区间', () => {
  for (const feature of [fit, key]) {
    const m = shaft(feature(20, 60));
    // M(20−,20+,80−,80+) 依次为 −520、−40、−100、500 N·m。
    m.loads = [makeLoad('force', 90, { F: 1000, ang: 90 }), couple(20, 480), couple(80, 600), couple(90, -490)];
    const s = solve(m).sites.find(q => q.id === m.feats[0].id);
    assert.deepEqual([s.pt.x, s.pt.side, s.pt.MV], [80, '-', -100000]);
    // 将较大弯矩限制在起点左侧，仍须单独评估同一坐标的普通截面。
    m.loads = [makeLoad('force', 20, { F: 1000, ang: 270 }), couple(20, -600), couple(80, -100)];
    const r = solve(m), f = r.sites.find(q => q.id === m.feats[0].id);
    assert.deepEqual([f.pt.x, f.pt.side, f.pt.MV], [20, '+', 100000]);
    assert.deepEqual([r.siteMin.id, r.critical.x, r.critical.side, r.critical.MV], ['plain', 20, '-', 700000]);
  }
});

test('跨轴肩配合逐点取尺寸系数，覆盖后允许控制点改变，轴肩仍取小径侧', () => {
  const m = shaft(fit(0, 100));
  m.shaft = [{ L: 50, d: 40, d0: 0, r: 2 }, { L: 50, d: 50, d0: 25, r: 0 }];
  m.loads = [couple(50, 340), couple(90, -780)];
  const r = solve(m), s = r.siteMin, shoulder = r.sites.find(q => q.id === 'shoulder0');
  assert.deepEqual([shoulder.pt.x, shoulder.pt.side, shoulder.pt.sec.d], [50, '-', 40]);
  assert.deepEqual([s.id, s.pt.x, s.pt.side, s.pt.sec.d, s.auto.es], ['fit1', 50, '+', 50, 0.84]);
  near(s.S, 255 * 0.84 * (Math.PI * 50 ** 3 / 32 * 15 / 16) / (2.498 * 780000));
  m.overrides.fit1 = { es: 1 };
  const t = solve(m).sites.find(q => q.id === 'fit1');
  assert.deepEqual([t.pt.x, t.pt.side, t.auto.es, t.c.es], [0, '+', 0.88, 1]);
});

test('键槽与配合重合时分别保留各自最小值，均采用键槽截面，不重复列普通截面', () => {
  const m = shaft(key(0, 100), fit(0, 100)), r = solve(m), W = 2000 * Math.PI - 918.75;
  assert.equal(r.sites.length, 2);
  for (const [id, k] of [['key1', 1.748], ['fit1', 2.498]]) {
    const s = r.sites.find(q => q.id === id);
    assert.equal(s.pt.sec.key, m.feats[0]);
    near(s.S, 255 * 0.88 * W / (k * 439823));
  }
  assert.equal(r.siteMin.id, 'fit1');
});

test('弯扭组合按完整安全系数选择，区分三种循环、两种综合系数和手动覆盖', () => {
  const m = shaft(fit(0, 100));
  // 20+ 到 60− 纯弯曲约 60 MPa，60+ 到 90− 弯曲约 10 MPa、扭转约 50 MPa。
  m.loads = [couple(20, 376.991), couple(60, -314.159), couple(90, -62.832),
    makeLoad('torque', 60, { T: 628.319 }), makeLoad('torque', 90, { T: -628.319 })];
  m.overrides.fit1 = { ks: 1.6, kt: 1.6, es: 0.8, et: 0.8, beta: 0.8 };
  const W = 2000 * Math.PI, tau = 628319 / (2 * W);
  for (const [form, K] of [['pu', 2.25], ['liu', 2.5]]) {
    m.kForm = form;
    for (const cycle of ['pulse', 'sym', 'static']) {
      m.torqueCycle = cycle;
      const s = solve(m).siteMin;
      const sym = cycle === 'sym';
      assert.deepEqual([s.pt.x, s.pt.side], [sym ? 60 : 20, '+']);
      near(s.S, sym ? 1 / Math.hypot(K * 62832 / W / 255, K * tau / 140) : 255 * W / (K * 376991));
    }
  }
  m.torqueCycle = 'pulse';
  m.overrides.fit1.kt = 4;
  const s = solve(m).siteMin;
  assert.equal(s.pt.x, 60);
  near(s.S, 1 / Math.hypot(2.5 * 62832 / W / 255, (6.25 + 0.05) * tau / 2 / 140));
});

test('均布力内部采样点参与疲劳搜索，静强度与当量弯矩保留原有优先级', () => {
  const m = shaft(fit(20, 60));
  m.support.type = 'simple';
  m.loads = [makeLoad('dist', 0, { len: 100, q1: 100, q2: 100, ang: 270 })];
  const q = solve(m).siteMin;
  assert.equal(q.pt.x, 50);
  near(q.pt.M, 125000);
  const both = shaft(fit(20, 60));
  Object.assign(both.checks, { th3: true, th4: true, eqM: true });
  const r = solve(both);
  assert.equal(r.critical, r.d3);
  assert.deepEqual([r.d3.x, r.d4.x, r.dca.x, r.siteMin.pt.x], [0, 0, 60, 60]);
  both.checks.fatigue = false;
  const staticOnly = solve(both);
  for (const field of ['d3', 'd4', 'dca', 'zoneMax', 'critical']) assert.deepEqual(r[field], staticOnly[field]);
  assert.deepEqual(r.checks.slice(0, 3), staticOnly.checks);
});

test('无内力时返回原中文错误，局部无载荷时跳过无穷大的安全系数', () => {
  const m = shaft(fit(40, 60), key(50, 10));
  for (const loads of [[], [couple(10, 0)], [couple(60, 5), couple(60, -5)]]) {
    const r = solve({ ...m, loads });
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /内力/);
  }
  m.loads = [m.loads[0]];
  const r = solve(m);
  assert.deepEqual(r.sites.map(s => s.id), ['plain']);
  near(r.siteMin.S, 255 * 400 * Math.PI / (0.1 * 100531));
});

test('有内力却没有有限疲劳安全系数时提示无法校核，不抛异常或误判通过', () => {
  const m = shaft(fit(0, 100));
  m.mat.psi = 0;
  m.torqueCycle = 'static';
  for (const load of [m.loads[0], makeLoad('torque', 90)]) {
    const r = solve({ ...m, loads: [load] });
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /疲劳/);
  }
});

test('特征短于事件坐标的分辨率且没有候选点时明确提示，避免遗漏后给出合格结论', () => {
  for (const feature of [fit, key]) {
    const r = solve(shaft(feature(55.1234563, 1e-8)));
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /截面/);
  }
});

test('简要和详细报告的疲劳表、控制截面、量纲与不合格结论一致', () => {
  const m = shaft(fit(20, 60)), r = solve(m);
  for (const detail of [false, true]) {
    const blocks = buildReport({ ...m, detail }, r);
    const row = blocks.find(b => b.t === 'table' && b.cap.includes('各危险截面的疲劳')).rows[0];
    assert.match(row[0], /H7\/r6/);
    assert.match(row[1], /60.*右/);
    assert.equal(row.at(-1), '$1.283$');
    const where = blocks.find(b => b.text?.includes('安全系数最小')).text;
    assert.match(where, /H7\/r6.*60.*右侧/);
    assert.ok(blocks.some(b => b.text?.includes('439.8\\,\\mathrm{N·m}')));
    assert.ok(blocks.some(b => b.tex?.includes('70\\,\\mathrm{MPa}')));
    const verdict = blocks.find(b => b.t === 'table' && b.cap.includes('校核结果汇总')).rows[0];
    assert.equal(verdict[1].trim(), row.at(-1));
    assert.equal(verdict.at(-1), '不合格');
  }
});

test('只有平均轴应力或静扭矩时报告不虚构交变应力', () => {
  const m = shaft();
  m.torqueCycle = 'static';
  for (const load of [m.loads[0], makeLoad('torque', 90, { T: 200 })]) {
    const q = { ...m, loads: [load] }, r = solve(q);
    assert.equal(r.siteMin.sa, 0);
    assert.equal(r.siteMin.ta, 0);
    const paragraphs = buildReport(q, r).filter(b => b.t === 'p').map(b => b.text).join(' ');
    assert.doesNotMatch(paragraphs, /只有(弯曲|扭转)变应力/);
  }
});

test('零折算系数下纯轴力点无有限 S，不能掩盖同一配合的有效弯曲点', () => {
  const m = shaft(fit(0, 100));
  m.mat.psi = 0;
  const r = solve(m);
  assert.equal(r.ok, true);
  assert.deepEqual([r.critical.x, r.critical.side], [60, '+']);
  near(r.siteMin.S, 1.2833122810274638);
});

test('轴肩小径侧落在采样范围外时给出可读错误', () => {
  const m = shaft();
  m.shaft = [{ L: 1e-7, d: 35, d0: 0, r: 1 }, { L: 100 - 1e-7, d: 40, d0: 0, r: 0 }];
  const r = solve(m);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(), /轴肩/);
});

test('疲劳按未舍入值判定，临近许用值时报告仍能区分两数，相等时合格', () => {
  const m = shaft(fit(20, 60)), boundary = solve(m).siteMin.S;
  for (const [limit, pass] of [[1.2834, false], [1.2833, true], [boundary, true]]) {
    m.Sreq = limit;
    const r = solve(m), blocks = buildReport(m, r);
    assert.equal(r.pass, pass);
    const [name, value, allowed, verdict] = blocks.find(b => b.t === 'table' && b.cap.includes('校核结果汇总')).rows[0];
    assert.match(name, /疲劳/);
    const shown = +value.match(/[\d.]+/)[0], req = +allowed.match(/[\d.]+/)[0];
    assert.equal(Math.sign(shown - req), Math.sign(r.siteMin.S - limit));
    assert.equal(verdict, pass ? '合格' : '不合格');
    const row = blocks.find(b => b.t === 'table' && b.cap.includes('各危险截面的疲劳')).rows[0];
    assert.equal(row.at(-1), value.trim());
    assert.ok(blocks.some(b => b.text?.includes('S=' + shown + (pass ? '\\ge' : '\\lt') + '[S]=' + req)));
  }
});
