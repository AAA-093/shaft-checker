// 教材风格线图（黑白 SVG）。文字标记：*斜体* _下标_
import { bounds, decompose, givenTorque, internalAt, length, moments, segAt } from './calc.js';
import { ySign } from './model.js';
import { esc } from './tex.js';

export const FONT = "'Times New Roman','Liberation Serif','SimSun','Songti SC','Noto Serif CJK SC',serif";
export const n = (v, d = 2) => { const s = Math.abs(v) >= 1000 ? v.toFixed(0) : +v.toFixed(Math.abs(v) >= 100 ? 1 : d) + ''; return s.replace(/^-0$/, '0').replace('-', '−'); };
const f = v => +v.toFixed(2);

export function rich(s) {
  let out = '', down = false;
  for (const m of s.matchAll(/\*([^*]+)\*|_([^_]+)_|([^*_]+|.)/g)) {
    const t = m[1] ?? m[2] ?? m[3], sub = m[2] !== undefined;
    const dy = sub === down ? '' : ` dy="${sub ? 3.5 : -3.5}"`; down = sub;
    out += `<tspan${dy}${sub ? ' font-size="75%"' : ''}${m[1] ? ' font-style="italic"' : ''}>${esc(t)}</tspan>`;
  }
  return out;
}
const widthOf = (s, size) => { let w = 0; for (const m of s.matchAll(/_([^_]+)_|([^*_])/g)) for (const c of m[1] ?? m[2]) w += (c.charCodeAt(0) > 0x2e80 ? 1 : 0.52) * size * (m[1] ? 0.75 : 1); return w; };

// 所有报告图宽度固定。切换简图或剪力图时，按原图高度换算自由标注的纵坐标。
export function atHeight(a, height) {
  const scale = height / a.height;
  const next = { ...a, height, y: f(a.y * scale) };
  if (a.kind !== 'text') next.y2 = f(a.y2 * scale);
  return next;
}

function textSvg(x, y, s, size, anchor, color, attr) {
  return `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" text-anchor="${anchor}" fill="${color || 'currentColor'}" stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke" ${attr}>${rich(s)}</text>`;
}
function fitText(x, y, s, size, anchor, w, h) {
  const span = Math.min(w - 6, widthOf(s, size)), left = anchor === 'middle' ? span / 2 : anchor === 'end' ? span : 0;
  return [Math.max(3 + left, Math.min(w - 3 - span + left, x)), Math.max(size, Math.min(h - size * 0.35, y))];
}
export function markSvg(a, index, fs = 1) {
  const { x, y, x2, y2, kind, color, width } = a, attr = `data-mark="${index}"`;
  if (kind === 'text') {
    const size = (a.size || 14) * fs, pos = fitText(x, y, a.text, size, 'middle', W0, a.height);
    return textSvg(...pos, a.text, size, 'middle', color, attr);
  }
  const w = Math.abs(x2 - x), h = Math.abs(y2 - y);
  let shape = `line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"`, head = '';
  if (kind === 'rect') shape = `rect x="${Math.min(x, x2)}" y="${Math.min(y, y2)}" width="${w}" height="${h}"`;
  if (kind === 'ellipse') shape = `ellipse cx="${f((x + x2) / 2)}" cy="${f((y + y2) / 2)}" rx="${f(w / 2)}" ry="${f(h / 2)}"`;
  if (kind === 'arrow') {
    const angle = Math.atan2(y2 - y, x2 - x), len = Math.min(Math.hypot(w, h), 6 + 2 * width);
    const wing = d => `${f(x2 - len * Math.cos(angle + d))} ${f(y2 - len * Math.sin(angle + d))}`;
    head = `<path d="M${x2} ${y2}L${wing(0.34)}L${wing(-0.34)}Z" fill="currentColor"/>`;
  }
  return `<g ${attr} color="${color || '#000000'}"><${shape} fill="none" stroke="currentColor" stroke-width="${width}"${a.dash ? ' stroke-dasharray="6 4"' : ''}/>${head}</g>`;
}

// 线段落在矩形 b=[x,y,w,h] 内的长度
function inside([x1, y1, x2, y2], b) {
  let t0 = 0, t1 = 1; const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - b[0]], [dx, b[0] + b[2] - x1], [-dy, y1 - b[1]], [dy, b[1] + b[3] - y1]]) {
    if (p === 0) { if (q < 0) return 0; } else { const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); }
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) + 2 : 0;
}
const cover = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const RING = [10, 16, 24, 34, 46].flatMap(d => [[0, -d], [0, d], [d, 0], [-d, 0], [d, -d], [-d, -d], [d, d], [-d, d]]);

/** 画笔。文字在 svg() 时统一排布：先避开其他文字，再避开线条，尽量靠近原位。
 *  o.labels：用户手动偏移 { 文字键: [dx, dy] }；o.fs：字号倍率 */
