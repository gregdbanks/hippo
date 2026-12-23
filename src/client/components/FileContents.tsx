import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { SkillRefMarkdown } from './SkillHoverCard';
import { isMarkdownPath, previewLines, splitFrontmatter } from '../lib/contents';
import { editorLink } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';
import { skillRefsOf } from '../lib/skillrefs';
import type { ConfigFile, FileData } from '../lib/types';

type ContentsState = { status: 'loading' } | { status: 'ok'; text: string } | { status: 'error'; message: string };

function loadContents(path: string, set: (s: ContentsState) => void): () => void {
  let live = true;
  invoke<FileData>('read_file', { path })
    .then(f => { if (live) set({ status: 'ok', text: f.content }); })
    .catch((err: unknown) => { if (live) set({ status: 'error', message: err instanceof Error ? err.message : String(err) }); });
  return () => { live = false; };
}

const DETAIL_LINES = 12;

function ContentsBody({ f, text, showAll }: { f: ConfigFile; text: string; showAll: boolean }) {
  const preview = showAll ? { text, hidden: 0 } : previewLines(text, DETAIL_LINES);
  const refs = useMemo(() => skillRefsOf(f), [f]);
  if (!isMarkdownPath(f.path)) return <pre className="file-contents-pre">{preview.text}</pre>;
  if (refs.size === 0) return <div className="guide file-contents-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(preview.text) }} />;
  return <SkillRefMarkdown className="guide file-contents-md" text={preview.text} refs={refs} />;
}

export function FileContents({ f, full = false }: { f: ConfigFile; full?: boolean }) {
  const [state, setState] = useState<ContentsState>({ status: 'loading' });
  const [showAll, setShowAll] = useState(full);
  useEffect(() => loadContents(f.path, setState), [f.path]);
  const split = state.status === 'ok' ? splitFrontmatter(state.text) : null;
  const hidden = split ? previewLines(split.body, DETAIL_LINES).hidden : 0;
  return (
    <div className="detail-section file-contents">
      <div className="contents-head">
        <h3>Contents</h3>
        <Link className="btn btn-ghost btn-small" to={editorLink(f.path)}>Open in editor</Link>
      </div>
      {state.status === 'loading' && <p className="muted small">Loading...</p>}
      {state.status === 'error' && <p className="small text-warn">Couldn't read this file: {state.message}</p>}
      {split && split.description && split.description !== f.description && <p className="muted small">{split.description}</p>}
      {split && (split.body.trim() ? <ContentsBody f={f} text={split.body} showAll={showAll} /> : <p className="muted small">Empty file.</p>)}
      {hidden > 0 && (
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowAll(v => !v)}>
          {showAll ? 'Show less' : `Show all (${hidden} more lines)`}
        </button>
      )}
    </div>
  );
}
