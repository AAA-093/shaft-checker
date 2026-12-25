import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/calc.js';
import { EXAMPLES, LOAD_DEFAULTS, base, makeLoad } from '../src/model.js';
import { buildReport } from '../src/report.js';
import { figDiagrams, figLoads, figScene, figShaft } from '../src/figs.js';
import { parseTex } from '../src/tex.js';

// —— 独立验算：对“只含数字”的代入式重新求值，检查每个等号两边相等 ——
const UNIT = { 'N·m': 1000, 'N·mm': 1, N: 1, MPa: 1, mm: 1 };
function val(n) { // 返回 { v, mag }；含字母则抛出
  if (n.t === 'row') return row(n.c);
  if (n.t === 'frac') { const a = val(n.a), b = val(n.b); return { v: a.v / b.v, mag: a.mag / Math.abs(b.v) }; }
  if (n.t === 'sqrt') { const a = val(n.a); return { v: Math.sqrt(a.v), mag: Math.sqrt(a.mag) }; }
  if (n.t === 'paren') return val(n.a);
  if (n.t === 'script' && n.sup && !n.sub) { const s = n.sup.c[0]; const a = val(n.a); if (s.s === '°') return { v: a.v * Math.PI / 180, mag: a.mag, deg: 1 }; const e = val(n.sup).v; return { v: a.v ** e, mag: a.mag ** Math.abs(e) }; }
  if (n.t === 'r' && n.k === 'n') return { v: +n.s, mag: +n.s };
  if (n.t === 'r' && n.s === 'π') return { v: Math.PI, mag: Math.PI };
  throw new Error('sym');
}
function row(c) {
  let tot = 0, mag = 0, sign = 1, cur = null, fn = null, div = false;
  const flush = () => { if (cur) { tot += sign * cur.v; mag += cur.mag; } cur = null; };
  for (const q of c) {
    const u = q.t === 'script' ? q.a : q;
    if (u.t === 'r' && u.k === 'p' && !['tan', 'cos', 'sin'].includes(u.s)) { if (UNIT[u.s] && q === u) { const k = UNIT[u.s]; flush(); return { v: tot * k, mag: mag * k, unit: u.s }; } flush(); return { v: tot, mag, unit: u.s }; }
    if (q.t === 'r' && q.k === 'o') { if (/^\s$/.test(q.s) || q.s === '×') continue; if (q.s === '+' || q.s === '−') { flush(); sign = q.s === '+' ? 1 : -1; continue; } throw new Error('sym'); }
    if (q.t === 'r' && q.k === 'p') { fn = q.s; continue; }
    let x = val(q); if (fn) { x = { v: Math[fn](x.v), mag: 1 }; fn = null; }
    cur = cur ? { v: cur.v * x.v, mag: cur.mag * x.mag } : x;
  }
  flush(); return { v: tot, mag };
}
function split(tex) { const out = [[]]; for (const q of parseTex(tex).c) q.t === 'r' && q.k === 'o' && q.s === '=' ? out.push([]) : out[out.length - 1].push(q); return out; }
function verify(blocks) {
  let chain = [], n = 0; const flush = () => {
    for (let i = 1; i < chain.length; i++) {
      const [a, b] = [chain[i - 1], chain[i]], ok = [1, 1000, 1e-3].some(k => (k === 1 || !(a.r.unit && b.r.unit)) && Math.abs(a.r.v * k - b.r.v) <= 4e-3 * Math.max(a.r.mag * k, b.r.mag) + 1e-6);
      assert.ok(ok, `${a.tex}\n  → ${a.r.v}\n${b.tex}\n  → ${b.r.v}`); n++;
    }
    chain = [];
  };
  for (const b of blocks) {
    if (b.t === 'p' && /^代入/.test(b.text)) continue;
    if (!(b.t === 'eq' && b.ind === 4)) flush();
    if (b.t !== 'eq' || /quad|sum|text\{（/.test(b.tex)) continue;
    for (const c of split(b.tex)) { if (!c.length) continue; let r; try { r = row(b.tex.includes('^{\\circ}\\mathrm{/m}') ? c.map(q => (q.t === 'script' && q.sup?.c[0].s === '°' ? q.a : q)) : c); } catch (e) { if (e.message !== 'sym') throw e; continue; } if (Number.isFinite(r.v)) chain.push({ tex: b.tex, r }); }
  }
  flush(); return n;
}
const models = Object.fromEntries(Object.entries(EXAMPLES).map(([k, e]) => [k, e.make()]));
{ const m = base(); m.checks.stiff = true; m.shaft = [{ L: 180, d: 45, d0: 20, r: 1.5 }, { L: 220, d: 55, d0: 20, r: 0 }]; let i = 0;
  for (const t of Object.keys(LOAD_DEFAULTS)) m.loads.push(makeLoad(t, 40 + 25 * i, { ang: 37 * i++ })); m.loads[1].q2 = 4;
  m.loads.push(makeLoad('gear', 300, { mode: 'auto', kind: 'helical', ang: 200, G: 50 }), makeLoad('ecc', 100, { mode: 'axial', ang: 130 }), makeLoad('gear', 330, { mode: 'P', sgn: -1, ang: 60 }), makeLoad('pulley', 350, { mode: 'F', sgn: 1, ang: 15 }));
  m.feats = [{ id: 'k', type: 'key', name: '键槽 1', x: 60, len: 40, b: 14, t: 5.5, kind: 'B' }, { id: 'f', type: 'fit', name: '过盈配合 1', x: 200, len: 40, kind: 'k6' }]; models.everything = m;
  for (const type of ['fixL', 'fixR']) { const q = structuredClone(m); q.support.type = type; q.kForm = 'liu'; q.approxW = true; q.torqueCycle = type === 'fixL' ? 'sym' : 'static'; models[type] = q; } }

for (const [k, m] of Object.entries(models)) test('详细过程：每个等号两边数值相等 — ' + k, () => {
  m.detail = true; const r = solve(m); assert.ok(r.ok, JSON.stringify(r.errors)); const b = buildReport(m, r), n = verify(b);
  assert.ok(n >= 10, '只验算到 ' + n + ' 处'); assert.doesNotMatch(JSON.stringify(b), /NaN|undefined|Infinity/);
  const brief = buildReport({ ...m, detail: false }, r); const steps = q => q.filter(x => x.t === 'eq').reduce((a, x) => a + x.tex.split('=').length - 1, 0); assert.ok(steps(b) > steps(brief) * 1.3, steps(b) + ' vs ' + steps(brief)); verify(brief);
});
test('验算器确实能发现错误的代入式', () => {
  assert.throws(() => verify([{ t: 'eq', tex: 'T=2\\times 300=700' }])); assert.equal(verify([{ t: 'eq', tex: 'T=2\\times 300=600' }]), 1);
});
test('铅垂正向向下时，含自重、分布力、偏心力及斜齿轮的分解与支反力代入式成立', () => {
  for (const key of ['everything', 'fixL', 'fixR']) {
    const m = { ...models[key], detail: true, yPositive: 'down' };
    assert.ok(verify(buildReport(m, solve(m))) >= 10);
  }
});
test('图中文字互不重叠', () => {
  for (const [k, m] of Object.entries(models)) {
    const r = solve(m), figs = { shaft: figShaft(m), full: figScene(m, r, { mode: 'full' }), simple: figScene(m, r, { mode: 'simple' }), loads: figLoads(m, r), diagrams: figDiagrams(m, r, ['MV', 'MH', 'M', 'T', 'N']) };
    for (const [f, g] of Object.entries(figs)) g.placed.forEach((a, i) => g.placed.slice(i + 1).forEach(c => {
      const w = Math.min(a.b[0] + a.b[2], c.b[0] + c.b[2]) - Math.max(a.b[0], c.b[0]), h = Math.min(a.b[1] + a.b[3], c.b[1] + c.b[3]) - Math.max(a.b[1], c.b[1]);
      assert.ok(w < 1 || h < 1, `${k}/${f}: “${a.s}” 与 “${c.s}” 重叠`);
    }));
  }
});
test('手动偏移、大小、对齐与移动位置', () => {
  const m = EXAMPLES.bend.make(), r = solve(m), at = () => { const b = buildReport(m, r), g = b.find(q => q.id === 'diagrams'); return { b, g, i: b.indexOf(g), x: +/<text x="([\d.]+)"[^>]*data-l="1080#1"/.exec(g.svg)[1] }; }, a = at();
  m.figs = { diagrams: { labels: { '1080#1': [12, -5] }, w: 0.8, align: 'left', shift: 1 } }; const c = at();
  assert.ok(Math.abs(c.x - a.x - 12) < 0.02); assert.equal(c.i, a.i + 1); assert.equal(c.g.scale, 0.8);
  m.figs.diagrams.shift = -99; const d = at(); assert.deepEqual(d.b.filter(q => q.t === 'fig').map(q => q.id), ['shaft', 'scene', 'loads', 'diagrams']);
});
