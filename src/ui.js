import { bounds, length, migrate, segAt, solve } from './calc.js';
import { ML, MR, diagramKeys, figDiagrams, figScene, n } from './figs.js';
import { EXAMPLES, LOAD_DEFAULTS, applyStyle, base, makeLoad, material, newId, readFigures, styleOf, ySign } from './model.js';
import { MATERIALS, SURFACES, keywaySize } from './tables.js';
import { figureEditor } from './editor.js';
import { buildReport, reportFigure, safetyNumber } from './report.js';
import { toDocx } from './docx.js';
import { esc, splitInline, toMathML } from './tex.js';

const $ = s => document.querySelector(s), KEY = 'shaft-check-v1';
let model, res, sel = null, tab = 'par', undo = [], redo = [], hand = {}, view = {};
const all = () => [...model.loads, ...model.feats], item = id => all().find(o => o.id === id);

// —— 状态 ——
const snap = () => JSON.stringify(model);
let last = '';
function remember(merge = false) {
  const s = snap(); if (!merge && last && s !== last) { undo.push(last); if (undo.length > 200) undo.shift(); redo = []; }
  last = s; try { localStorage.setItem(KEY, s); } catch { /* 隐私模式下不保存 */ }
}
function changed(panel = true) {
  remember();
  draw(panel);
}
function restore(from, to) { if (!from.length) return; to.push(snap()); model = JSON.parse(from.pop()); last = snap(); if (!item(sel) && !String(sel).startsWith('sup')) sel = null; try { localStorage.setItem(KEY, last); } catch { /* 同上 */ } draw(); }
function load(m) {
  const ok = m && Array.isArray(m.shaft) && m.shaft.length && Array.isArray(m.loads) && Array.isArray(m.feats) && m.support && m.mat;
  if (!ok) throw new Error('不是本工具保存的文件');
  m.figs = readFigures(m.figs ?? {});
  model = migrate(Object.assign(base(), m));
  sel = null; hand = {}; changed();
}

