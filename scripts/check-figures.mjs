import { readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

const [input, manuscript, ...options] = process.argv.slice(2);
const hasText = value => typeof value === 'string' && value.trim() && !/^(TODO|TBD|待定)$/iu.test(value.trim());
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/u, '');

try {
  if (!input || !manuscript || options.some(option => option !== '--final'))
    throw Error('Usage: node check-figures.mjs figures.json manuscript.md [--final]');
  const final = options.includes('--final');
  const { style, figures } = JSON.parse(read(input));
  if (!Array.isArray(figures)) throw Error('Expected a figures array.');
  const base = dirname(resolve(input));
  const findings = [], ids = new Set(), references = new Map();
  const issue = (id, field, message, severity = 'error') => findings.push({ id, field, message, severity });
  const pending = final ? 'error' : 'review';

  if (figures.length) {
    for (const field of ['fonts', 'palette', 'series', 'colorSemantics', 'lineWidth',
      'markerSize', 'finalSize', 'formats']) {
      const value = style?.[field];
      const valid = hasText(value) || (typeof value === 'number' && value > 0)
        || (value && typeof value === 'object' && Object.keys(value).length > 0);
      if (!valid) issue(null, 'style.' + field, '缺少有效的全文绘图配置', pending);
    }
  }

  for (const [index, line] of read(manuscript).split(/\r?\n/u).entries()) {
    const prose = line.replace(/\x60[^\x60]*\x60/gu, '');
    for (const match of prose.matchAll(/\[@fig:([A-Za-z0-9][\w.-]*)\]|\\(?:ref|autoref|cref|Cref)\{fig:([A-Za-z0-9][\w.-]*)\}/gu)) {
      const id = match[1] ?? match[2];
      if (!references.has(id)) references.set(id, []);
      references.get(id).push(index + 1);
    }
  }

  function checkFile(id, field, value, severity) {
    if (!hasText(value) || isAbsolute(value)) {
      issue(id, field, '填写相对于图位记录文件的文件路径', severity);
      return;
    }
    try {
      if (!statSync(resolve(base, value)).isFile()) issue(id, field, '路径未指向文件', severity);
    } catch {
      issue(id, field, '无法访问文件 ' + value, severity);
    }
  }

  for (const [index, figure] of figures.entries()) {
    if (!figure || typeof figure !== 'object') throw Error('Invalid figure at index ' + index);
    const { id, kind, source, status } = figure;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][\w.-]*$/u.test(id)) {
      issue(index + 1, 'id', '图位需要稳定的 ASCII 标识');
      continue;
    }
    if (ids.has(id)) issue(id, 'id', '重复图位编号');
    ids.add(id);
    if (!['data', 'schematic'].includes(kind)) issue(id, 'kind', '使用 data 或 schematic');
    if (!['planned', 'review', 'complete'].includes(status))
      issue(id, 'status', '使用 planned、review 或 complete');
    else if (final && status !== 'complete') issue(id, 'status', '交付前须完成并核验插图');
    for (const field of ['caption', 'purpose', 'elements', 'layout', 'labels', 'size'])
      if (!hasText(figure[field])) issue(id, field, '缺少图位内容');
    const fileSeverity = final || status === 'complete' ? 'error' : 'review';
    if (kind === 'data') {
      checkFile(id, 'source.data', source?.data, fileSeverity);
      checkFile(id, 'source.script', source?.script, fileSeverity);
    }
    if (kind === 'schematic' && !hasText(source?.basis))
      issue(id, 'source.basis', '缺少示意图的来源或绘制依据');
    checkFile(id, 'output', figure.output, fileSeverity);
    if (!references.has(id)) issue(id, 'reference', '未找到支持格式的正文引用', pending);
  }
  for (const [id, lines] of references)
    if (!ids.has(id)) findings.push({ id, field: 'reference', lines, severity: 'error', message: '引用没有对应图位' });
  console.log(JSON.stringify({ mode: final ? 'final' : 'draft', figures: figures.length, findings,
    manualReview: ['图注自足', '科学准确性', '实际字体嵌入', '最终尺寸与辨识度', '复现输出'] }, null, 2));
  process.exitCode = findings.some(item => item.severity === 'error') ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
