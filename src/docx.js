// 报告块 → .docx（自写 OOXML + 无压缩 ZIP，无第三方依赖）
import { esc, splitInline, toOMML } from './tex.js';

const CRC = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = u => { let c = ~0; for (const b of u) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files) {
  const enc = new TextEncoder(), parts = [], cd = []; let off = 0, cdLen = 0;
  for (const [name, data] of files) {
    const nm = enc.encode(name), d = typeof data === 'string' ? enc.encode(data) : data, crc = crc32(d);
    const common = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(4, 0, true); v.setUint16(6, 0, true); v.setUint16(8, 0x21, true); v.setUint32(10, crc, true); v.setUint32(14, d.length, true); v.setUint32(18, d.length, true); v.setUint16(22, nm.length, true); };
    const h = new Uint8Array(30 + nm.length); let v = new DataView(h.buffer); v.setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4)); h.set(nm, 30);
    const c = new Uint8Array(46 + nm.length); v = new DataView(c.buffer); v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(new DataView(c.buffer, 6)); v.setUint32(42, off, true); c.set(nm, 46);
    parts.push(h, d); cd.push(c); off += h.length + d.length; cdLen += c.length;
  }
  const e = new Uint8Array(22), v = new DataView(e.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(8, cd.length, true); v.setUint16(10, cd.length, true); v.setUint32(12, cdLen, true); v.setUint32(16, off, true);
  const all = [...parts, ...cd, e], out = new Uint8Array(off + cdLen + 22); let o = 0; for (const a of all) { out.set(a, o); o += a.length; } return out;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const run = (t, b) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
function inline(s) {
  let bold = false;
  return splitInline(s).map(o => (o.tex !== undefined ? toOMML(o.tex) : o.text.split('**').map((t, i) => { if (i) bold = !bold; return t ? run(t, bold) : ''; }).join(''))).join('');
}
const para = (style, body, ppr = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${ppr}</w:pPr>${body}</w:p>`;
function table(b) {
  // 短汇总表与结论同页，避免结论单独占一页。
  const keep = b.keepNext ? '<w:keepNext/>' : '';
  const n = b.head.length, total = 8787, first = n > 8 ? 2.6 : n <= 4 ? 1.6 : 1.3, unit = total / (n - 1 + first), ws = b.head.map((_, i) => Math.round(unit * (i ? 1 : first)));
  const bd = (k, z) => `<w:${k} w:val="single" w:sz="${z}" w:space="0" w:color="000000"/>`;
  const row = (cells, head) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${ws[i]}" w:type="dxa"/>${head ? `<w:tcBorders>${bd('bottom', 6)}</w:tcBorders>` : ''}<w:vAlign w:val="center"/></w:tcPr>${para('TableText', inline(c), keep)}</w:tc>`).join('')}</w:tr>`;
  return para('Caption', inline(b.cap), '<w:keepNext/>') + `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${bd('top', 12)}${bd('bottom', 12)}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${row(b.head, true)}${b.rows.map(r => row(r)).join('')}</w:tbl>` + (b.keepNext ? '' : para('TableText', ''));
}
function picture(b, id) {
  const cx = Math.round(14.6 * 360000 * (b.scale || 1)), cy = Math.round(cx * b.h / b.w), cap = esc(b.cap);
  const jc = b.align && b.align !== 'center' ? `<w:jc w:val="${b.align}"/>` : '';
  return para('Figure', `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="图片 ${id}" descr="${cap}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="fig${id}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, '<w:keepNext/>' + jc) + para('Caption', inline(b.cap), jc);
}
const style = (id, name, o) => `<w:style w:type="paragraph" ${o.def ? 'w:default="1" ' : ''}w:styleId="${id}"><w:name w:val="${name}"/>${o.def ? '' : '<w:basedOn w:val="Normal"/>'}<w:qFormat/><w:pPr>${o.p || ''}</w:pPr><w:rPr>${o.r || ''}</w:rPr></w:style>`;
const hei = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="黑体"/>', sz = n => `<w:sz w:val="${n}"/><w:szCs w:val="${n}"/>`;
const STYLES = `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>${sz(21)}<w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault></w:docDefaults>`
  + style('Normal', 'Normal', { def: 1, p: '<w:spacing w:line="336" w:lineRule="auto"/><w:jc w:val="left"/>' })
  + style('BodyIndent', 'Body Text Indent', { p: '<w:ind w:firstLineChars="200" w:firstLine="420"/>' })
  + style('Title', 'Title', { p: '<w:spacing w:before="120" w:after="240"/><w:jc w:val="center"/>', r: hei + sz(36) })
  + style('Heading1', 'heading 1', { p: '<w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/>', r: hei + sz(28) })
  + style('Heading2', 'heading 2', { p: '<w:keepNext/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="1"/>', r: hei + sz(24) })
  + style('Equation', 'Equation', { p: '<w:spacing w:before="40" w:after="40"/><w:jc w:val="center"/>' })
  + style('Figure', 'Figure', { p: '<w:keepNext/><w:spacing w:before="120" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>' })
  + style('Caption', 'caption', { p: '<w:spacing w:before="60" w:after="100"/><w:jc w:val="center"/>', r: sz(18) })
  + style('TableText', 'Table Text', { p: '<w:spacing w:line="260" w:lineRule="auto"/><w:jc w:val="center"/>', r: sz(18) }) + '</w:styles>';

