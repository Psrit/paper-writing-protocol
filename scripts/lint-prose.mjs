import { readFileSync } from 'node:fs';

const [input, configPath, ...extra] = process.argv.slice(2);
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/u, '');
const word = '[\\p{L}\\p{N}_]';
const han = /\p{Script=Han}/u;
function expression(term) {
  const safe = term.replace(/[.*+?^(){}$|[\]\\]/gu, '\\$&');
  return new RegExp(han.test(term) ? safe : '(?<!' + word + ')' + safe + '(?!' + word + ')', 'giu');
}

try {
  if (!input || extra.length) throw Error('Usage: node lint-prose.mjs manuscript.md [terms.json]');
  const config = configPath ? JSON.parse(read(configPath)) : {};
  const prohibited = config.prohibited ?? [];
  const terms = config.terms ?? [];
  const isText = value => typeof value === 'string' && value.trim().length > 0;
  if (!Array.isArray(prohibited) || !prohibited.every(isText) || !Array.isArray(terms))
    throw Error('Invalid terminology configuration.');
  const patterns = prohibited.map(term => ({
    pattern: expression(term), code: 'prohibited-expression', message: '项目禁用表达'
  }));
  for (const term of terms) {
    if (!isText(term.preferred) || !Array.isArray(term.aliases) || !term.aliases.every(isText))
      throw Error('Terms require preferred and an aliases array.');
    for (const alias of term.aliases) {
      if (alias.toLowerCase() === term.preferred.toLowerCase()) continue;
      patterns.push({ pattern: expression(alias), code: 'terminology-alias',
        message: '统一为 ' + term.preferred });
    }
  }

  const findings = [];
  const lines = read(input).split(/\r?\n/u);
  let fence = null, frontMatter = lines[0]?.trim() === '---', references = 0, math = false;
  let processed = 0;
  for (const [index, line] of lines.entries()) {
    if (frontMatter) {
      if (index && /^(---|\.\.\.)\s*$/u.test(line)) frontMatter = false;
      continue;
    }
    const marker = line.match(/^\s*(\x60{3,}|~{3,})/u)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    if (line.trim() === '$$') { math = !math; continue; }
    if (math) continue;
    const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/u);
    if (heading) {
      if (references && heading[1].length <= references) references = 0;
      if (/^(参考文献|references|bibliography)$/iu.test(heading[2])) references = heading[1].length;
      continue;
    }
    if (references || !line.trim() || /^\s*(?:[>|]|[-*+]\s|\d+[.)]\s|!\[|<!--)/u.test(line)
        || /^\s*(?:图\s*\d+|表\s*\d+|(?:Figure|Table)\s+\d+)\s*[：:.]/iu.test(line)
        || /^\s*(?:=+|-{2,})\s*$/u.test(lines[index + 1] ?? '')) continue;
    const prose = line.replace(
      /\x60+[^ \x60]*?(?:[^\x60]*?)\x60+|\${1,2}[^$\n]+\${1,2}|https?:\/\/[^\s<>）)]+|\]\([^)]+\)|“[^”]*”|「[^」]*」|(?<!\w)"[^"]*"|\b(?:doi|arxiv):\s*[\w./()-]+|\b\d{1,2}:\d{2}\b|\b\d+\s*:\s*\d+\b/giu,
      match => ' '.repeat(match.length));
    if (!prose.trim()) continue;
    processed++;
    const report = (match, code, severity, message) => findings.push({
      line: index + 1, column: match.index + 1, text: match[0], code, severity, message
    });
    for (const match of prose.matchAll(/—+|(?<=\s)--(?=\s)/gu))
      report(match, 'prose-dash', 'error', '检查破折号是否引出解释或插入分句');
    for (const match of prose.matchAll(/[：:](?=\s*\S)/gu))
      report(match, 'possible-explanatory-colon', 'review', '检查此处是否以冒号代替正文的句法衔接');
    for (const match of prose.matchAll(/(?:^|(?<=[。！？!?]))\s*(?:尤其在|特别是|例如|包括|主要包括|with|especially|such as|including)\s*[^。！？!?]{1,28}[。！？!?]|(?:^|(?<=[.!?])\s+)(?:with|especially|including|such as)\b[^.!?]{1,50}\./giu))
      report(match, 'possible-fragment', 'review', '检查是否为缺少必要成分的独立句');
    for (const rule of patterns)
      for (const match of prose.matchAll(rule.pattern)) report(match, rule.code, 'error', rule.message);
  }
  console.log(JSON.stringify({ file: input, processedLines: processed, findings }, null, 2));
  process.exitCode = findings.some(item => item.severity === 'error') ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
