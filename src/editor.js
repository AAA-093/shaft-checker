// 报告图编辑。控点、选框和加宽的命中区只在预览 DOM 中添加，不写进导出 SVG。
import { atHeight, markSvg } from './figs.js';

const tools = [
  ['', '选择', 'M3 2L16 10L10 11L7 17Z'],
  ['text', '文字', 'M3 6V3H15V6M9 3V15M6 15H12'],
  ['arrow', '箭头', 'M3 15L15 3M6 3H15V12'],
  ['line', '直线', 'M3 15L15 3'],
  ['rect', '矩形', 'M2 4H16V14H2Z'],
  ['ellipse', '椭圆', 'M2 9a7 5.5 0 1 0 14 0a7 5.5 0 1 0 -14 0'],
];
const target = '[data-l],[data-mark]';
const clamp = (v, lo, hi) => +Math.max(lo, Math.min(hi, v)).toFixed(1);
const boxShape = a => a.kind === 'ellipse' || a.kind === 'rect';
const largeEnough = a => boxShape(a) ? Math.min(Math.abs(a.x2 - a.x), Math.abs(a.y2 - a.y)) >= 5
  : Math.hypot(a.x2 - a.x, a.y2 - a.y) >= 8;
const point = (svg, event) => {
  const { width, height } = svg.viewBox.baseVal;
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: clamp(p.x, 3, width - 3), y: clamp(p.y, 3, height - 3) };
};

// 在 svg 上捕获，拖出原图或拖过其他对象时也能完成同一笔。
function drag(svg, event, update, end) {
  const move = e => update(point(svg, e));
  const escape = e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    stop(e);
  };
  const stop = e => {
    window.removeEventListener('keydown', escape, true);
    svg.removeEventListener('pointermove', move);
    svg.removeEventListener('pointerup', stop);
    svg.removeEventListener('pointercancel', stop);
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    end(e.type === 'pointerup');
  };
  svg.setPointerCapture(event.pointerId);
  window.addEventListener('keydown', escape, true);
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
}