// —— 工具栏 ——
const ICON = {
  force: 'M15 3V22M15 24l-4-7h8ZM3 26H27', dist: 'M4 6H26M4 6V22M11 6V22M19 6V22M26 6V22M4 24l-2-5h4ZM11 24l-2-5h4ZM19 24l-2-5h4ZM26 24l-2-5h4ZM2 27H28', couple: 'M6 20A10 10 0 1 1 24 20M24 22l-1-7 5 3ZM3 25H27',
  torque: 'M3 15H27M12 24A5 10 0 1 1 18 24M12 25l-1-6 5 3Z', axial: 'M3 20H27M5 10H22M25 10l-7-4v8Z', ecc: 'M3 22H20M20 22V8M20 8H8M5 8l7-4v8Z',
  gear: 'M10 3H20V27H10ZM10 7H20M10 23H20M2 15H28', pulley: 'M9 8H21V22H9ZM12 22V29M18 22V29M2 15H28', key: 'M3 7H27V23H3ZM10 12H20A3 3 0 0 1 20 18H10A3 3 0 0 1 10 12Z', fit: 'M3 11H27V19H3ZM9 4H21V11H9ZM9 19H21V26H9Z',
};
const TOOLS = [['载荷', ['force', 'dist', 'couple', 'torque', 'axial', 'ecc']], ['传动零件（弯＋扭）', ['gear', 'pulley']], ['轴上结构（疲劳校核用）', ['key', 'fit']]];
const NAMES = { ...Object.fromEntries(Object.entries(LOAD_DEFAULTS).map(([k, v]) => [k, v.label])), key: '键槽', fit: '过盈配合' };
function add(type, x) {
  const L = length(model), num = 1 + Math.max(0, ...all().filter(o => o.type === type).map(o => +(/ (\d+)$/.exec(o.name)?.[1] || 0))), name = `${NAMES[type]} ${num}`;
  x = Math.max(0, Math.min(L, Math.round(x))); let o;
  if (type === 'key' || type === 'fit') {
    const i = segAt(model, x), b = bounds(model), len = Math.round(Math.min(50, (b[i + 1] - b[i]) * 0.8) * 10) / 10;
    o = { id: newId(), type, name, x: +Math.max(b[i], Math.min(b[i + 1] - len, x - len / 2)).toFixed(1), len, ...(type === 'key' ? { ...keywaySize(model.shaft[i].d), kind: 'A' } : { kind: 'r6' }) }; model.feats.push(o);
  } else { o = makeLoad(type, x, { name }); if ('len' in o) { o.len = Math.min(o.len, L); o.x = Math.min(x, L - o.len); } model.loads.push(o); }
  sel = o.id; tab = 'par'; changed();
}
function palette() {
  $('#pal').innerHTML = TOOLS.map(([t, ks]) => `<h2>${t}</h2>` + ks.map(k => `<button class="tool" data-t="${k}"><svg viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="1.4"><path d="${ICON[k]}"/></svg>${NAMES[k]}</button>`).join('')).join('') + '<p class="hint">拖到轴上，或点击放在轴中部。选中后可改参数，按 Delete 删除。</p>';
  $('#pal').addEventListener('pointerdown', e => {
    const b = e.target.closest('.tool'); if (!b || e.button) return; const t = b.dataset.t, g = $('#ghost'), sx = e.clientX, sy = e.clientY; let moved = false; b.setPointerCapture(e.pointerId);
    const at = ev => { const r = $('#canvas').getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom ? toX(ev.clientX - r.left) : null; };
    const mv = ev => { if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; moved = true; const x = at(ev); g.hidden = false; g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px'; g.textContent = NAMES[t] + (x === null ? '' : `　x = ${Math.round(x)} mm`); $('#canvas').classList.toggle('over', x !== null); };
    const end = ev => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', end); b.removeEventListener('pointercancel', end); g.hidden = true; $('#canvas').classList.remove('over'); if (!moved || ev.type !== 'pointerup') return; const x = at(ev); b.dataset.drag = 1; setTimeout(() => delete b.dataset.drag, 50); if (x !== null) add(t, x); };
    b.addEventListener('pointermove', mv); b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
  });
  $('#pal').addEventListener('click', e => { const b = e.target.closest('.tool'); if (b && !b.dataset.drag) add(b.dataset.t, length(model) / 2); });
}

// —— 画布 ——
function settingEvents() {
  document.querySelectorAll('[data-style]').forEach(button => {
    button.onclick = () => {
      if (button.dataset.style === styleOf(model)) return;
      applyStyle(model, button.dataset.style);
      changed();
    };
  });
  document.querySelectorAll('[data-direction]').forEach(group => {
    const key = group.dataset.direction;
    group.title = key === 'yPositive' ? '切换 y 分量的正负号，不移动载荷' : '只改变内力图的绘制方向，不改变内力数值';
    group.insertAdjacentHTML('beforeend', `<span class="sw" role="group" aria-label="${group.textContent}"><button data-dir="up">↑ 向上</button><button data-dir="down">↓ 向下</button></span>`);
    group.onclick = event => {
      const dir = event.target.dataset.dir;
      if (!dir || dir === model[key]) return;
      model[key] = dir;
      changed();
      if ($('#dlg').open) preview();
    };
  });
}
function settings() {
  const style = styleOf(model);
  document.querySelectorAll('[data-style]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === style)));
  $('#styleNote').textContent = ({
    mechanics: '第三、第四强度理论 · 精确截面系数',
    design: '当量弯矩法、疲劳安全系数 · 近似截面系数',
  })[style] || '自定义 · 按参数面板中的选项校核';
  document.querySelectorAll('[data-direction]').forEach(g => {
    g.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dir === model[g.dataset.direction])));
  });
  $('#shear').checked = model.showShear;
}
const toX = px => Math.max(0, Math.min(length(model), (px - ML) / (view.W - ML - MR) * length(model)));
function canvas() {
  const W = Math.max(420, $('#canvas').clientWidth); view = { W };
  document.querySelectorAll('[data-view]').forEach(q => q.setAttribute('aria-pressed', String(q.dataset.view === model.view)));
  if (!(length(model) > 0) || !model.shaft.every(s => s.L > 0 && s.d > 0)) return;
  const act = document.activeElement?.dataset?.item; $('#canvas').innerHTML = figScene(model, res, { W, mode: model.view, sel, live: true }).svg; if (act) $(`#canvas [data-item="${act}"]`)?.focus({ preventScroll: true });
}
function moveTo(id, x) {
  const L = length(model), r = Math.round(x);
  if (id.startsWith('sup')) { const s = id[3], o = model.support[s === 'a' ? 'b' : 'a']; model.support[s] = s === 'a' ? Math.max(0, Math.min(o - 1, r)) : Math.min(L, Math.max(o + 1, r)); return; }
  const o = item(id); if (o) o.x = Math.max(0, Math.min(L - (o.len || 0), r));
}
const posOf = id => (id.startsWith('sup') ? model.support[id[3]] : item(id)?.x);
const remove = id => { model.loads = model.loads.filter(o => o.id !== id); model.feats = model.feats.filter(o => o.id !== id); delete model.overrides[id]; sel = null; changed(); };
function canvasEvents() {
  const c = $('#canvas');
  c.addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-item]'); if (!g) { sel = null; tab = 'par'; draw(); return; }
    const id = g.dataset.item, r = c.getBoundingClientRect(), x0 = posOf(id), s = e.clientX; let moved = false; sel = id; tab = 'par'; draw(); e.preventDefault(); c.setPointerCapture(e.pointerId);
    const mv = ev => { if (!moved && Math.abs(ev.clientX - s) < 3) return; moved = true; moveTo(id, x0 + (ev.clientX - s) / (view.W - ML - MR) * length(model)); draw(); const t = $('#ghost'); t.hidden = false; t.style.left = ev.clientX + 'px'; t.style.top = r.top + 8 + 'px'; t.textContent = `x = ${posOf(id)} mm`; };
    const up = () => { c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); $('#ghost').hidden = true; if (moved) changed(); };
    c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  });
  c.addEventListener('focusin', e => { const id = e.target.dataset?.item; if (id && id !== sel) { sel = id; tab = 'par'; draw(); } });
}

