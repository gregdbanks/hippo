import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { useSkillUsage } from '../hooks/useSkillUsage';
import { skillInfos } from '../lib/configmap';
import { usageByPath, usageLine } from '../lib/usage';
import { connection, ontologyRefs, ontologySkill, ontologyTerms, ontologyUses, type McpServer } from '../lib/ontology';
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
  const terms = useMemo(() => (own && loaded?.contents[own.file.path] ? ontologyTerms(loaded.contents[own.file.path]) : []), [own, loaded]);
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
          <p className="page-subtitle">A data ontology maps business terms to tables, so a skill can ask what the data can answer before it queries anything. This page shows whether one is connected, which skills use it and when they run.</p>
        </div>
      </div>

      <div className="summary-grid">
        <div className="summary-card">
          <div className="label">Connected</div>
          <div className="value">{status.connected ? 'Yes' : 'No'}</div>
          <div className="detail">{status.connected ? status.ontology.map(s => s.name).join(', ') : 'No MCP server name mentions an ontology.'}</div>
        </div>
        <div className="summary-card">
          <div className="label">Terms</div>
          <div className="value">{terms.length}</div>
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

      <h2>Terms</h2>
      {own ? (
        <>
          <p className="muted">From <Link className="clickable" to={editLink(own.file.path)}>{own.name}</Link>. Each term is a heading in that skill; edit it there.</p>
          <table className="data-table ontology-terms">
            <thead><tr><th>Term</th><th>Facts</th><th>Last checked</th></tr></thead>
            <tbody>
              {terms.map(t => (
                <tr key={t.line}>
                  <td><Link className="clickable" to={editLink(own.file.path, t.line)}>{t.term}</Link></td>
                  <td>{t.facts}</td>
                  <td className="muted">{t.checked ?? 'Not dated'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : <p className="muted">No skill named for an ontology yet. A skill named like data-ontology, with one heading per term, shows up here.</p>}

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
    </>
  );
}
