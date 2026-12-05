import { describe, expect, it } from 'vitest';
import { PREVIEW_LINES, isMarkdownPath, previewLines, splitFrontmatter } from '../contents';

describe('splitFrontmatter', () => {
  it('returns the text untouched when there is no frontmatter', () => {
    expect(splitFrontmatter('# Title\n\nbody\n')).toEqual({ description: null, body: '# Title\n\nbody\n' });
  });

  it('strips the frontmatter block and keeps the description', () => {
    const text = '---\nname: thing\ndescription: Use when doing the thing\nmetadata:\n  type: project\n---\n\n# Thing\n\nbody\n';
    expect(splitFrontmatter(text)).toEqual({ description: 'Use when doing the thing', body: '# Thing\n\nbody\n' });
  });

  it('unquotes a quoted description', () => {
    expect(splitFrontmatter('---\ndescription: "Quoted: yes"\n---\nbody').description).toBe('Quoted: yes');
    expect(splitFrontmatter("---\ndescription: 'Single'\n---\nbody").description).toBe('Single');
  });

  it('returns null description when the block has none', () => {
    expect(splitFrontmatter('---\nname: x\n---\nbody')).toEqual({ description: null, body: 'body' });
  });

  it('handles CRLF line endings and an unterminated block', () => {
    expect(splitFrontmatter('---\r\ndescription: d\r\n---\r\nbody\r\n')).toEqual({ description: 'd', body: 'body\r\n' });
    expect(splitFrontmatter('---\nname: x\nbody')).toEqual({ description: null, body: '---\nname: x\nbody' });
  });

  it('ignores a --- that is not on the first line', () => {
    expect(splitFrontmatter('intro\n---\ndescription: d\n---\n')).toEqual({ description: null, body: 'intro\n---\ndescription: d\n---\n' });
  });
});

describe('previewLines', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');

  it('keeps short text whole', () => {
    expect(previewLines('a\nb\nc')).toEqual({ text: 'a\nb\nc', hidden: 0 });
  });

  it('keeps exactly the limit without hiding anything', () => {
    expect(previewLines(lines(PREVIEW_LINES))).toEqual({ text: lines(PREVIEW_LINES), hidden: 0 });
  });

  it('cuts to the limit and counts hidden lines', () => {
    const out = previewLines(lines(PREVIEW_LINES + 15));
    expect(out.text).toBe(lines(PREVIEW_LINES));
    expect(out.hidden).toBe(15);
  });

  it('takes a custom limit', () => {
    expect(previewLines('a\nb\nc\nd', 2)).toEqual({ text: 'a\nb', hidden: 2 });
  });
});

describe('isMarkdownPath', () => {
  it.each([
    ['/h/.claude/CLAUDE.md', true],
    ['/h/.cursor/rules/style.mdc', true],
    ['/h/notes/README.MD', true],
    ['/h/.claude/settings.json', false],
    ['/h/.claude/skills/x/scripts/run.sh', false],
  ])('%s -> %s', (path, expected) => {
    expect(isMarkdownPath(path)).toBe(expected);
  });
});
