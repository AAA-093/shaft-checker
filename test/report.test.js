import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/calc.js';
import { EXAMPLES, base, makeLoad, LOAD_DEFAULTS } from '../src/model.js';
import { figDiagrams, figLoads } from '../src/figs.js';
import { buildReport, N } from '../src/report.js';
import { toDocx } from '../src/docx.js';
import { toMathML, toOMML } from '../src/tex.js';

const balanced = s => { const st = []; for (const m of s.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) { if (m[3]) continue; if (m[1]) assert.equal(st.pop(), m[2]); else st.push(m[2]); } assert.equal(st.length, 0); };
test('公式转换：标签配对，结构正确', () => {
  const t = '\\sigma_{r3}=\\frac{\\sqrt{M^{2}+T^{2}}}{W}\\le[\\sigma]';
  balanced(toMathML(t)); balanced(toOMML(t)); assert.match(toOMML(t), /<m:f>.*<m:rad>.*<m:sSup>/); assert.throws(() => toOMML('\\foo'));
});
test('数字格式', () => { assert.equal(N(236217), '236217'); assert.equal(N(2.5e8), '2.5\\times 10^{8}'); assert.equal(N(5002), '5002'); assert.equal(N(18.557), '18.56'); assert.equal(N(0), '0'); });
const models = Object.fromEntries(Object.entries(EXAMPLES).map(([k, e]) => [k, e.make()]));
{ const m = base(); m.checks.stiff = true; m.shaft[0].d0 = 20; for (const t of Object.keys(LOAD_DEFAULTS)) m.loads.push(makeLoad(t, 200)); m.loads.push(makeLoad('gear', 300, { mode: 'auto', kind: 'helical' }), makeLoad('ecc', 100, { mode: 'axial' })); models.everything = m; }
for (const type of ['fixL', 'fixR']) { const m = structuredClone(models.everything); m.support.type = type; m.kForm = 'liu'; m.approxW = true; models[type] = m; }
for (const [k, m] of Object.entries(models)) test('报告与 docx：' + k, () => {
  const r = solve(m); assert.ok(r.ok, JSON.stringify(r.errors));
  const b = buildReport(m, r); for (const x of b) if (x.svg) balanced(x.svg);
  const s = new TextDecoder().decode(toDocx(b, b.filter(x => x.t === 'fig').map(() => new Uint8Array(4))));
  assert.doesNotMatch(s + JSON.stringify(b), /NaN|undefined|Infinity/); balanced(/<w:document[\s\S]*<\/w:document>/.exec(s)[0]);
});
test('计算简图：向下的均布力画在轴线上方，向上的画在下方', () => {
  for (const [ang, above] of [[270, true], [90, false]]) {
    const m = base(); m.loads = [makeLoad('dist', 100, { ang })]; const svg = figLoads(m, solve(m)).svg;
    const y = +/d="M[\d.]+ ([\d.]+)L[^>]*data-q/.exec(svg)[1]; assert.equal(y < 76, above);
  }
});
test('内力图：突变处左极限值标在左、右极限值标在右', () => {
  const m = EXAMPLES.reducer.make(), svg = figDiagrams(m, solve(m), ['M']).svg, x = t => +new RegExp(`<text x="([\\d.]+)"[^>]*><tspan>${t}<`).exec(svg)[1];
  assert.ok(x('270.9') < x('236.2'));
});