export function figureEditor(root, getModel, figSet, save) {
  const $ = s => document.querySelector(s), input = $('#markText');
  const hint = $('#figHint').textContent;
  const fs = () => getModel().figFs || 1;
  let tool = '', pick = null, node = null, typing = false;
  const settings = () => getModel().figs[pick.id];
  const mark = () => settings()?.marks?.[pick.index];
  const text = () => mark()?.text ?? settings()?.edits?.[pick.key]?.text ?? pick.key.replace(/#\d+$/, '');
  const prop = name => $(`[data-prop="${name}"]`);

  $('#pens').innerHTML = tools.map(([type, label, path]) =>
    `<button data-tool="${type}"><svg viewBox="0 0 18 18" aria-hidden="true"><path d="${path}"/></svg>${label}</button>`).join('');
  function controls() {
    root.classList.toggle('drawing', !!tool);
    for (const b of $('#pens').children) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    $('#properties').hidden = !pick;
    $('#markHint').hidden = !!pick;
    $('#figHint').textContent = !pick ? hint : node.matches('text')
      ? '用 *斜体*、_下标_ 排版，回车完成。改字不影响计算。'
      : '拖动线条移位，拖动圆点调整形状。';
    if (!pick) {
      $('#markHint').textContent = !tool ? '点选图中文字可改写，拖动可移位，方向键微调。'
        : tool === 'text' ? '在图上点击放置文字，按 Esc 取消。' : '在图上拖动绘制，选中后可拖动两端的圆点。';
      return;
    }
    const a = mark(), isText = !a || a.kind === 'text';
    input.hidden = $('#sizeField').hidden = !isText;
    $('#widthField').hidden = $('#dashField').hidden = isText;
    $('#reverse').hidden = a?.kind !== 'arrow';
    $('#resetLabel').hidden = !!a;
    $('#deleteMark').hidden = !a;
    prop('color').value = a?.color || settings()?.edits?.[pick.key]?.color || '#000000';
    if (isText) {
      if (document.activeElement !== input) input.value = text();
      prop('size').value = Math.round(+node.getAttribute('font-size') / fs());
    } else {
      prop('width').value = a.width;
      prop('dash').checked = !!a.dash;
    }
  }
  function handles(a) {
    root.querySelectorAll('[data-end]').forEach(t => t.remove());
    if (!a || a.kind === 'text') return;
    const svg = node.ownerSVGElement, m = atHeight(a, svg.viewBox.baseVal.height);
    for (const i of ['', '2']) svg.insertAdjacentHTML('beforeend',
      `<circle data-end="${i}" cx="${m['x' + i]}" cy="${m['y' + i]}" r="4.5"/>`);
  }
  function select(t, nextTool = '') {
    node?.classList.remove('on');
    node = t;
    tool = nextTool;
    pick = null;
    if (node) {
      const { l, mark } = node.dataset;
      pick = { id: node.closest('figure').dataset.fig, key: l, index: mark === undefined ? null : +mark };
      node.classList.add('on');
    }
    handles(pick && mark());
    controls();
  }
  const clear = () => select(null);
  function refresh(focus, container = root) {
    let next = null;
    for (const t of container.querySelectorAll(target)) {
      t.setAttribute('tabindex', '0');
      if (t.matches('g[data-mark]')) {
        const hit = t.firstElementChild.cloneNode();
        hit.setAttribute('stroke', 'transparent');
        hit.setAttribute('stroke-width', '10');
        hit.removeAttribute('stroke-dasharray');
        t.prepend(hit);
      }
      if (pick && t.closest('figure').dataset.fig === pick.id &&
          (pick.key ? t.dataset.l === pick.key : +t.dataset.mark === pick.index)) next = t;
    }
    select(next, tool);
    if (focus) node?.focus({ preventScroll: true });
  }
  function edit(patch, merge = false) {
    if (mark()) Object.assign(mark(), patch);
    else {
      const edits = figSet(pick.id).edits ??= {};
      Object.assign(edits[pick.key] ??= {}, patch);
    }
    save(pick.id, merge);
  }
  function remove() {
    if (!pick || !mark()) return;
    const { id, index } = pick;
    settings().marks.splice(index, 1);
    clear();
    save(id);
  }
  $('#pens').onclick = e => {
    const b = e.target.closest('button');
    if (b) select(null, b.dataset.tool === tool ? '' : b.dataset.tool);
  };
  $('#properties').onchange = e => {
    const t = e.target, key = t.dataset.prop;
    if (key) edit({ [key]: key === 'dash' ? t.checked : key === 'color' ? t.value : +t.value });
  };
  input.oninput = () => {
    if (!input.value.trim()) return;
    edit({ text: input.value }, typing);
    typing = true;
  };
  input.onblur = () => {
    typing = false;
    if (pick && !input.value.trim() && node.matches('text')) input.value = text();
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); node.focus({ preventScroll: true }); }
  };
  $('#reverse').onclick = () => {
    const { x, y, x2, y2 } = mark();
    edit({ x: x2, y: y2, x2: x, y2: y });
  };
  $('#deleteMark').onclick = remove;
  $('#resetLabel').onclick = () => {
    const o = settings(), { id } = pick;
    delete o?.edits?.[pick.key];
    delete o?.labels?.[pick.key];
    clear();
    save(id);
  };
  $('#finishMark').onclick = clear;

  function insert(id, a) {
    const marks = figSet(id).marks ??= [];
    pick = { id, index: marks.push(a) - 1 };
    tool = '';
    save(id);
    if (a.kind === 'text') { input.focus(); input.select(); }
    else node.focus({ preventScroll: true });
  }
  function draw(svg, e) {
    const id = svg.closest('figure').dataset.fig;
    const a = { kind: tool, ...point(svg, e), height: svg.viewBox.baseVal.height, color: '#1457a8' };
    if (a.kind === 'text') return insert(id, { ...a, text: '文字标注', size: 14 });
    const draft = document.createElementNS(svg.namespaceURI, 'g');
    svg.append(draft);
    a.width = 1.5;
    drag(svg, e, p => {
      a.x2 = p.x; a.y2 = p.y;
      draft.innerHTML = markSvg(a, 'draft');
    }, ok => {
      draft.remove();
      if (!ok) clear();
      else if (largeEnough(a)) insert(id, a);
    });
  }
  function resize(svg, e, end) {
    const a = atHeight(mark(), svg.viewBox.baseVal.height);
    drag(svg, e, p => {
      const next = { ...a, ['x' + end]: p.x, ['y' + end]: p.y };
      if (!largeEnough(next)) return;
      Object.assign(a, next);
      node.outerHTML = markSvg(a, pick.index);
      node = svg.querySelector(`[data-mark="${pick.index}"]`);
      handles(a);
    }, ok => {
      if (ok) edit(a); else save(pick.id);
      node.focus({ preventScroll: true });
    });
  }
  function offset(dx, dy) {
    const b = node.getBBox(), { width, height } = node.ownerSVGElement.viewBox.baseVal;
    return [clamp(dx, 2 - b.x, width - b.x - b.width - 2), clamp(dy, 2 - b.y, height - b.y - b.height - 2)];
  }
  function move(dx, dy) {
    if (!dx && !dy) return;
    if (mark()) {
      const a = atHeight(mark(), node.ownerSVGElement.viewBox.baseVal.height);
      // 文字在边缘可能已被排版器移入图内，从实际显示位置开始拖动。
      if (a.kind === 'text') {
        a.x = +node.getAttribute('x'); a.y = +node.getAttribute('y');
      } else {
        a.x2 += dx; a.y2 += dy;
      }
      a.x += dx; a.y += dy;
      edit(a);
    } else {
      const labels = figSet(pick.id).labels ??= {}, [x, y] = labels[pick.key] || [0, 0];
      labels[pick.key] = [+(x + dx).toFixed(1), +(y + dy).toFixed(1)];
      save(pick.id);
    }
  }
  root.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary) return;
    const svg = e.target.closest('.fs svg'), t = e.target.closest(target);
    if (!svg) { if (pick) clear(); return; }
    e.preventDefault();
    if (tool) return draw(svg, e);
    if (e.target.hasAttribute('data-end')) return resize(svg, e, e.target.dataset.end);
    if (!t) return clear();
    t.focus({ preventScroll: true });
    select(t);
    const start = point(svg, e);
    let dx = 0, dy = 0;
    drag(svg, e, p => {
      [dx, dy] = offset(p.x - start.x, p.y - start.y);
      t.setAttribute('transform', `translate(${dx} ${dy})`);
      svg.querySelectorAll('[data-end]').forEach(h => h.setAttribute('transform', t.getAttribute('transform')));
    }, ok => {
      t.removeAttribute('transform');
      handles(mark());
      if (ok && Math.hypot(dx, dy) > 0.5) move(dx, dy);
    });
  });
  root.addEventListener('focusin', e => {
    const t = e.target.closest(target);
    if (t && t !== node) select(t);
  });
  root.addEventListener('dblclick', e => {
    if (node?.matches('text') && e.target.closest('.fs svg') === node.ownerSVGElement) { input.focus(); input.select(); }
  });
  window.addEventListener('keydown', e => {
    if (!$('#dlg').open || e.isComposing) return;
    if (e.key === 'Escape' && (tool || pick)) { e.preventDefault(); clear(); return; }
    if (!pick || /INPUT|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return; }
    if (!e.target.closest(target)) return;
    if (e.key === 'Enter' && node.matches('text')) { e.preventDefault(); input.focus(); input.select(); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    move(...offset(...d.map(v => v * (e.shiftKey ? 5 : 1))));
  });
  return { refresh, clear };
}
