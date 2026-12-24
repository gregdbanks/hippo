import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { renderMarkdown } from '../lib/markdown';
import { ListenButton } from './ListenButton';
import { neighbors, searchBook, type Book, type Neighbor, type Term } from '../lib/ontologyBook';

const MAP_NODES = 10;
const MAP_W = 640;
const MAP_H = 300;

interface Props {
  book: Book;
  slug: string;
  onOpen: (slug: string) => void;
}

const editLink = (path: string): string => `/edit?path=${encodeURIComponent(path)}`;

function mergeNeighbors(list: Neighbor[]): { slug: string; labels: string[]; direction: Neighbor['direction'] }[] {
  const merged = new Map<string, { slug: string; labels: string[]; direction: Neighbor['direction'] }>();
  for (const n of list) {
    const entry = merged.get(n.slug) ?? { slug: n.slug, labels: [], direction: n.direction };
    if (!entry.labels.includes(n.label)) entry.labels.push(n.label);
    merged.set(n.slug, entry);
  }
  return [...merged.values()];
}

function chapterIndex(book: Book, chapter: string): number {
  return Math.max(0, book.chapters.findIndex(c => c.slug === chapter));
}

function MiniMap({ book, term, onOpen }: { book: Book; term: Term; onOpen: (slug: string) => void }) {
  const all = useMemo(() => mergeNeighbors(neighbors(book, term.slug)), [book, term.slug]);
  const shown = all.slice(0, MAP_NODES);
  const rest = all.slice(MAP_NODES);
  const cx = MAP_W / 2;
  const cy = MAP_H / 2;
  const place = (i: number) => {
    const angle = (2 * Math.PI * i) / Math.max(shown.length, 1) - Math.PI / 2;
    return { x: cx + Math.cos(angle) * (MAP_W / 2 - 90), y: cy + Math.sin(angle) * (MAP_H / 2 - 34) };
  };
  if (all.length === 0) return <p className="muted">No links to other terms yet.</p>;
  return (
    <div className="onto-map">
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label={`How ${term.name} connects to other terms`}>
        {shown.map((n, i) => {
          const p = place(i);
          return (
            <g key={`e-${n.slug}`}>
              <line x1={cx} y1={cy} x2={p.x} y2={p.y} className="onto-edge" />
              <text x={(cx + p.x) / 2} y={(cy + p.y) / 2 - 4} className="onto-edge-label" textAnchor="middle">
                {n.direction === 'in' ? `← ${n.labels[0]}` : `${n.labels[0]} →`}
              </text>
            </g>
          );
        })}
        <g className="onto-node onto-node-center">
          <rect x={cx - 80} y={cy - 18} width={160} height={36} rx={18} className={`onto-ch-${chapterIndex(book, term.chapter) % 9}`} />
          <text x={cx} y={cy + 5} textAnchor="middle">{term.name.length > 22 ? `${term.name.slice(0, 21)}…` : term.name}</text>
        </g>
        {shown.map((n, i) => {
          const p = place(i);
          const other = book.terms.get(n.slug);
          const label = other?.name ?? n.slug;
          return (
            <g
              key={`n-${n.slug}`}
              className="onto-node"
              role="button"
              tabIndex={0}
              onClick={() => onOpen(n.slug)}
              onKeyDown={(e) => { if (e.key === 'Enter') onOpen(n.slug); }}
            >
              <title>{`${label}: ${n.labels.join(', ')}`}</title>
              <rect x={p.x - 70} y={p.y - 15} width={140} height={30} rx={15} className={`onto-ch-${chapterIndex(book, other?.chapter ?? '') % 9}`} />
              <text x={p.x} y={p.y + 4} textAnchor="middle">{label.length > 20 ? `${label.slice(0, 19)}…` : label}</text>
            </g>
          );
        })}
      </svg>
      {rest.length > 0 && (
        <div className="onto-more">
          <span className="muted">Also linked:</span>
          {rest.map(n => (
            <button key={n.slug} type="button" className="onto-chip" onClick={() => onOpen(n.slug)}>{book.terms.get(n.slug)?.name ?? n.slug}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function Contents({ book, slug, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const hits = useMemo(() => searchBook(book, query), [book, query]);
  const current = book.terms.get(slug);
  const [open, setOpen] = useState<string | null>(null);
  const openChapter = open ?? current?.chapter ?? book.chapters[0]?.slug ?? null;
  let lastAudience = '';
  return (
    <div className="onto-toc" role="navigation" aria-label="Ontology contents">
      <input type="search" placeholder="Find a term" value={query} onChange={e => setQuery(e.target.value)} aria-label="Find a term" />
      {query.trim() ? (
        <ul className="onto-hits">
          {hits.length === 0 && <li className="muted">No matching term.</li>}
          {hits.map(t => (
            <li key={t.slug}><button type="button" onClick={() => { onOpen(t.slug); setQuery(''); }}>{t.name}</button></li>
          ))}
        </ul>
      ) : book.chapters.map((c, i) => {
        const divider = c.audience && c.audience !== lastAudience;
        lastAudience = c.audience || lastAudience;
        return (
          <div key={c.slug} className="onto-toc-chapter">
            {divider && <div className="onto-toc-audience">{c.audience === 'technical' ? 'Technical' : 'Business'}</div>}
            <button type="button" className="onto-toc-title" aria-expanded={openChapter === c.slug} onClick={() => setOpen(openChapter === c.slug ? '' : c.slug)}>
              <span className={`onto-dot onto-ch-${i % 9}`} />{c.title}<span className="muted"> {c.terms.length}</span>
            </button>
            {openChapter === c.slug && (
              <ul>
                {c.terms.map(t => (
                  <li key={t.slug}>
                    <button type="button" className={t.slug === slug ? 'active' : ''} aria-current={t.slug === slug ? 'page' : undefined} onClick={() => onOpen(t.slug)}>{t.name}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function OntologyBook({ book, slug, onOpen }: Props) {
  const term = book.terms.get(slug) ?? book.terms.get(book.reading[0] ?? '');
  if (!term) return <p className="muted">This ontology has no terms yet.</p>;
  const at = book.reading.indexOf(term.slug);
  const prev = book.terms.get(book.reading[at - 1] ?? '');
  const next = book.terms.get(book.reading[at + 1] ?? '');
  const chapter = book.chapters.find(c => c.slug === term.chapter);
  return (
    <div className="onto-book">
      <Contents book={book} slug={term.slug} onOpen={onOpen} />
      <article className="onto-page">
        <div className="onto-kicker">
          <span className={`onto-dot onto-ch-${chapterIndex(book, term.chapter) % 9}`} />
          Chapter {chapterIndex(book, term.chapter) + 1} · {chapter?.title}
        </div>
        <h2>{term.name}</h2>
        {term.aka.length > 0 && <p className="muted">Also called {term.aka.join(', ')}</p>}
        <ListenButton key={term.slug} term={term} />
        <div className="guide onto-definition" dangerouslySetInnerHTML={{ __html: renderMarkdown(term.definition) }} />
        <MiniMap book={book} term={term} onOpen={onOpen} />
        {term.sections.map(s => (
          <section key={s.title} className="onto-section">
            <h3>{s.title}</h3>
            <div className="guide" dangerouslySetInnerHTML={{ __html: renderMarkdown(s.body) }} />
          </section>
        ))}
        <div className="onto-foot">
          <span className="muted">{term.checked ? `Last checked ${term.checked}` : 'Not dated'} · <Link className="clickable" to={editLink(term.path)}>Edit this term</Link></span>
        </div>
        <div className="onto-pager">
          {prev ? <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpen(prev.slug)}>{`← ${prev.name}`}</button> : <span />}
          {next ? <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpen(next.slug)}>{`${next.name} →`}</button> : <span />}
        </div>
      </article>
    </div>
  );
}