// —— 参数面板 ——
const directions = () => [
  [ySign(model) < 0 ? '↓ 向下(+y)' : '↓ 向下', 270],
  [ySign(model) > 0 ? '↑ 向上(+y)' : '↑ 向上', 90],
  ['↙ 向前(+z)', 0], ['↗ 向后', 180],
];
const ANG = lab => ['ang', lab, '°', { chips: directions }], SGN = ['sgn', '扭矩转向', '', { opts: [[1, '正（右端看逆时针）'], [-1, '负（右端看顺时针）']], num: 1 }];
const FIELDS = {
  force: [['F', '力 F', 'N'], ANG('方位角')],
  dist: [['len', '分布长度', 'mm'], ['q1', '起点集度', 'N/mm'], ['q2', '终点集度', 'N/mm'], ANG('方位角')],
  couple: [['M', '力偶矩（顺时针＋）', 'N·m'], ['plane', '作用平面', '', { opts: [['V', '铅垂面 xy'], ['H', '水平面 xz']] }]],
  torque: [['auto', '由平衡确定', '', { bool: 1 }], ['T', '扭矩（右端看逆时针＋）', 'N·m', { show: l => !l.auto }]],
  axial: [['F', '力（向右＋）', 'N']],
  ecc: [['mode', '力的方向', '', { opts: [['trans', '垂直偏心臂（弯＋扭）'], ['axial', '平行轴线（弯＋拉压）']] }], ['F', '力 F', 'N'], ['e', '偏心距 e', 'mm'], ANG('偏心臂方位角')],
  gear: [['mode', '已知条件', '', { opts: [['T', '扭矩 T'], ['P', '功率 P 与转速 n'], ['Ft', '圆周力 Ft'], ['forces', '三个分力 Ft、Fr、Fa'], ['auto', '由扭矩平衡确定']] }],
    ['kind', '齿轮类型', '', { opts: [['spur', '直齿轮'], ['helical', '斜齿轮']], show: l => l.mode !== 'forces' }], ['d', '分度圆直径 d', 'mm'],
    ['T', '扭矩 T', 'N·m', { show: l => l.mode === 'T' }], ['P', '功率 P', 'kW', { show: l => l.mode === 'P' }], ['n', '转速 n', 'r/min', { show: l => l.mode === 'P' }],
    ['Ft', '圆周力 Ft', 'N', { show: l => l.mode === 'Ft' || l.mode === 'forces' }], ['Fr', '径向力 Fr', 'N', { show: l => l.mode === 'forces' }], ['Fa', '轴向力（向右＋）', 'N', { show: l => l.mode === 'forces' }],
    ['alpha', '压力角 αn', '°', { show: l => l.mode !== 'forces' }], ['beta', '螺旋角 β', '°', { show: l => l.kind === 'helical' && l.mode !== 'forces' }], ['hand', '轮齿旋向', '', { opts: [['L', '左旋'], ['R', '右旋']], show: l => l.kind === 'helical' && l.mode !== 'forces' }],
    [...SGN.slice(0, 3), { ...SGN[3], show: l => l.mode !== 'auto' }], ANG('啮合点方位角'), ['G', '自重 G（可不填）', 'N', { opt: 1 }]],
  pulley: [['mode', '已知条件', '', { opts: [['F', '紧、松边拉力'], ['T', '扭矩 T 与拉力比'], ['auto', '由扭矩平衡确定']] }], ['D', '直径 D', 'mm'], ['F1', '紧边拉力 F1', 'N', { show: l => l.mode === 'F' }], ['F2', '松边拉力 F2', 'N', { show: l => l.mode === 'F' }],
    ['T', '扭矩 T', 'N·m', { show: l => l.mode === 'T' }], ['k', '拉力比 F1/F2', '', { show: l => l.mode !== 'F' }], [...SGN.slice(0, 3), { ...SGN[3], show: l => l.mode !== 'auto' }], ANG('带拉力方位角'), ['G', '自重 G（可不填）', 'N', { opt: 1 }]],
  key: [['len', '长度', 'mm'], ['b', '键槽宽 b', 'mm'], ['t', '轴槽深 t', 'mm'], ['kind', '加工方式', '', { opts: [['A', 'A 型（端铣刀）'], ['B', 'B 型（盘铣刀）']] }]],
  fit: [['len', '配合长度', 'mm'], ['kind', '配合', '', { opts: [['r6', 'H7/r6（含滚动轴承）'], ['k6', 'H7/k6'], ['h6', 'H7/h6']] }]],
};
const val = v => (v === null || v === undefined ? '' : esc(v));
function field(path, [, label, unit, o = {}], v) {
  if (o.bool) return `<label class="c"><input type="checkbox" data-p="${path}" data-re="1" ${v ? 'checked' : ''}>${label}</label>`;
  if (o.opts) return `<label class="f w"><span>${label}</span><select data-p="${path}" data-re="1"${o.num ? ' data-num="1"' : ''}>${o.opts.map(([k, t]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  return `<label class="f"><span>${label}</span><input type="number" step="any" data-p="${path}" ${o.opt ? 'data-opt="1"' : 'required'} value="${val(v)}"><span class="u">${unit}</span></label>` + (o.chips ? `<div class="chips">${o.chips().map(([t, a]) => `<button data-set="${path}" data-v="${a}">${t}</button>`).join('')}</div><p class="hint">方位角固定从前方（0°）量向上方（90°）。</p>` : '');
}
const simpleField = (path, label, unit, v, o) => field(path, [0, label, unit, o], v);
function parPanel() {
  const m = model, o = sel && item(sel);
  if (o) { const w = m.loads.includes(o) ? 'loads' : 'feats', i = m[w].indexOf(o), q = `${w}.${i}.`; return `<h2>${esc(NAMES[o.type])}</h2><label class="f w"><span>名称</span><input data-p="${q}name" data-str="1" value="${val(o.name)}"></label>` + simpleField(q + 'x', 'len' in o ? '起点位置 x' : '位置 x', 'mm', o.x) + FIELDS[o.type].filter(f => !f[3]?.show || f[3].show(o)).map(f => field(q + f[0], f, o[f[0]])).join('') + `<p style="display:flex;gap:6px"><button data-act="dup">复制</button><button data-act="del">删除</button><button data-act="back">返回轴设置</button></p>${o.type === 'gear' && o.mode !== 'forces' ? `<p class="hint">扭矩转向指啮合力对轴的扭矩：从动轮与轴的转向相同，主动轮与轴的转向相反。${o.kind === 'helical' ? '轴向力方向由旋向和扭矩转向按左右手定则自动确定' + (res.ok ? `，现在${res.loads[m.loads.indexOf(o)].v.Fa < 0 ? '向左' : '向右'}` : '') + '。' : ''}</p>` : ''}${o.type === 'key' ? '<p class="hint">b、t 已按 GB/T 1095 由轴径给出，可修改。</p>' : ''}`; }
  if (String(sel).startsWith('sup')) return `<h2>支承 ${sel[3].toUpperCase()}</h2>` + simpleField('support.' + sel[3], '位置 x', 'mm', m.support[sel[3]]) + '<p><button data-act="back">返回轴设置</button></p>';
  const c = (k, t) => `<label class="c"><input type="checkbox" data-p="checks.${k}" data-re="1" ${m.checks[k] ? 'checked' : ''}>${t}</label>`;
  return `<h2>轴的形状（从左到右，mm）</h2><table class="g"><tr><th>长度 L<th>直径 d<th>内径 d₀<th>右侧圆角 r<th></tr>${m.shaft.map((s, i) => `<tr>${['L', 'd', 'd0', 'r'].map(k => `<td>${k === 'r' && i === m.shaft.length - 1 ? '' : `<input type="number" step="any" min="0" required aria-label="第 ${i + 1} 段 ${k}" data-p="shaft.${i}.${k}" value="${val(s[k])}">`}</td>`).join('')}<td>${m.shaft.length > 1 ? `<button class="x" data-act="rmseg" data-i="${i}" aria-label="删除第 ${i + 1} 段">×</button>` : ''}</td></tr>`).join('')}</table><p style="margin:6px 0"><button data-act="addseg">添加轴段</button></p>
<h2>支承</h2>${simpleField('support.type', '形式', '', m.support.type, { opts: [['simple', '两个轴承（简支／外伸）'], ['fixL', '左端固定（悬臂）'], ['fixR', '右端固定（悬臂）']] })}${m.support.type === 'simple' ? simpleField('support.a', '轴承 A 位置', 'mm', m.support.a) + simpleField('support.b', '轴承 B 位置', 'mm', m.support.b) + simpleField('support.thrust', '承受轴向力', '', m.support.thrust, { opts: [['a', '轴承 A'], ['b', '轴承 B']] }) : ''}
<h2>材料与许用值</h2><label class="f w"><span>材料</span><select id="mat">${Object.entries(MATERIALS).map(([k, v]) => `<option value="${k}"${k === m.mat.key ? ' selected' : ''}>${v.name}</option>`).join('')}<option value=""${m.mat.key ? '' : ' selected'}>自定义</option></select></label>
${m.mat.key ? '' : `<label class="f w"><span>名称</span><input data-p="mat.name" data-str="1" value="${val(m.mat.name)}"></label>` + simpleField('mat.kind', '类别', '', m.mat.kind, { opts: [['carbon', '碳钢'], ['alloy', '合金钢']] })}
${[['sb', '抗拉强度 σb', 'MPa'], ['ss', '屈服极限 σs', 'MPa'], ['s1', '弯曲疲劳极限 σ₋₁', 'MPa'], ['t1', '扭转疲劳极限 τ₋₁', 'MPa'], ['p1', '许用弯曲应力 [σ₋₁]', 'MPa'], ['E', '弹性模量 E', 'GPa'], ['G', '切变模量 G', 'GPa']].map(([k, t, u]) => simpleField('mat.' + k, t, u, m.mat[k])).join('')}
${simpleField('allow.mode', '许用应力 [σ]', '', m.allow.mode, { opts: [['ns', '[σ] = σs / ns'], ['direct', '直接给定']] })}${m.allow.mode === 'ns' ? simpleField('allow.ns', '安全因数 ns', '', m.allow.ns) : simpleField('allow.sigma', '[σ]', 'MPa', m.allow.sigma)}
${simpleField('approxW', '抗弯截面系数', '', String(m.approxW), { opts: [['false', 'W = πd³/32（精确）'], ['true', 'W ≈ 0.1d³（机械设计常用）']] })}
<h2>校核项目</h2>${c('th3', '第三强度理论')}${c('th4', '第四强度理论')}${c('eqM', '当量弯矩法（机械设计）')}${c('fatigue', '疲劳安全系数（机械设计）')}${c('stiff', '刚度（挠度、扭转角）')}
${m.checks.eqM ? simpleField('alphaT', '折合系数 α', '', m.alphaT, { num: 1, opts: [[0.6, '0.6（扭矩脉动循环）'], [0.3, '0.3（扭矩不变）'], [1, '1（扭矩对称循环）']] }) : ''}
${m.checks.fatigue ? '<h2>疲劳参数</h2>' + simpleField('torqueCycle', '扭转循环', '', m.torqueCycle, { opts: [['pulse', '脉动循环'], ['sym', '对称循环'], ['static', '静应力']] }) + simpleField('surface', '表面加工', '', m.surface, { opts: Object.entries(SURFACES).map(([k, v]) => [k, v[0]]) }) + simpleField('mat.psi', '折算系数 ψσ', '', m.mat.psi) + simpleField('Sreq', '许用安全系数 [S]', '', m.Sreq) + simpleField('kForm', '综合系数公式', '', m.kForm, { opts: [['pu', 'k/ε + 1/β − 1（机械设计）'], ['liu', 'k/(εβ)（材料力学）']] }) : ''}
${m.checks.stiff ? '<h2>刚度参数</h2>' + simpleField('allow.y', '许用挠度 [y]', 'mm', m.allow.y) + simpleField('allow.phi', '许用扭转角 [φ′]', '°/m', m.allow.phi) : ''}`;
}
const math = s => splitInline(s).map(o => (o.tex !== undefined ? toMathML(o.tex) : esc(o.text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'))).join('');
function sectionReadings() {
  const d = res.critical;
  if (!d) return [];
  const values = [
    ['M', '弯矩 M', d.M / 1e3, 'N·m'],
    ['T', '扭矩 |T|', Math.abs(d.T) / 1e3, 'N·m'],
    ['W', '抗弯截面系数 W', d.sec.W, 'mm³'],
  ];
  if (model.checks.th3 || model.checks.th4) {
    values.push(['sig', '正应力 σ', d.sigma, 'MPa'], ['tau', '切应力 τ', d.tau, 'MPa']);
  }
  if (model.checks.eqM) values.push(['Mca', '当量弯矩 Mca', d.Mca / 1e3, 'N·m']);
  return values;
}
function sectionTitle() {
  const c = model.checks;
  return (c.th3 ? '第三强度理论' : c.th4 ? '第四强度理论' : c.eqM ? '当量弯矩法' : '疲劳') + '危险截面';
}
const showS = v => safetyNumber(v, model.Sreq, n);
const sectionPosition = p => `${n(p.x)} mm（${p.side === '-' ? '左' : '右'}侧）`;
function resultSummary() {
  const d = res.critical;
  return res.checks.map(k => { const u = k.ge ? k.limit / k.value : k.value / k.limit; return `<div class="chk"><div><span>${k.name}</span><span class="r ${k.pass ? 'ok' : 'no'}">${k.pass ? '合格' : '不合格'}</span></div><div><span class="v">${k.id === 'fatigue' ? showS(k.value) : n(k.value)} ${k.unit}</span><span class="hint" style="margin:3px 0 0">${k.ge ? '要求 ≥' : '许用'} ${k.id === 'fatigue' ? safetyNumber(k.limit, k.value, n) : n(k.limit)} ${k.unit}</span></div><div class="bar ${k.pass ? 'ok' : 'no'}"><i style="width:${Math.min(100, u * 100)}%"></i></div></div>`; }).join('')
    + (d ? `<h2>${sectionTitle()}</h2><table class="g"><tr><td>位置 x</td><td class="num">${sectionPosition(d)}</td></tr><tr><td>直径</td><td class="num">φ${n(d.sec.d)}${d.sec.key ? '（键槽处）' : ''}</td></tr>${sectionReadings().map(([, label, v, unit]) => `<tr><td>${label}</td><td class="num">${n(v)} ${unit}</td></tr>`).join('')}</table>` : '');
}
function resPanel() {
  if (!res.ok) return `<p class="no">${res.errors.map(esc).join('<br>')}</p>`;
  if (!res.checks.length) return '<p class="hint">请在“参数”里至少勾选一个校核项目。</p>';
  const ov = (s, k) => `<td><input type="number" step="any" min="0" aria-label="${k}" data-p="overrides.${s.id}.${k}" data-opt="1" placeholder="${n(s.auto[k])}" value="${val(model.overrides[s.id]?.[k])}"></td>`;
  return `<div id="resultSummary">${resultSummary()}</div>`
    + (res.sites ? `<h2>疲劳：各截面系数</h2><p class="hint">灰色为查表值；与你的教材不同时，直接填入即可覆盖。</p>${res.sites.map(s => `<div class="chk"><div><span>${esc(s.name)}<br><span class="hint">x = ${sectionPosition(s.pt)}</span></span><span class="num" data-s="${s.id}">S = ${showS(s.S)}</span></div><table class="g"><tr><th>kσ<th>kτ<th>εσ<th>ετ<th>β</tr><tr>${['ks', 'kt', 'es', 'et', 'beta'].map(k => ov(s, k)).join('')}</tr></table></div>`).join('')}` : '')
    + res.warnings.map(w => `<p class="hint">注意：${esc(w)}</p>`).join('');
}
function handRows() {
  const r = res, R = r.R, T = (k, t, v, u) => ({ k, t, v, u }), o = [];
  for (const c of ['y', 'z']) for (const s of ['A', 'B']) {
    const k = `F${s}${c}`;
    if (R[k] !== undefined) o.push(T(k, `支反力 ${k}`, R[k] * (c === 'y' ? ySign(model) : 1), 'N'));
  }
  for (const row of sectionReadings()) o.push(T(...row));
  for (const c of r.checks) o.push(T(c.id, c.name, c.value, c.unit)); return o;
}
function judge(q) { const h = hand[q.k]; if (h === undefined || h === null) return ''; const e = Math.abs(q.v) < 1e-6 ? (Math.abs(h) < 1e-6 ? 0 : 100) : (h - q.v) / Math.abs(q.v) * 100, ok = Math.abs(e) <= 2; return `<span class="${ok ? 'ok' : 'no'}">${ok ? '一致' : Math.abs(Math.abs(h) - Math.abs(q.v)) <= 0.02 * Math.abs(q.v) ? '符号相反' : `差 ${e > 0 ? '+' : '−'}${Math.abs(e).toFixed(1)}%`}</span>`; }
function handPanel() {
  if (!res.ok) return resPanel();
  return `<p class="hint">手算误差在 2% 以内判为一致。支反力以${ySign(model) > 0 ? '向上' : '向下'}（+y）、向前（+z）为正。${res.critical ? `截面量取${sectionTitle()}（x = ${n(res.critical.x)} mm，${res.critical.side === '-' ? '左' : '右'}侧）。` : ''}</p><table class="g"><tr><th>物理量<th style="width:92px">手算值<th>结果</tr>${handRows().map(q => `<tr><td>${q.t}<br><span class="hint">${q.u}</span></td><td><input type="number" step="any" aria-label="${q.t}" data-h="${q.k}" value="${val(hand[q.k])}"></td><td data-j="${q.k}">${judge(q)}</td></tr>`).join('')}</table><p><button data-act="reveal">显示程序结果</button></p><div id="rv"></div>`;
}
function panelEvents() {
  const P = $('#panel');
  const setPath = (path, v) => { const ks = path.split('.'), k = ks.pop(); let o = model; for (const q of ks) o = o[q] ??= {}; if (v === undefined) delete o[k]; else o[k] = v; if (ks[0] === 'mat' && ['sb', 'ss', 's1', 't1', 'p1'].includes(k) && model.mat.key) { model.mat.key = ''; model.mat.name = model.mat.name + '（自定义）'; } };
  P.addEventListener('input', e => {
    const t = e.target; if (t.dataset.h) { hand[t.dataset.h] = t.value === '' ? undefined : +t.value; $(`[data-j="${t.dataset.h}"]`).innerHTML = judge(handRows().find(q => q.k === t.dataset.h)); return; }
    if (t.id === 'mat') { model.mat = t.value ? material(t.value) : { ...model.mat, key: '', name: '自定义材料' }; return changed(); }
    if (!t.dataset.p) return;
    let v = t.type === 'checkbox' ? t.checked : t.dataset.str ? t.value : t.tagName === 'SELECT' ? (t.dataset.num ? +t.value : t.value) : t.value === '' ? (t.dataset.opt ? undefined : null) : +t.value;
    if (t.dataset.p === 'approxW') v = v === 'true'; setPath(t.dataset.p, v); changed(!!t.dataset.re);
    if (tab === 'res' && res.ok && res.sites) {
      // 覆盖系数可能改变控制截面。保留正在编辑的输入框，实时同步结论、位置和查表值。
      $('#resultSummary').innerHTML = resultSummary();
      for (const s of res.sites) {
        const c = $(`[data-s="${s.id}"]`);
        if (!c) continue;
        c.textContent = 'S = ' + showS(s.S);
        c.closest('.chk').querySelector('.hint').textContent = 'x = ' + sectionPosition(s.pt);
        for (const k of ['es', 'et']) $(`[data-p="overrides.${s.id}.${k}"]`).placeholder = n(s.auto[k]);
      }
    }
  });
  P.addEventListener('change', e => { if (tab === 'res' && e.target.dataset.p) panel(); });
  P.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return; if (t.dataset.set) { setPath(t.dataset.set, +t.dataset.v); return changed(); }
    const a = t.dataset.act, i = +t.dataset.i;
    if (a === 'back') { sel = null; draw(); } if (a === 'del') remove(sel);
    if (a === 'dup') { const o = { ...item(sel), id: newId() }; o.x = Math.min(length(model) - (o.len || 0), o.x + 20); o.name = o.name.replace(/ \d+$/, '') + ' ' + (all().filter(q => q.type === o.type).length + 1); (LOAD_DEFAULTS[o.type] ? model.loads : model.feats).push(o); sel = o.id; changed(); }
    if (a === 'addseg') { const s = model.shaft[model.shaft.length - 1]; if (!s.r) s.r = 2; model.shaft.push({ L: 50, d: Math.max(5, (s.d || 50) - 5), d0: s.d0 || 0, r: 0 }); changed(); }
    if (a === 'rmseg') { model.shaft.splice(i, 1); changed(); }
    if (a === 'reveal') $('#rv').innerHTML = `<table class="g">${handRows().map(q => `<tr><td>${q.t}</td><td class="num">${q.k === 'fatigue' ? showS(q.v) : n(q.v)} ${q.u}</td></tr>`).join('')}</table>`;
  });
}
function panel() {
  $('.tabs').innerHTML = [['par', '参数'], ['res', '结果'], ['hand', '手算对照']].map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`).join('');
  $('#panel').innerHTML = tab === 'par' ? parPanel() : tab === 'res' ? resPanel() : handPanel();
}
function draw(p = true) {
  res = solve(model); if (document.activeElement !== $('#title')) $('#title').value = model.title;
  settings(); canvas();
  const M = $('#msg'); M.hidden = res.ok; if (!res.ok) { M.textContent = res.errors.join('；'); if (res.imbalance !== undefined) { const b = document.createElement('button'); b.textContent = '添加平衡扭矩'; b.onclick = () => { add('torque', length(model)); item(sel).auto = true; changed(); }; M.append(b); } }
  $('#diag').innerHTML = res.ok ? figDiagrams(model, res, diagramKeys(model), { W: view.W, ml: ML, mr: MR, plain: true }).svg : '<p class="hint" style="padding:12px">参数完整后在这里显示弯矩图、扭矩图和轴力图。</p>';
  $('#report').disabled = !res.ok || !res.checks.length; $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  if (p) panel();
}

