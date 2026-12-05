export const PREVIEW_LINES = 60;

export interface SplitText {
  description: string | null;
  body: string;
}

export interface Preview {
  text: string;
  hidden: number;
}

const unquote = (value: string): string => {
  const m = /^(["'])(.*)\1$/.exec(value);
  return m ? m[2] : value;
};

export function splitFrontmatter(text: string): SplitText {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return { description: null, body: text };
  const end = lines.findIndex((line, i) => i > 0 && line === '---');
  if (end < 0) return { description: null, body: text };
  const desc = lines.slice(1, end).map(line => /^description:\s*(.*)$/.exec(line)).find(m => m !== null);
  const description = desc && desc[1].trim() ? unquote(desc[1].trim()) : null;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const rest = lines.slice(end + 1);
  while (rest[0] === '') rest.shift();
  return { description, body: rest.join(newline) };
}

export function previewLines(text: string, limit = PREVIEW_LINES): Preview {
  const lines = text.split('\n');
  if (lines.length <= limit) return { text, hidden: 0 };
  return { text: lines.slice(0, limit).join('\n'), hidden: lines.length - limit };
}

export const isMarkdownPath = (path: string): boolean => /\.(md|mdc)$/i.test(path);
