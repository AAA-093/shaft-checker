// 把 src 下的模块拼成单个离线 HTML（file:// 下浏览器不允许加载 ES 模块）
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url), read = f => readFileSync(new URL(f, dir), 'utf8');
// 每个模块独立作用域，导出挂到 $m 上，避免重名
const names = ['tables', 'model', 'calc', 'tex', 'figs', 'editor', 'report', 'docx', 'ui'];
const exported = {};
const out = names.map(f => {
  const src = read(`src/${f}.js`);
  const imp = [...src.matchAll(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm)].map(m => `const {${m[1]}} = $m.${m[2]};`).join('\n');
  const exp = [...src.matchAll(/^export (?:const|function|class) (\w+)/gm)].map(m => m[1]);
  exported[f] = exp;
  for (const m of src.matchAll(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm))
    for (const x of m[1].split(',').map(q => q.trim())) if (!exported[m[2]]?.includes(x)) throw new Error(`${f}.js 导入的 ${x} 未由 ${m[2]}.js 单独导出`);
  return `$m.${f} = (() => {\n${imp}\n${src.replace(/^import .*$/gm, '').replace(/^export /gm, '')}\nreturn { ${exp.join(', ')} };\n})();`;
}).join('\n');
const code = `'use strict';\nconst $m = {};\n${out}`.replace(/<\/script/g, '<\\/script');
writeFileSync(new URL('轴校核.html', dir), read('index.html').replace('/*BUNDLE*/', () => code));
console.log('已生成 轴校核.html', (code.length / 1024).toFixed(0) + ' KB');