// —— 报告 ——
let blocks = [], editor;
const FIG = { shaft: '结构简图', scene: '受力图', loads: '计算简图', diagrams: '内力图' };
const html = b => ({ title: () => `<h1>${esc(b.text)}</h1>`, h: () => `<h${b.lv + 1}>${math(b.text)}</h${b.lv + 1}>`, p: () => `<p>${math(b.text)}</p>`, eq: () => `<div class="eq"${b.ind ? ` style="text-align:left;padding-left:${b.ind}em"` : ''}>${toMathML(b.tex, true)}</div>`,
  fig: () => `<figure data-fig="${b.id}" style="text-align:${b.align}"><div class="ft"><b>${FIG[b.id]}</b><label>大小 <input type="range" min="50" max="100" step="5" value="${b.scale * 100}" data-f="w" aria-label="图的大小"></label>${[['left', '靠左'], ['center', '居中'], ['right', '靠右']].map(([k, t]) => `<button data-f="align" data-v="${k}" aria-pressed="${b.align === k}">${t}</button>`).join('')}<button data-f="shift" data-v="-1">上移</button><button data-f="shift" data-v="1">下移</button><button data-f="reset">恢复默认</button></div><div class="fs" style="width:${b.scale * 100}%">${b.svg}</div><figcaption>${b.cap}</figcaption></figure>`,
  table: () => `<div class="tw"><table><caption>${b.cap}</caption><tr>${b.head.map(c => `<th>${math(c)}</th>`).join('')}</tr>${b.rows.map(r => `<tr>${r.map(c => `<td>${math(c)}</td>`).join('')}</tr>`).join('')}</table></div>` })[b.t]();
