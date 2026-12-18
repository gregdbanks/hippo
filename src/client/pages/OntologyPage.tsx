import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { useSkillUsage } from '../hooks/useSkillUsage';
import { skillInfos } from '../lib/configmap';
import { usageByPath, usageLine } from '../lib/usage';
import { connection, ontologyRefs, ontologySkill, ontologyUses, type McpServer } from '../lib/ontology';
import { buildBook, type Book } from '../lib/ontologyBook';
import OntologyBook from '../components/OntologyBook';
import { displayPath } from '../lib/format';
import type { FileData, Inventory } from '../lib/types';

interface Loaded {
  servers: McpServer[];
  contents: Record<string, string>;
}

const mcpFiles = (inv: Inventory): string[] =>
  [...inv.claudeGlobal, ...inv.projects.flatMap(p => p.files)].filter(f => f.kind === 'mcp').map(f => f.path);

async function readAll(paths: string[]): Promise<Record<string, string>> {
  const pairs = await Promise.all(paths.map(path => invoke<FileData>('read_file', { path }).then((f): [string, string] => [path, f.content]).catch(() => null)));
  return Object.fromEntries(pairs.filter((p): p is [string, string] => p !== null));
}

function loadOntology(inv: Inventory | null, set: (loaded: Loaded) => void): () => void {
  let live = true;
  if (inv) {
    const servers = invoke<McpServer[]>('mcp_servers', { profileRoots: inv.profiles.map(p => p.root), mcpFiles: mcpFiles(inv) }).catch(() => []);
    Promise.all([servers, readAll(skillInfos(inv).map(s => s.file.path))])
      .then(([s, contents]) => { if (live) set({ servers: s, contents }); });
  }
  return () => { live = false; };
}

function loadBook(skillPath: string | null, set: (book: Book | null) => void): () => void {
  let live = true;
  if (skillPath) {
    invoke<string[]>('skill_files', { skillPath })
      .then(paths => readAll(paths.filter(p => p.includes('/terms/'))))
      .then(contents => { if (live) set(buildBook(Object.entries(contents).map(([path, text]) => ({ path, text })))); })
      .catch(() => { if (live) set(null); });
  }
  return () => { live = false; };
}

const editLink = (path: string, line?: number): string => `/edit?path=${encodeURIComponent(path)}${line ? `&line=${line}` : ''}`;

const where = (home: string, s: McpServer): string => displayPath(home, s.project ? `${s.project}/${s.source.split('/').pop()}` : s.source);

const withCode = (text: string) => text.replace(/\*\*/g, '').split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

export default function OntologyPage() {
  const { data, loading, error } = useInventory();
  const events = useSkillUsage();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => loadOntology(data, setLoaded), [data]);
  const skills = useMemo(() => (data ? skillInfos(data) : []), [data]);
  const status = useMemo(() => (loaded ? connection(loaded.servers) : null), [loaded]);
  const own = useMemo(() => ontologySkill(skills), [skills]);
  const [book, setBook] = useState<Book | null>(null);
  useEffect(() => loadBook(own?.file.path ?? null, setBook), [own?.file.path]);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'status' || !own ? 'status' : 'book';
  const openTerm = (slug: string) => setParams({ term: slug });
  const uses = useMemo(
    () => (loaded ? ontologyUses(ontologyRefs(skills, loaded.contents), usageByPath(events, skills)) : []),
    [loaded, skills, events],
  );

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!status || !data) return <div className="loading">Checking MCP servers and skills...</div>;

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Ontology</h1>
          <p className="page-subtitle">A data ontology maps business terms to where they live in the data, so a skill can tell what the data can answer before it queries anything. Read it as a book, or check what's connected and which skills use it.</p>
        </div>
      </div>

      {own && (
        <div className="onto-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'book'} className={tab === 'book' ? 'active' : ''} onClick={() => setParams({})}>Book</button>
          <button type="button" role="tab" aria-selected={tab === 'status'} className={tab === 'status' ? 'active' : ''} onClick={() => setParams({ tab: 'status' })}>Status</button>
        </div>
      )}

      {tab === 'book' && (book ? <OntologyBook book={book} slug={params.get('term') ?? ''} onOpen={openTerm} /> : <div className="loading">Opening the {own?.name} skill...</div>)}

      {tab === 'status' && (<>

      <div className="summary-grid">
        <div className="summary-card">
          <div className="label">Connected</div>
          <div className="value">{status.connected ? 'Yes' : 'No'}</div>
          <div className="detail">{status.connected ? status.ontology.map(s => s.name).join(', ') : 'No MCP server name mentions an ontology.'}</div>
        </div>
        <div className="summary-card">
          <div className="label">Terms</div>
          <div className="value">{book?.reading.length ?? 0}</div>
          <div className="detail">{own ? `In the ${own.name} skill.` : 'No skill named for an ontology yet.'}</div>
        </div>
        <div className="summary-card">
          <div className="label">Skills that use it</div>
          <div className="value">{uses.length}</div>
          <div className="detail">Skills whose steps mention the ontology or check_answerable.</div>
        </div>
        <div className="summary-card">
          <div className="label">Other MCP servers</div>
          <div className="value">{status.others.length}</div>
          <div className="detail">Configured servers that aren't an ontology.</div>
        </div>
      </div>

      <h2>Connection</h2>
      {status.connected ? (
        <ul className="ontology-list">
          {status.ontology.map(s => <li key={`${s.source}:${s.project}:${s.name}`}><strong>{s.name}</strong> <span className="muted">from {where(data.home, s)}</span></li>)}
        </ul>
      ) : (
        <p className="muted">
          {own ? `No ontology server is connected, so skills use the ${own.name} skill and read-only API checks instead. ` : 'Nothing is connected, so skills fall back to their other data checks. '}
          Before connecting an ontology server, get sign off from whoever owns the data: those tools read database schemas and query history and send them to a model provider.
        </p>
      )}
      <p className="muted">Matched by server name. Hippo reads server names only, never their settings.</p>

      <h2>Skills that use it</h2>
      {uses.length === 0 ? <p className="muted">No skill mentions an ontology yet.</p> : uses.map(use => (
        <div key={use.skill.file.path} className="ontology-skill">
          <h3><Link className="clickable" to={editLink(use.skill.file.path)}>{use.skill.name}</Link></h3>
          <p><strong>When it runs:</strong> {use.trigger || 'No description, so Claude has nothing to match it on.'}</p>
          <p className="muted">{usageLine(use.usage)}</p>
          <ul className="ontology-list">
            {use.refs.map(ref => (
              <li key={ref.line}>
                <Link className="clickable" to={editLink(ref.skill.file.path, ref.line)}>{ref.section ?? `Line ${ref.line}`}</Link>
                <span className="muted"> {withCode(ref.text)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      </>)}
    </>
  );
}
