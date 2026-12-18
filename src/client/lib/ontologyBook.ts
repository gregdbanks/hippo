export interface TermLink {
  verb: string;
  slug: string;
}

export interface TermSection {
  title: string;
  body: string;
}

export interface Term {
  path: string;
  slug: string;
  chapter: string;
  name: string;
  order: number;
  parent: string;
  aka: string[];
  related: TermLink[];
  audience: string;
  checked: string;
  definition: string;
  sections: TermSection[];
}

export interface Chapter {
  slug: string;
  title: string;
  order: number;
  audience: string;
  intro: string;
  terms: Term[];
}

export interface Book {
  chapters: Chapter[];
  terms: Map<string, Term>;
  reading: string[];
}

export interface Neighbor {
  slug: string;
  label: string;
  direction: 'out' | 'in';
}

export interface BookFile {
  path: string;
  text: string;
}

const CHAPTER_FILE = '_chapter.md';

function splitFile(text: string): { meta: Record<string, string>; body: string } {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return { meta: {}, body: text };
  const end = lines.findIndex((line, i) => i > 0 && line === '---');
  if (end < 0) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const m = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (m) meta[m[1]] = m[2].trim();
  }
  return { meta, body: lines.slice(end + 1).join('\n').trim() };
}

const list = (value: string | undefined): string[] => (value ?? '').split(',').map(s => s.trim()).filter(Boolean);

const links = (value: string | undefined): TermLink[] =>
  (value ?? '').split(';').map(pair => pair.split('>').map(s => s.trim())).filter(([verb, slug]) => verb && slug).map(([verb, slug]) => ({ verb, slug }));

const fileSlug = (path: string): string => path.split('/').pop()?.replace(/\.md$/, '') ?? '';

const folder = (path: string): string => path.split('/').slice(-2)[0] ?? '';

function sectionsOf(body: string): { definition: string; sections: TermSection[] } {
  const parts = body.split(/^## /m);
  const definition = parts[0].trim();
  const sections = parts.slice(1).map((part) => {
    const [title, ...rest] = part.split('\n');
    return { title: title.trim(), body: rest.join('\n').trim() };
  });
  return { definition, sections };
}

export function parseTerm(path: string, text: string): Term {
  const { meta, body } = splitFile(text);
  return {
    path,
    slug: fileSlug(path),
    chapter: meta.chapter || folder(path),
    name: meta.name || fileSlug(path),
    order: Number(meta.order) || 0,
    parent: meta.parent ?? '',
    aka: list(meta.aka),
    related: links(meta.related),
    audience: meta.audience ?? '',
    checked: meta.checked ?? '',
    ...sectionsOf(body),
  };
}

function parseChapter(path: string, text: string): Chapter {
  const { meta, body } = splitFile(text);
  return { slug: folder(path), title: meta.title || folder(path), order: Number(meta.order) || 0, audience: meta.audience ?? '', intro: body, terms: [] };
}

export function buildBook(files: BookFile[]): Book {
  const chapters = new Map<string, Chapter>();
  const terms: Term[] = [];
  for (const { path, text } of files) {
    if (path.endsWith(`/${CHAPTER_FILE}`)) chapters.set(folder(path), parseChapter(path, text));
    else terms.push(parseTerm(path, text));
  }
  for (const term of terms) {
    if (!chapters.has(term.chapter)) chapters.set(term.chapter, { slug: term.chapter, title: term.chapter, order: 999, audience: '', intro: '', terms: [] });
    chapters.get(term.chapter)?.terms.push(term);
  }
  const ordered = [...chapters.values()].sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  for (const chapter of ordered) chapter.terms.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const sorted = ordered.flatMap(c => c.terms);
  return { chapters: ordered, terms: new Map(sorted.map(t => [t.slug, t])), reading: sorted.map(t => t.slug) };
}

export function neighbors(book: Book, slug: string): Neighbor[] {
  const term = book.terms.get(slug);
  if (!term) return [];
  const all = [...book.terms.values()];
  const known = (s: string) => book.terms.has(s) && s !== slug;
  return [
    ...(known(term.parent) ? [{ slug: term.parent, label: 'part of', direction: 'out' as const }] : []),
    ...all.filter(t => t.parent === slug).map(t => ({ slug: t.slug, label: 'part of', direction: 'in' as const })),
    ...term.related.filter(l => known(l.slug)).map(l => ({ slug: l.slug, label: l.verb, direction: 'out' as const })),
    ...all.flatMap(t => t.related.filter(l => l.slug === slug && t.slug !== slug).map(l => ({ slug: t.slug, label: l.verb, direction: 'in' as const }))),
  ];
}

export function searchBook(book: Book, query: string): Term[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return book.reading
    .flatMap(slug => book.terms.get(slug) ?? [])
    .filter(t => [t.name, ...t.aka].some(n => n.toLowerCase().includes(q)));
}