function preview() {
  const R = $('#rep'), top = R.scrollTop, focus = R.contains(document.activeElement);
  blocks = buildReport(model, res);
  R.innerHTML = `<article class="page">${blocks.map(html).join('')}</article>`; R.scrollTop = top;
  editor.refresh(focus);
  document.querySelectorAll('[data-detail]').forEach(q => q.setAttribute('aria-pressed', String(!!model.detail === (q.dataset.detail === '1'))));
  $('#rview').value = model.view; $('#rfs').value = String(model.figFs || 1); $('#rundo').disabled = !undo.length; $('#rredo').disabled = !redo.length;
}
const figSet = id => ((model.figs ??= {})[id] ??= {});
function reportEvents() {
  const R = $('#rep'), save = () => { changed(false); preview(); };
  editor = figureEditor(R, () => model, figSet, (id, merge) => {
    // 输入时只重绘当前图，并同步导出用的报告块。一次连续输入只产生一条撤销记录。
    remember(merge);
    $('#rundo').disabled = $('#undo').disabled = !undo.length;
    $('#rredo').disabled = $('#redo').disabled = !redo.length;
    const container = R.querySelector(`[data-fig="${id}"] .fs`), focus = container.contains(document.activeElement);
    const fig = reportFigure(model, res, id);
    Object.assign(blocks.find(b => b.id === id), fig);
    container.innerHTML = fig.svg;
    editor.refresh(focus, container);
  });
  R.addEventListener('click', e => {
    const q = e.target.closest('button[data-f]'); if (!q) return; const id = q.closest('figure').dataset.fig, o = figSet(id), v = q.dataset.v;
    if (q.dataset.f === 'align') o.align = v;
    if (q.dataset.f === 'reset') delete model.figs[id];
    if (q.dataset.f === 'shift') { const at = () => blocks.findIndex(k => k.id === id), a = at(); o.shift = (o.shift || 0) + +v; blocks = buildReport(model, res); if (at() === a) o.shift -= +v; }
    save(); R.querySelector(`[data-fig="${id}"]`).scrollIntoView({ block: 'nearest' });
  });
  R.addEventListener('input', e => { if (e.target.dataset.f === 'w') e.target.closest('figure').querySelector('.fs').style.width = e.target.value + '%'; });
  R.addEventListener('change', e => { if (e.target.dataset.f === 'w') { figSet(e.target.closest('figure').dataset.fig).w = e.target.value / 100; save(); } });
  document.querySelectorAll('[data-detail]').forEach(q => { q.onclick = () => { model.detail = q.dataset.detail === '1'; save(); }; });
  $('#rview').onchange = e => { model.view = e.target.value; save(); }; $('#rfs').onchange = e => { model.figFs = +e.target.value; save(); };
  const history = (from, to) => {
    if (!from.length) return;
    editor.clear();
    restore(from, to);
    if (res.ok && res.checks.length) preview(); else $('#dlg').close();
  };
  $('#rundo').onclick = () => history(undo, redo);
  $('#rredo').onclick = () => history(redo, undo);
  addEventListener('keydown', e => {
    if (!$('#dlg').open || /INPUT|SELECT/.test(e.target.tagName) || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    e.preventDefault();
    k === 'y' || e.shiftKey ? history(redo, undo) : history(undo, redo);
  });
}
async function png(f, k = 3) {
  const url = URL.createObjectURL(new Blob([f.svg], { type: 'image/svg+xml' }));
  try { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = f.w * k; c.height = Math.ceil(f.h * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); } finally { URL.revokeObjectURL(url); }
}
function download(data, name, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const fname = () => (model.title || '轴的强度校核').replace(/[\\/:*?"<>|]/g, '_');

function start() {
  palette(); settingEvents(); canvasEvents(); panelEvents(); reportEvents();
  document.querySelectorAll('[data-view]').forEach(q => { q.onclick = () => { model.view = q.dataset.view; changed(false); }; });
  $('#ex').innerHTML += Object.entries(EXAMPLES).map(([k, e]) => `<option value="${k}">${e.name}</option>`).join('');
  $('#ex').onchange = e => { if (e.target.value) load(EXAMPLES[e.target.value].make()); e.target.value = ''; };
  $('#title').oninput = e => { model.title = e.target.value; changed(false); };
  $('#undo').onclick = () => restore(undo, redo); $('#redo').onclick = () => restore(redo, undo);
  $('#new').onclick = () => load(applyStyle(base(), styleOf(model) || 'mechanics'));
  $('#shear').onchange = e => { model.showShear = e.target.checked; changed(false); };
  $('#save').onclick = () => download(JSON.stringify(model, null, 1), fname() + '.json', 'application/json');
  $('#open').onclick = () => $('#file').click();
  $('#file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { load(JSON.parse(await f.text())); } catch (err) { alert('无法打开：' + err.message); } };
  $('.tabs').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) { tab = t; panel(); } });
  $('#report').onclick = () => { editor.clear(); $('#dlg').showModal(); preview(); $('#rep').scrollTop = 0; };
  $('#close').onclick = () => $('#dlg').close();
  $('#dl').onclick = async e => { const b = e.target; b.disabled = true; b.textContent = '正在生成…'; try { download(toDocx(blocks, await Promise.all(blocks.filter(q => q.t === 'fig').map(f => png(f)))), fname() + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); } catch (err) { alert('导出失败：' + err.message); } finally { b.disabled = false; b.textContent = '导出 Word'; } };
  addEventListener('keydown', e => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(e.target.tagName), z = e.key.toLowerCase(); if ($('#dlg').open || typing) return;
    if ((e.ctrlKey || e.metaKey) && (z === 'z' || z === 'y')) { e.preventDefault(); z === 'y' || e.shiftKey ? restore(redo, undo) : restore(undo, redo); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && item(sel)) { e.preventDefault(); remove(sel); }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sel && e.target.closest?.('#canvas')) { e.preventDefault(); moveTo(sel, posOf(sel) + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); changed(); }
    if (e.key === 'Escape' && sel) { sel = null; draw(); }
  });
  let w = 0; new ResizeObserver(() => { const q = $('#canvas').clientWidth; if (q !== w) { w = q; draw(false); } }).observe($('#canvas'));
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* 忽略损坏的存档 */ }
  try { load(saved || EXAMPLES.bend.make()); } catch { load(EXAMPLES.bend.make()); }
}
start();
