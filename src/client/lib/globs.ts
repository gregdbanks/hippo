const MAX_EXPANSIONS = 1000;
const NEVER = /(?!)/;

export interface GlobMatch {
  file: string;
  pattern: string;
}

export function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') depth -= 1;
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

function expand(pattern: string): string[] {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (pattern[i] === '}' && depth > 0) {
      depth -= 1;
      const options = depth === 0 ? splitTopLevel(pattern.slice(start + 1, i)) : [];
      if (options.length > 1) return options.flatMap(o => expand(pattern.slice(0, start) + o + pattern.slice(i + 1)));
    }
  }
  return [pattern];
}

export function expandBraces(pattern: string): string[] {
  const all = expand(pattern);
  return all.length > MAX_EXPANSIONS ? [pattern] : all;
}

function toRegExp(glob: string): RegExp {
  const g = glob.startsWith('/') ? glob.slice(1) : glob.includes('/') ? glob : `**/${glob}`;
  let re = '';
  for (let i = 0; i < g.length; i += 1) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      const wholeSegment = i === 0 || g[i - 1] === '/';
      if (wholeSegment && g[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const end = g.indexOf(']', i + 2);
      if (end < 0) return NEVER;
      const body = g.slice(i + 1, end).replace(/\\/g, '\\\\');
      re += body.startsWith('!') ? `[^${body.slice(1)}]` : `[${body}]`;
      i = end;
    } else re += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export function matchesGlob(path: string, pattern: string): boolean {
  const file = path.replace(/^\.\//, '').replace(/^\//, '');
  return expandBraces(pattern).some(g => toRegExp(g).test(file));
}

export function firstMatch(files: string[], patterns: string[]): GlobMatch | null {
  for (const pattern of patterns) {
    const file = files.find(f => matchesGlob(f, pattern));
    if (file) return { file, pattern };
  }
  return null;
}

const unquote = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/, '$2');

function frontmatterLines(text: string): string[] | null {
  const lines = text.trimStart().split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((line, i) => i > 0 && line.startsWith('---'));
  return end < 0 ? null : lines.slice(1, end);
}

export function rulePaths(text: string): string[] | null {
  const fm = frontmatterLines(text);
  const at = fm ? fm.findIndex(line => /^paths\s*:/.test(line)) : -1;
  if (!fm || at < 0) return null;
  const inline = fm[at].replace(/^paths\s*:/, '').trim();
  if (inline) {
    const list = inline.startsWith('[') && inline.endsWith(']') ? inline.slice(1, -1) : unquote(inline);
    return splitTopLevel(list).map(unquote).filter(Boolean);
  }
  const items: string[] = [];
  for (const line of fm.slice(at + 1)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item) items.push(unquote(item[1]));
    else if (line.trim()) break;
  }
  return items;
}
