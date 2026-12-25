// LaTeX 子集 → AST → MathML（界面预览）/ OMML（Word 原生可编辑公式）
const SYM = { alpha: 'α', beta: 'β', gamma: 'γ', sigma: 'σ', tau: 'τ', pi: 'π', varphi: 'φ', phi: 'φ', psi: 'ψ', varepsilon: 'ε', theta: 'θ' };
const OPS = { times: '×', cdot: '·', le: '≤', ge: '≥', lt: '<', gt: '>', approx: '≈', pm: '±', sum: '∑', Rightarrow: '⇒', circ: '°', quad: '\u2003', ',': '\u2009' };

export function parseTex(src) {
  let i = 0;
  const group = () => { while (src[i] === ' ') i++; if (src[i] === '{') { i++; const g = row('}'); i++; return g; } return { t: 'row', c: [atom()] }; };
  const raw = () => { let n = 1, s = ''; i++; while (i < src.length) { const c = src[i++]; if (c === '{') n++; if (c === '}' && !--n) break; s += c; } return s; };
  function atom() {
    const c = src[i];
    if (c === '{') return group();
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i)); i += m[0].length; const k = m[1];
      if (k === 'frac') return { t: 'frac', a: group(), b: group() };
      if (k === 'sqrt') return { t: 'sqrt', a: group() };
      if (k === 'left') { const l = src[i++], body = row('\\right'); i += 6; return { t: 'paren', l, r: src[i++], a: body }; }
      if (k === 'mathrm') return { t: 'r', k: 'p', s: raw() };
      if (k === 'text') return { t: 'r', k: 'text', s: raw() };
      if (['tan', 'cos', 'sin', 'max', 'min'].includes(k)) return { t: 'r', k: 'p', s: k };
      if (SYM[k]) return { t: 'r', k: 'i', s: SYM[k] };
      if (OPS[k]) return { t: 'r', k: 'o', s: OPS[k] };
      throw new Error('未知公式命令 \\' + k);
    }
    const n = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i));
    if (n) { i += n[0].length; return { t: 'r', k: 'n', s: n[0] }; }
    i++;
    if (/[a-zA-Z]/.test(c)) return { t: 'r', k: 'i', s: c };
    return { t: 'r', k: 'o', s: c === '-' ? '−' : c };
  }
  function row(end) {
    const c = [];
    while (i < src.length && !src.startsWith(end, i)) {
      if (src[i] === ' ') { i++; continue; }
      let a = atom(), sub, sup;
      while (src[i] === '_' || src[i] === '^') { if (src[i++] === '_') sub = group(); else sup = group(); }
      if (sub || sup) a = { t: 'script', a, sub, sup };
      c.push(a);
    }
    return { t: 'row', c };
  }
  return row('\u0000');
}
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function ml(n) {
  switch (n.t) {
    case 'row': return `<mrow>${n.c.map(ml).join('')}</mrow>`;
    case 'frac': return `<mfrac>${ml(n.a)}${ml(n.b)}</mfrac>`;
    case 'sqrt': return `<msqrt>${ml(n.a)}</msqrt>`;
    case 'paren': return `<mrow><mo>${n.l}</mo>${ml(n.a)}<mo>${n.r}</mo></mrow>`;
    case 'script': return n.sub && n.sup ? `<msubsup>${ml(n.a)}${ml(n.sub)}${ml(n.sup)}</msubsup>` : n.sub ? `<msub>${ml(n.a)}${ml(n.sub)}</msub>` : `<msup>${ml(n.a)}${ml(n.sup)}</msup>`;
  }
  const s = esc(n.s);
  if (n.k === 'n') return `<mn>${s}</mn>`;
  if (n.k === 'i') return /[α-ωε]/.test(n.s) ? `<mi mathvariant="normal" style="font-style:italic">${s}</mi>` : `<mi>${s}</mi>`; // 希腊字母用普通字形，避免缺少数学字体时显示为方框
  if (n.k === 'p') return `<mi mathvariant="normal">${s}</mi>`;
  if (n.k === 'text') return `<mtext>${s}</mtext>`;
  return /^\s$/.test(n.s) ? `<mspace width="${n.s === '\u2003' ? 1 : 0.17}em"/>` : `<mo${n.s === '∑' ? ' largeop="false"' : ''}>${s}</mo>`;
}
export const toMathML = (tex, block = false) => `<math${block ? ' display="block"' : ''}>${ml(parseTex(tex))}</math>`;

const CM = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>';
function run(k, s) {
  if (k === 'text') return `<m:r><m:rPr><m:nor/></m:rPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/></w:rPr><m:t xml:space="preserve">${esc(s)}</m:t></m:r>`;
  return `<m:r>${k === 'p' ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<w:rPr>${CM}</w:rPr><m:t xml:space="preserve">${esc(s)}</m:t></m:r>`;
}
const ctrl = `<m:ctrlPr><w:rPr>${CM}</w:rPr></m:ctrlPr>`;
function om(n) {
  switch (n.t) {
    case 'row': {
      let out = '', buf = null; const flush = () => { if (buf) out += run(buf.k, buf.s); buf = null; };
      for (const c of n.c) {
        if (c.t !== 'r') { flush(); out += om(c); continue; }
        const k = c.k === 'p' || c.k === 'text' ? c.k : 'i';
        if (buf && buf.k === k) buf.s += c.s; else { flush(); buf = { k, s: c.s }; }
      }
      flush(); return out;
    }
    case 'r': return om({ t: 'row', c: [n] });
    case 'frac': return `<m:f><m:fPr>${ctrl}</m:fPr><m:num>${om(n.a)}</m:num><m:den>${om(n.b)}</m:den></m:f>`;
    case 'sqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/>${ctrl}</m:radPr><m:deg/><m:e>${om(n.a)}</m:e></m:rad>`;
    case 'paren': return `<m:d><m:dPr><m:begChr m:val="${n.l}"/><m:endChr m:val="${n.r}"/>${ctrl}</m:dPr><m:e>${om(n.a)}</m:e></m:d>`;
    case 'script': {
      const e = `<m:e>${om(n.a)}</m:e>`, b = n.sub && `<m:sub>${om(n.sub)}</m:sub>`, p = n.sup && `<m:sup>${om(n.sup)}</m:sup>`;
      if (b && p) return `<m:sSubSup><m:sSubSupPr>${ctrl}</m:sSubSupPr>${e}${b}${p}</m:sSubSup>`;
      return b ? `<m:sSub><m:sSubPr>${ctrl}</m:sSubPr>${e}${b}</m:sSub>` : `<m:sSup><m:sSupPr>${ctrl}</m:sSupPr>${e}${p}</m:sSup>`;
    }
  }
}
export const toOMML = tex => `<m:oMath>${om(parseTex(tex))}</m:oMath>`;
/** 把 “文字 $公式$ 文字” 拆成片段 */
export const splitInline = s => s.split('$').map((v, i) => (i % 2 ? { tex: v } : { text: v })).filter(o => (o.tex ?? o.text) !== '');