export class Pen {
  constructor(W, o = {}) {
    this.W = W; this.out = []; this.obs = []; this.segs = []; this.texts = [];
    this.labels = o.labels || {}; this.edits = o.edits || {}; this.marks = o.marks || []; this.fs = o.fs || 1;
  }
  seg(...q) { this.segs.push(q); }
  line(x1, y1, x2, y2, w = 1, extra = '') { this.seg(x1, y1, x2, y2); this.thin(x1, y1, x2, y2, w, extra); }
  /** 细线（剖面线等），排字时不避让 */
  thin(x1, y1, x2, y2, w = 1, extra = '') { this.out.push(`<path d="M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}" stroke="currentColor" stroke-width="${w}" fill="none" ${extra}/>`); }
  path(d, w = 1, fill = 'none', extra = '') {
    if (!/[a-zA]/.test(d)) { const run = []; let x = 0, y = 0, x0 = 0, y0 = 0; for (const [, c, a] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) { const v = a.trim().split(/\s+/).map(Number), [px, py] = [x, y]; if (c === 'H') x = v[0]; else if (c === 'V') y = v[0]; else if (c === 'Z') [x, y] = [x0, y0]; else [x, y] = v; if (c === 'M') [x0, y0] = [x, y]; else run.push([px, py, x, y]); }
      const q = Math.ceil(run.length / 60); for (let i = 0; i < run.length; i += q) { const e = run[Math.min(run.length, i + q) - 1]; this.seg(run[i][0], run[i][1], e[2], e[3]); } } // 密集采样的曲线按弦合并，只用于排字避让
    this.out.push(`<path d="${d}" stroke="currentColor" stroke-width="${w}" fill="${fill}" stroke-linejoin="round" ${extra}/>`);
  }
  head(x, y, a, s = 7) { const p = k => `${f(x - s * Math.cos(a + k))} ${f(y - s * Math.sin(a + k))}`; this.block(x - s * Math.cos(a) / 2 - 3, y - s * Math.sin(a) / 2 - 3, 6, 6); this.out.push(`<path d="M${f(x)} ${f(y)}L${p(0.3)}L${p(-0.3)}Z" fill="currentColor"/>`); }
  arrow(x1, y1, x2, y2, w = 1.3) { this.line(x1, y1, x2, y2, w); this.head(x2, y2, Math.atan2(y2 - y1, x2 - x1)); }
  block(x, y, w, h) { this.obs.push([x, y, w, h]); }
  text(x, y, s, o = {}) { this.texts.push({ x, y, s, o, at: this.out.push('') - 1 }); }
  layout(H) {
    const boxes = [], seen = {}; this.placed = [];
    for (const t of [...this.texts].sort((a, b) => !!b.o.fixed - !!a.o.fixed)) {
      const size = (t.o.size || 12) * this.fs, w = widthOf(t.s, size), anchor = t.o.anchor || 'middle', off = anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0;
      const flip = anchor === 'start' ? [[-w - 10, 0]] : anchor === 'end' ? [[w + 10, 0]] : [[w / 2 + 6, 0], [-w / 2 - 6, 0]];
      let pick, best = Infinity;
      for (const [dx, dy] of t.o.fixed ? [[0, 0]] : [[0, 0], ...(t.o.tries || []), ...flip, ...RING]) {
        let l = t.x + dx - off; l = Math.max(2, Math.min(this.W - 2 - w, l));
        const b = [l, t.y + dy - size * 0.76, w, size * 0.96]; if (b[1] < 1) continue;
        const score = Math.hypot(dx, dy) * 0.9 + boxes.reduce((a, q) => { const c = cover([b[0] - 4, b[1], b[2] + 8, b[3]], q); return a + (c ? 60 + c * 12 : 0); }, 0) + this.obs.reduce((a, q) => a + cover(b, q) * 0.9, 0) + this.segs.reduce((a, q) => a + inside(q, b) * 3, 0);
        if (score < best - 0.01) { best = score; pick = { x: l + off, y: t.y + dy, b }; }
      }
      const n0 = seen[t.s] = (seen[t.s] || 0) + 1, key = t.s + '#' + n0, [ox, oy] = this.labels[key] || [0, 0];
      // 先按原文排版，再套用单个标注的改动，避免改一个字挤动整张图。
      boxes.push(pick.b);
      const edit = this.edits[key], s = edit?.text ?? t.s, fontSize = edit?.size ? edit.size * this.fs : size;
      let x = pick.x + ox, y = pick.y + oy;
      if (edit) [x, y] = fitText(x, y, s, fontSize, anchor, this.W, H);
      const width = widthOf(s, fontSize), left = anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0;
      this.placed.push({ s, b: [x - left, y - fontSize * 0.76, width, fontSize * 0.96] });
      this.out[t.at] = textSvg(x, y, s, fontSize, anchor, edit?.color, `data-l="${esc(key)}"`);
    }
  }
  /** 平面坐标系：横轴 x，纵轴 v */
  axes(x, y, v, sign = 1) {
    this.arrow(x, y, x, y - sign * 28, 1); this.arrow(x, y, x + 30, y, 1);
    this.text(x + 7, y - sign * 22, `*${v}*`, { size: 12, anchor: 'start', fixed: true });
    this.text(x + 27, y + 13, '*x*', { size: 12, fixed: true }); this.text(x - 6, y + 11, '*O*', { size: 11, fixed: true });
  }
  /** 空间坐标系：x 向右，z 始终指向读者 */
  axes3(x, y, sign = 1) {
    this.arrow(x, y, x, y - sign * 28, 1); this.arrow(x, y, x + 32, y, 1); this.arrow(x, y, x - 15, y + 12, 1);
    this.text(x + 6, y - sign * 22, '*y*', { size: 12, anchor: 'start', fixed: true });
    this.text(x + 30, y + 13, '*x*', { size: 12, fixed: true }); this.text(x - 11, y + 23, '*z*', { size: 12, fixed: true });
  }
  dim(x1, x2, y, s, from = y - 14) {
    this.line(x1, from, x1, y + 4, 0.6); this.line(x2, from, x2, y + 4, 0.6);
    if (x2 - x1 > 16) { this.line(x1, y, x2, y, 0.7); this.head(x1, y, Math.PI, 6); this.head(x2, y, 0, 6); }
    else { this.line(x1 - 12, y, x2 + 12, y, 0.7); this.head(x1, y, 0, 6); this.head(x2, y, Math.PI, 6); }
    this.text((x1 + x2) / 2, y - 3.5, s, { size: 11, tries: [[0, 14], [0, -12], [0, 26]] });
  }
  bearing(x, y, fixed) {
    this.block(x - 11, y, 22, 18);
    this.path(`M${f(x)} ${f(y)}l-7 12h14Z`, 1.1, '#fff');
    if (fixed) { this.line(x - 11, y + 12, x + 11, y + 12, 1.1); for (let i = -10; i < 10; i += 5) this.thin(x + i + 3, y + 12, x + i - 1, y + 17, 0.7); }
    else { this.path(`M${f(x - 6)} ${f(y + 14.5)}a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0M${f(x + 1.4)} ${f(y + 14.5)}a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0`, 0.8, '#fff'); this.line(x - 11, y + 17.5, x + 11, y + 17.5, 1.1); }
  }
  wall(x, y, h, left) { this.line(x, y - h, x, y + h, 1.6); for (let i = -h; i < h; i += 6) this.thin(x, y + i, x + (left ? -6 : 6), y + i + 6, 0.7); this.block(left ? x - 7 : x, y - h, 7, 2 * h); }
  svg(H, attrs = '') {
    this.layout(H);
    const marks = this.marks.map((a, i) => markSvg(atHeight(a, f(H)), i, this.fs)).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.W}" height="${f(H)}" viewBox="0 0 ${this.W} ${f(H)}" font-family="${FONT.replace(/"/g, '')}" color="#000" ${attrs}>${this.out.join('')}${marks}</svg>`;
  }
}

/** 截面字母：支承 A、B，其余载荷位置依次 C、D… */
export function letters(m) {
  const out = [], simple = m.support.type === 'simple', L = length(m);
  if (simple) out.push({ x: m.support.a, s: 'A' }, { x: m.support.b, s: 'B' }); else out.push({ x: m.support.type === 'fixL' ? 0 : L, s: 'A' });
  let c = simple ? 67 : 66;
  for (const x of [...new Set(m.loads.flatMap(l => (l.type === 'dist' ? [l.x, l.x + l.len] : [l.x])))].sort((a, b) => a - b))
    if (!out.some(o => Math.abs(o.x - x) < 1e-6)) { out.push({ x, s: c > 90 ? 'P' + (c - 90) : String.fromCharCode(c) }); c++; }
  return out.sort((a, b) => a.x - b.x);
}
export const scaleX = (m, W, ml, mr) => { const L = length(m); return x => ml + x / L * (W - ml - mr); };
export const radiusScale = (m, W, pad, max) => Math.min((W - pad) / length(m), max / Math.max(...m.shaft.map(s => s.d))) / 2;

/** 轴外形（含键槽、配合面、中心线） */
export function drawShaft(p, m, X, y, k, fill = '#fff', sel) {
  const b = bounds(m), L = b[b.length - 1];
  m.shaft.forEach((s, i) => {
    const r = s.d * k, r0 = (s.d0 || 0) * k;
    p.path(`M${f(X(b[i]))} ${f(y - r)}H${f(X(b[i + 1]))}V${f(y + r)}H${f(X(b[i]))}Z`, 1.6, fill, `data-seg="${i}"`);
    if (r0) for (const q of [-r0, r0]) p.line(X(b[i]), y + q, X(b[i + 1]), y + q, 0.8, 'stroke-dasharray="5 3" pointer-events="none"');
  });
  p.line(X(0) - 10, y, X(L) + 10, y, 0.6, 'stroke-dasharray="14 3 2 3" pointer-events="none"');
  const at = x => { let i = b.findIndex((v, j) => j > 0 && x < v - 1e-9); if (i < 1) i = m.shaft.length; return m.shaft[i - 1]; };
  for (const q of m.feats) {
    const s = at(q.x), x1 = X(q.x), x2 = X(q.x + q.len);
    if (q.type === 'key') { const h = Math.max(2, Math.min(q.b * k, (x2 - x1) / 2)); p.path(q.kind === 'A' ? `M${f(x1 + h)} ${f(y - h)}H${f(x2 - h)}A${f(h)} ${f(h)} 0 0 1 ${f(x2 - h)} ${f(y + h)}H${f(x1 + h)}A${f(h)} ${f(h)} 0 0 1 ${f(x1 + h)} ${f(y - h)}Z` : `M${f(x1)} ${f(y - h)}H${f(x2)}V${f(y + h)}H${f(x1)}Z`, 1, fill, `class="item${sel === q.id ? ' sel' : ''}" data-item="${q.id}"`); }
    else for (const g of [-1, 1]) p.line(x1, y + g * (s.d * k + 3), x2, y + g * (s.d * k + 3), 3, `opacity=".55" class="item${sel === q.id ? ' sel' : ''}" data-item="${q.id}"`);
  }
}

export const W0 = 640;
export const ML = 84;
export const MR = 50;
export function figShaft(m, o = {}) {
  const p = new Pen(W0, o), X = scaleX(m, W0, ML, MR), L = length(m), b = bounds(m), k = radiusScale(m, W0, ML + MR, 92), R = Math.max(...m.shaft.map(s => s.d)) * k, y = 44 + R; p.axes3(24, y + 6, ySign(m));
  if (m.support.type === 'simple') { for (const s of ['a', 'b']) { const seg = m.shaft[Math.max(0, b.findIndex((v, i) => i > 0 && m.support[s] <= v) - 1)]; p.bearing(X(m.support[s]), y + seg.d * k, m.support.thrust === s); } }
  else p.wall(X(m.support.type === 'fixL' ? 0 : L), y, R + 14, m.support.type === 'fixL');
  drawShaft(p, m, X, y, k);
  m.shaft.forEach((s, i) => p.text((X(b[i]) + X(b[i + 1])) / 2, y - s.d * k - 6, `*φ*${n(s.d)}` + (s.d0 ? `/*φ*${n(s.d0)}` : ''), { size: 11 }));
  const y1 = y + R + 42; if (m.shaft.length > 1) m.shaft.forEach((s, i) => p.dim(X(b[i]), X(b[i + 1]), y1, n(s.L), y + R + 24));
  const yT = m.shaft.length > 1 ? y1 + 30 : y1; p.dim(X(0), X(L), yT, n(L), y + R + 24);
  return { svg: p.svg(yT + 14), w: W0, h: yT + 14, placed: p.placed };
}

function torqueGlyph(p, x, y, pos, label, R = 16, side = false) {
  p.path(`M${f(x - 3)} ${f(y + R - 1)}A${f(3 + R / 4)} ${f(R)} 0 1 1 ${f(x + 3)} ${f(y + R - 1)}`, 1.3); pos ? p.head(x - 4, y + R - 2, Math.PI * 0.35, 6) : p.head(x + 4, y + R - 2, Math.PI * 0.65, 6);
  p.block(x - 4 - R / 4, y - R, 8 + R / 2, 2 * R); side ? p.text(x + 38, y + 18, label, { size: 12, anchor: 'start' }) : p.text(x, y - R - 5, label, { size: 11 });
}
/** 三行计算简图：铅垂面、水平面、扭矩与轴向力 */
export function figLoads(m, res, o = {}) {
  const p = new Pen(W0, o), X = scaleX(m, W0, ML, MR), L = res.L, rows = [['V', '铅垂面 *xy*'], ['H', '水平面 *xz*'], ['T', '扭矩与轴向力']];
  const isT = res.prims.some(q => q.k === 'T' || (q.k === 'N' && q.v)), lt = letters(m); let y = 76, idx = 0;
  const big = Math.max(1, ...res.prims.filter(q => q.k === 'F').map(q => Math.abs(q.v)));
  for (const [plane, title] of rows) {
    if (plane === 'T' && !isT) continue;
    p.text(4, y - 60, `(${'abc'[idx++]}) ${title}`, { anchor: 'start', size: 12, fixed: true });
    const sign = plane === 'H' ? 1 : ySign(m);
    p.line(X(0), y, X(L), y, 2.6); p.axes(20, y + 14 * sign, plane === 'H' ? 'z' : 'y', sign);
    if (m.support.type === 'simple') { if (plane !== 'T') for (const s of ['a', 'b']) p.bearing(X(m.support[s]), y + 1, m.support.thrust === s); }
    else { p.wall(X(m.support.type === 'fixL' ? 0 : L), y, 18, m.support.type === 'fixL'); }
    for (const o of lt) p.text(X(o.x) + (plane === 'T' ? 15 : 8), y + 13, `*${o.s}*`, { size: 12, tries: [[plane === 'T' ? -30 : -16, 0], [8, 0], [-22, 0]] });
    for (const q of res.prims) {
      const x = X(q.x);
      if (q.plane === plane && q.k === 'F') {
        // 箭头取物理方向，不随坐标选择翻转；向上的支反力箭头避开轴承符号。
        const ratio = Math.abs(q.v) / big, up = q.v > 0, belowBearing = up && q.react && m.support.type === 'simple';
        const y2 = y + (belowBearing ? 21 : up ? 1.5 : -1.5);
        const y1 = y2 + (belowBearing ? 18 + 12 * ratio : (up ? 1 : -1) * (24 + 18 * ratio));
        p.arrow(x, y1, x, y2);
        const label = (q.name ? `*F*_${q.name.slice(1)}_=` : '') + n(Math.abs(q.v));
        p.text(x + 5, up ? y1 + 3 : y1 + 6, label + ' N', { size: 11, anchor: 'start' });
      }
      if (q.plane === plane && q.k === 'M') {
        const cw = q.v > 0; p.path(`M${f(x - 11)} ${y + 10}A15 15 0 1 1 ${f(x + 11)} ${y + 10}`, 1.2); cw ? p.head(x + 10, y + 11, Math.PI * 0.72) : p.head(x - 10, y + 11, Math.PI * 0.28);
        p.block(x - 15, y - 15, 30, 25); p.text(x, y - 19, `${n(Math.abs(q.v) / 1e3)} N·m`, { size: 11 });
      }
      if (q.plane === plane && q.k === 'Q') {
        const x2 = X(q.b), qm = Math.max(Math.abs(q.q1), Math.abs(q.q2)) || 1, N = Math.max(3, Math.round((x2 - x) / 16)), tail = v => y + v / qm * 24; // 向下的力画在轴线上方
        p.line(x, tail(q.q1), x2, tail(q.q2), 1, 'data-q="1"');
        for (let i = 0; i <= N; i++) { const v = q.q1 + (q.q2 - q.q1) * i / N, xi = x + (x2 - x) * i / N; if (Math.abs(tail(v) - y) > 7) { p.line(xi, tail(v), xi, y, 0.9); p.head(xi, y + Math.sign(v) * 1.5, v < 0 ? Math.PI / 2 : -Math.PI / 2, 5); } }
        p.text((x + x2) / 2, q.q1 + q.q2 < 0 ? y - 29 : y + 37, q.q1 === q.q2 ? `*q*=${n(Math.abs(q.q1))} N/mm` : `*q*=${n(Math.abs(q.q1))}～${n(Math.abs(q.q2))} N/mm`, { size: 11 });
      }
      if (plane === 'T' && q.k === 'T') torqueGlyph(p, x, y, q.v > 0, `${n(Math.abs(q.v) / 1e3)} N·m`);
      if (plane === 'T' && q.k === 'N' && q.v) { const s = Math.sign(q.v); p.arrow(x + s * 4, y + 25, x + s * 34, y + 25); p.line(x, y, x, y + 28, 0.6); p.text(x + s * 19, y + 39, `${n(Math.abs(q.v))} N`, { size: 11 }); }
    }
    y += plane === 'T' ? 50 : 136;
  }
  return { svg: p.svg(y - (isT ? 0 : 74)), w: W0, h: y - (isT ? 0 : 74), placed: p.placed };
}

const BANDS = {
  FV: ['*F*_Sy_', 'N', 1], FH: ['*F*_Sz_', 'N', 1], MV: ['*M*_V_', 'N·m', 1e3], MH: ['*M*_H_', 'N·m', 1e3],
  M: ['*M*', 'N·m', 1e3], T: ['*T*', 'N·m', 1e3], N: ['*F*_N_', 'N', 1], Mca: ['*M*_ca_', 'N·m', 1e3],
};
export const diagramKeys = m => [...(m.showShear ? ['FV', 'FH'] : []), 'MV', 'MH', 'M', 'T', 'N', ...(m.checks.eqM ? ['Mca'] : [])];
/** 叠放的内力图。keys 指定要画的量；o 可覆盖宽度与边距以便与界面画布对齐 */
export function figDiagrams(m, res, keys, o = {}) {
  const W = o.W || W0, ml = o.ml ?? ML, mr = o.mr ?? MR, p = new Pen(W, o), X = scaleX(m, W, ml, mr), H = o.band || 36, lt = letters(m);
  const sign = m.diagramPositive === 'down' ? -1 : 1;
  let y = 6, idx = 0;
  const use = keys.filter(k => res.curve.some(c => Math.abs(c[k]) > 1e-6));
  for (const key of use) {
    const [name, unit, div] = BANDS[key], pts = res.curve, mx = Math.max(...pts.map(c => Math.abs(c[key]))), pos = pts.some(c => c[key] > mx * 1e-6), neg = pts.some(c => c[key] < -mx * 1e-6);
    // 纵轴方向只影响纸面位置，内力的代数值及左右极限不变。
    const above = sign > 0 ? pos : neg, below = sign > 0 ? neg : pos;
    const y0 = y + (above ? H : 0) + (sign > 0 ? 28 : 20), Y = v => y0 - sign * v / mx * H;
    const tip = y0 - sign * ((pos ? H : 0) + 26);
    p.arrow(X(0), y0 + sign * (neg ? H : 0), X(0), tip, 1);
    p.arrow(X(0), y0, X(res.L) + 26, y0, 1); p.text(X(res.L) + 24, y0 + 13, '*x*', { size: 12, fixed: true });
    p.text(X(0) - 7, tip + 4 * sign + 3, `${name}/(${unit})`.replace('/(N)', '/N'), { anchor: 'end', size: 12, fixed: true }); p.text(X(0) - 5, y0 + 4, '*O*', { anchor: 'end', size: 11, fixed: true });
    if (!o.plain) p.text(4, y0 + 4, `(${'abcdefgh'[idx++]})`, { anchor: 'start', size: 12, fixed: true });
    const combined = key === 'M' || key === 'Mca';
    const at = x => { const s = internalAt(res.prims, x); return combined ? moments(m, s)[key] : s[key]; };
    let d = `M${f(X(0))} ${f(y0)}`;
    for (const [i, c] of pts.entries()) {
      // 即使分量线性变化，合成和当量弯矩也不一定是直线。在相邻截面之间补点，不跨越跳变。
      if (combined && i) {
        const x0 = pts[i - 1].x, steps = Math.ceil((X(c.x) - X(x0)) / 5);
        for (let j = 1; j < steps; j++) {
          const x = x0 + (c.x - x0) * j / steps;
          d += `L${f(X(x))} ${f(Y(at(x)))}`;
        }
      }
      d += `L${f(X(c.x))} ${f(Y(c[key]))}`;
    }
    d += `L${f(X(res.L))} ${f(y0)}`;
    // 教材画法：图形内用垂直于轴线的细线
    for (let x = X(0) + 4; x < X(res.L); x += 7) { const v = at((x - ml) / (W - ml - mr) * res.L); if (Math.abs(v / mx) > 0.02) p.thin(x, y0, x, Y(v), 0.45); }
    p.path(d, 1.6);
    const lab = [];
    for (const e of res.events) { const [a, b] = ['-', '+'].map(s => pts.find(c => Math.abs(c.x - e) < 1e-6 && c.side === s)?.[key] ?? 0); if (Math.abs(a - b) > mx * 1e-3) lab.push([e, a, -1], [e, b, 1]); else lab.push([e, a, 0]); }
    const top = pts.reduce((a, c) => (Math.abs(c[key]) > Math.abs(a[key]) * (1 + 1e-6) ? c : a)); if (!lab.some(q => Math.abs(q[0] - top.x) < 1e-6)) lab.push([top.x, top[key], 0]);
    const flat = key === 'T' || key === 'N' || key[0] === 'F', done = [];
    lab.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    for (const [x, v, side] of lab) {
      if (Math.abs(v) < mx * 5e-3 || done.some(q => Math.abs(q[1] - v) < mx * 5e-3 && (flat || Math.abs(X(q[0]) - X(x)) < 40))) continue;
      // 折线上的中间点（非折点）不标注
      if (!flat && !side) { const e = 1e-3 * res.L, l = at(x - e), r = at(x + e); if (x > e && x < res.L - e && Math.abs(l + r - 2 * v) < mx * 1e-5 && x !== top.x) continue; }
      done.push([x, v]);
      // 突变处：左极限值标在左侧，右极限值标在右侧
      const both = side && lab.filter(q => q[0] === x && Math.abs(q[1]) > mx * 5e-3).length > 1;
      const dy = sign * v > 0 ? -12 : 12, labelY = Y(v) + (dy < 0 ? -4 : 12);
      if (both) p.text(X(x) + side * 4, labelY, n(v / div), { size: 11, anchor: side < 0 ? 'end' : 'start', tries: [[side * 8, 0], [side * 14, 0], [0, dy]] });
      else p.text(X(x), labelY, n(v / div), { size: 11, tries: [[20, 0], [-20, 0], [0, dy]] });
    }
    for (const q of lt) p.text(X(q.x), y0 + (below && !above ? -4 : 12), `*${q.s}*`, { size: 11, tries: [[-8, 0], [8, 0], [-14, 0], [14, 0]] });
    y = y0 + (below ? H : 0) + (sign > 0 ? 20 : 28);
  }
  return { svg: p.svg(y + 4), w: W, h: y + 4, keys: use, placed: p.placed };
}

const proj = (V, H) => [-0.62 * H, -V + 0.45 * H]; // y 向上，z 斜向左下（指向读者）
/** 空间受力图。mode='full' 画轴的真实外形与零件；'simple' 把轴画成一条线、把力简化到轴线上 */
export function figScene(m, res, o = {}) {
  const W = o.W || W0, sel = o.sel, simple = o.mode === 'simple', L = length(m), p = new Pen(W, o), X = scaleX(m, W, ML, MR), b = bounds(m), k = simple ? 0 : radiusScale(m, W, ML + MR, 84);
  const y = simple ? 128 : 150, rAt = x => m.shaft[segAt(m, Math.max(0, Math.min(L, x)))].d * k, num = (v, u) => `${n(Math.abs(v || 0))} ${u}`;
  const open = (id, name) => p.out.push(!o.live ? '<g>' : `<g class="item${sel === id ? ' sel' : ''}" data-item="${id}" tabindex="0" role="button" aria-label="${esc(name)}">`), close = () => p.out.push('</g>'), hit = (x, y1, w, h) => o.live && p.out.push(`<rect x="${f(x)}" y="${f(y1)}" width="${f(w)}" height="${f(h)}" fill="transparent"/>`);
  p.axes3(24, 42, ySign(m));
  const sup = () => { if (m.support.type === 'simple') for (const s of ['a', 'b']) { const x = X(m.support[s] || 0), r = rAt(m.support[s]) + (simple ? 1.5 : 0); open('sup' + s, '支承 ' + s.toUpperCase()); hit(x - 14, y + r, 28, 22); p.bearing(x, y + r, m.support.thrust === s); close(); } else p.wall(X(m.support.type === 'fixL' ? 0 : L), y, simple ? 24 : 58, m.support.type === 'fixL'); };
  sup();
  if (simple) { p.line(X(0), y, X(L), y, 3.2, 'data-seg="0"'); for (const q of m.feats) { open(q.id, q.name); hit(X(q.x), y - 6, X(q.x + q.len) - X(q.x), 12); p.thin(X(q.x), y - 4, X(q.x + q.len), y - 4, 1, 'stroke-dasharray="3 2"'); close(); } }
  else drawShaft(p, m, X, y, k, '#fff', sel);
  const kd = Math.min(k, 66 / (Math.max(1, ...m.loads.map(l => l.d || l.D || 0)) / 2));
  const vec = (x, y0, V, H, len, from, label) => { const [dx, dy] = proj(V, H), h = Math.hypot(dx, dy) || 1, ux = dx / h, uy = dy / h, s = from ? 1 : -1, tx = x + s * ux * len, ty = y0 + s * uy * len; from ? p.arrow(x, y0, tx, ty) : p.arrow(tx, ty, x, y0); if (label) p.text(tx + s * ux * 9, ty + s * uy * 9 + 4, label, { size: 12, anchor: Math.abs(ux) < 0.3 ? 'middle' : s * ux > 0 ? 'start' : 'end' }); };
  // cw 指图面上的转向；水平面从上方看，正力偶（z→x）在图面上为逆时针
  const arcM = (x, r, cw, fl, label) => { p.path(`M${f(x - r * 0.8)} ${f(y + r * 0.5 * fl)}A${f(r)} ${f(r * fl)} 0 1 1 ${f(x + r * 0.8)} ${f(y + r * 0.5 * fl)}`, 1.4); cw ? p.head(x + r * 0.8, y + r * 0.5 * fl, Math.PI * 0.72) : p.head(x - r * 0.8, y + r * 0.5 * fl, Math.PI * 0.28); p.block(x - r, y - r * fl, 2 * r, 6); p.text(x, y - r * fl - 6, label, { size: 12 }); };
  const parts = m.loads.map((l, i) => { if (res.ok) return res.loads[i]; const t = givenTorque(l); return { l, ...decompose(l, Number.isFinite(t) ? t : 0) }; });
  const big = Math.max(1, ...parts.flatMap(q => [Math.abs(q.v.Fy || 0), Math.abs(q.v.Fz || 0)]));
  m.loads.forEach((l, i) => {
    const x = X(+l.x || 0), a = (l.ang || 0) * Math.PI / 180, V = Math.sin(a), H = Math.cos(a), R = rAt(+l.x || 0), { v, prims } = parts[i], T = v.T || 0; open(l.id, l.name);
    if (l.type === 'dist') {
      const x2 = X(l.x + (l.len || 0)), N = Math.max(2, Math.round((x2 - x) / 18)), qm = Math.max(Math.abs(l.q1), Math.abs(l.q2)) || 1, [dx, dy] = proj(V, H), tail = [];
      const side = l.q1 + l.q2 < 0 ? -1 : 1, surface = side * R;
      for (let j = 0; j <= N; j++) { const q = (l.q1 + (l.q2 - l.q1) * j / N) / qm * 38, xi = x + (x2 - x) * j / N, tx = xi - dx * surface, ty = y - dy * surface; tail.push(`${f(tx - dx * q)} ${f(ty - dy * q)}`); if (Math.abs(q) > 6) p.arrow(tx - dx * q, ty - dy * q, tx, ty, 1); }
      p.path('M' + tail.join('L'), 1.1); hit(x, y - Math.max(R, 8), x2 - x, 2 * Math.max(R, 8));
      const label = `*q*=${n(Math.abs(l.q1))}${l.q1 === l.q2 ? '' : '～' + n(Math.abs(l.q2))} N/mm`;
      p.text((x + x2) / 2 - dx * side * (R + 46), y - dy * side * (R + 46) + 4, label, { size: 12 });
    } else if (simple) {
      hit(x - 12, y - 20, 24, 40);
      for (const [c, val, PV, PH] of [['y', v.Fy, 1, 0], ['z', v.Fz, 0, 1]]) if (val) {
        const s = Math.sign(val);
        vec(x, y, PV * s, PH * s, 44 + 22 * Math.abs(val) / big, false, `*F*_${c}${i + 1}_=${num(val, 'N')}`);
      }
      for (const q of prims) if (q.k === 'M') arcM(x, 34, (q.v > 0) === (q.plane === 'V'), q.plane === 'H' ? 0.5 : 1, `*M*_e${q.plane}${i + 1}_=${num(q.v / 1e3, 'N·m')}`);
      if (T) torqueGlyph(p, x, y, T > 0, `*T*_${i + 1}_=${num(T / 1e3, 'N·m')}`, 22, prims.length > 1);
      const N = prims.find(q => q.k === 'N'); if (N?.v) { const s = Math.sign(N.v); p.arrow(x + s * 6, y + 9, x + s * 58, y + 9, 1.5); p.text(x + s * 40, y + 23, `*F*_x${i + 1}_=${num(N.v, 'N')}`, { size: 12 }); }
      p.block(x - 2, y - 2, 4, 4); p.out.push(`<circle cx="${f(x)}" cy="${y}" r="2.6" fill="currentColor"/>`);
    } else {
      if (l.type === 'force') {
        const s = Math.sign(l.F), [dx, dy] = proj(V * s, H * s);
        hit(x - 10, y - R, 20, 2 * R);
        if (s) vec(x - dx * R, y - dy * R, V * s, H * s, 46, false, `*F*=${num(l.F, 'N')}`);
        else p.text(x, y - R - 7, '*F*=0 N');
      }
      if (l.type === 'couple') { hit(x - 12, y - R, 24, 2 * R); arcM(x, R + 16, (l.M >= 0) === (l.plane === 'V'), l.plane === 'H' ? 0.6 : 1, `*M*_e_=${num(l.M, 'N·m')}`); }
      if (l.type === 'axial') {
        const s = Math.sign(l.F);
        hit(x - 6, y - R, 12, 2 * R);
        if (s) p.arrow(x, y, x + s * 46, y, 2);
        p.text(x + s * 26, y - 8, `*F*=${num(l.F, 'N')}`, { size: 12 });
      }
      if (l.type === 'torque') { hit(x - 12, y - R - 10, 24, 2 * R + 20); torqueGlyph(p, x, y, l.auto ? T > 0 : l.T > 0, `*T*=${l.auto && !res.ok ? '?' : n(Math.abs(T) / 1e3)} N·m`, R + 12); }
      if (l.type === 'ecc') {
        const e = Math.max(R + 14, Math.min(74, (l.e || 0) * k * 2)), [dx, dy] = proj(V, H), px = x + dx * e, py = y + dy * e, s = Math.sign(l.F);
        hit(x - 9, y - R, 18, 2 * R);
        p.line(x, y, px, py, 4, 'opacity=".55"');
        if (!s) p.text(px, py - 7, '*F*=0 N');
        else if (l.mode === 'trans') vec(px, py, -H * s, V * s, 44, true, `*F*=${num(l.F, 'N')}`);
        else { p.arrow(px, py, px + s * 46, py); p.text(px + s * 26, py - 7, `*F*=${num(l.F, 'N')}`, { size: 12 }); }
      }
      if (l.type === 'gear' || l.type === 'pulley') {
        const r = Math.max(R + 8, (l.d || l.D || 0) / 2 * kd), w = l.type === 'gear' ? 9 : 11, [dx, dy] = proj(V, H);
        p.path(`M${f(x - w)} ${f(y - r)}H${f(x + w)}V${f(y + r)}H${f(x - w)}Z`, 1.5, '#fff', 'fill-opacity=".82"'); p.block(x - w, y - r, 2 * w, 2 * r);
        if (l.type === 'gear') {
          for (const q of [-r + 4, r - 4]) p.thin(x - w - 4, y + q, x + w + 4, y + q, 0.7, 'stroke-dasharray="8 2 2 2"');
          const sl = l.kind === 'helical' && l.mode !== 'forces' ? (l.hand === 'R' ? -5 : 5) : 0; for (let g = -r + 9; g < r - 6; g += 6) p.thin(x - w, y + g + sl, x + w, y + g - sl, 0.4);
          const px = x + dx * r, py = y + dy * r, s = Math.sign(T), radial = Math.sign(v.Fr);
          if (s) vec(px, py, -H * s, V * s, 40, true, '*F*_t_');
          if (radial) vec(px, py, -V * radial, -H * radial, 28, false, '*F*_r_');
          if (v.Fa) { const q = Math.sign(v.Fa); p.arrow(px, py, px + q * 34, py); p.text(px + q * 38, py + 4, '*F*_a_', { size: 12, anchor: q > 0 ? 'start' : 'end' }); }
        } else {
          for (const g of [-7, 7]) p.thin(x - w, y + g, x + w, y + g, 0.5);
          for (const [j, shift, extra] of [[1, 5, 34], [2, -5, 24]]) {
            const s = Math.sign(v['F' + j]);
            if (s) vec(x + Math.abs(dy) * shift, y + Math.abs(dx) * shift, V * s, H * s, r + extra, true, `*F*_${j}_`);
          }
        }
        p.text(x, y - r - 6, esc(l.name) === l.name ? l.name.replace(/[*_]/g, '') : '', { size: 11 });
      }
    }
    close();
  });
  const yl = simple ? y + 40 : y + 130; for (const q of letters(m)) p.text(X(q.x), simple ? y + 36 : yl, `*${q.s}*`, { size: 13, tries: [[-10, 0], [10, 0]] });
  const pos = [...new Set([0, L, ...letters(m).map(q => q.x), ...(simple ? [] : b)].map(v => +v.toFixed(3)))].sort((q, w) => q - w); let yd = yl + (simple ? (parts.some(q => q.v.Fy > 0) ? 72 : 40) : 26); // 向上的力画在轴线下方，尺寸线让开
  if (pos.length > 2) { for (let i = 0; i + 1 < pos.length; i++) p.dim(X(pos[i]), X(pos[i + 1]), yd, n(pos[i + 1] - pos[i]), yd - 8); yd += 28; }
  p.dim(X(0), X(L), yd, n(L), yd - 18);
  return { svg: p.svg(yd + 16), w: W, h: yd + 16, placed: p.placed };
}