/** pngs：与 fig 块一一对应的 Uint8Array */
export function toDocx(blocks, pngs) {
  let k = 0; const media = [];
  const body = blocks.map((b, i) => {
    switch (b.t) {
      case 'title': return para('Title', inline(b.text));
      case 'h': return para('Heading' + b.lv, inline(b.text));
      case 'p': return para('BodyIndent', inline(b.text), blocks[i + 1]?.t === 'eq' ? '<w:keepNext/>' : '');
      case 'eq': return para('Equation', `<m:oMathPara><m:oMathParaPr><m:jc m:val="${b.ind ? 'left' : 'center'}"/></m:oMathParaPr>${toOMML(b.tex)}</m:oMathPara>`, `${b.more ? '<w:keepNext/>' : ''}${b.ind ? `<w:ind w:left="${b.ind * 420}"/><w:jc w:val="left"/>` : ''}`);
      case 'fig': k++; media.push([`word/media/fig${k}.png`, pngs[k - 1]]); return picture(b, k);
      case 'table': return table(b);
    }
  }).join('');
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  const doc = `${XML}<w:document ${NS}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1559" w:bottom="1304" w:left="1559" w:header="851" w:footer="794" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${CT}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}styles+xml"/><Override PartName="/word/settings.xml" ContentType="${CT}settings+xml"/><Override PartName="/word/footer1.xml" ContentType="${CT}footer+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', doc], ['word/styles.xml', STYLES],
    ['word/settings.xml', `${XML}<w:settings ${NS}><w:defaultTabStop w:val="420"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><m:mathPr><m:mathFont m:val="Cambria Math"/><m:brkBin m:val="before"/><m:brkBinSub m:val="--"/><m:smallFrac m:val="0"/><m:dispDef/><m:lMargin m:val="0"/><m:rMargin m:val="0"/><m:defJc m:val="centerGroup"/><m:wrapIndent m:val="1440"/><m:intLim m:val="subSup"/><m:naryLim m:val="undOvr"/></m:mathPr></w:settings>`],
    ['word/footer1.xml', `${XML}<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`],
    ['word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="settings" Type="${REL}/settings" Target="settings.xml"/><Relationship Id="footer" Type="${REL}/footer" Target="footer1.xml"/>${media.map((_, i) => `<Relationship Id="img${i + 1}" Type="${REL}/image" Target="media/fig${i + 1}.png"/>`).join('')}</Relationships>`],
    ...media,
  ]);
}
