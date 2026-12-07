import { Link } from 'react-router-dom';
import { allFiles, useInventory } from '../hooks/useInventory';
import { Gauge } from '../components/Gauge';
import { AlertSettings } from '../components/AlertSettings';
import { MessageWriterCard } from '../components/MessageWriterCard';
import type { ConfigFile, Inventory } from '../lib/types';
import { displayPath, editorLink, formatTokens, percentOf, worstLevel } from '../lib/format';
import { globalBreakdown, globalDetail, memoryFolders } from '../lib/overview';
import { PORTABLE_ROWS, portableCounts } from '../lib/portable';

function attentionList(inv: Inventory): ConfigFile[] {
  const rank = { over: 0, warn: 1, ok: 2 };
  return allFiles(inv)
    .filter(f => !f.linkTarget && worstLevel(f) !== 'ok')
    .sort((a, b) => rank[worstLevel(a)] - rank[worstLevel(b)] || b.lines - a.lines);
}

export default function Overview() {
  const { data, loading, error, refresh } = useInventory();

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data) return null;

  const files = allFiles(data);
  const attention = attentionList(data);
  const over = attention.filter(f => worstLevel(f) === 'over').length;
  const portable = portableCounts(data, []);
  const portableFiles = PORTABLE_ROWS.filter(r => r.status === 'portable').reduce((sum, r) => sum + portable[r.id].count, 0);
  const memory = memoryFolders(data);
  const busiest = [...data.projects].filter(p => p.exists).sort((a, b) => b.claudeSession.tokens - a.claudeSession.tokens);

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Overview</h1>
          <p className="page-subtitle">Every Claude Code config file on this Mac, checked against the documented size limits.</p>
        </div>
        <button className="btn btn-ghost" onClick={refresh} disabled={loading}>{loading ? 'Scanning...' : 'Rescan'}</button>
      </div>

      <div className="summary-grid">
        <div className="summary-card"><div className="label">Config files</div><div className="value">{files.length}</div><div className="detail">{data.projects.length} projects</div></div>
        <div className="summary-card"><div className="label">Over a limit</div><div className={`value ${over ? 'text-over' : ''}`}>{over}</div><div className="detail">{attention.length - over} close to a limit or with a problem</div></div>
        <div className="summary-card"><div className="label">Global</div><div className="value">{data.claudeGlobal.length}</div><div className="detail">{globalDetail(globalBreakdown(data.claudeGlobal))}. <Link to="/claude">View</Link></div></div>
        <div className="summary-card"><div className="label">Portable</div><div className="value">{portableFiles}</div><div className="detail">AGENTS.md files and skills that work in other agents. <Link to="/portable">Take it elsewhere</Link></div></div>
      </div>

      <h2>Needs attention</h2>
      {attention.length === 0 && <p className="empty-note">Everything is within its limits.</p>}
      <div className="attention-list">
        {attention.map(f => (
          <Link key={f.path} to={editorLink(f.path)} className="attention-item">
            <div className="attention-head">
              <span className={`dot dot-${worstLevel(f)}`} />
              <strong>{f.name}</strong>
              <span className="muted small">{displayPath(data.home, f.path)}</span>
            </div>
            {f.budgets.filter(b => b.level !== 'ok').map(b => <Gauge key={b.label} budget={b} />)}
            {f.issues.map(i => <p key={i} className="issue">{i}</p>)}
          </Link>
        ))}
      </div>

      <h2>Memory</h2>
      <p className="muted small">Notes Claude saves for itself, per folder. Open one to read, edit or delete them.</p>
      {memory.length === 0 && <p className="empty-note">No memory files.</p>}
      <div className="memory-folders">
        {memory.map(m => (
          <Link key={m.slug} to={`/memories/${encodeURIComponent(m.slug)}`} className="memory-folder">
            <strong>{m.name}</strong>
            <span className="muted small">{m.memories === 0 ? 'Index only' : `${m.memories} ${m.memories === 1 ? 'memory' : 'memories'}`}</span>
          </Link>
        ))}
      </div>

      <MessageWriterCard />

      <h2>Alerts</h2>
      <AlertSettings />

      <h2>What loads every session</h2>
      <p className="muted small">Estimated tokens Claude reads before you type anything, per project: instruction files (CLAUDE.md and AGENTS.md), always-on rules, the memory index and skill descriptions.</p>
      <table className="data-table">
        <thead><tr><th>Project</th><th>Claude</th></tr></thead>
        <tbody>
          {busiest.map(p => (
            <tr key={p.root}>
              <td>{p.name}</td>
              <td>{formatTokens(p.claudeSession.tokens)} <span className="muted small">({percentOf(p.claudeSession.tokens, data.contextWindow)})</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
