import { useEffect, useMemo, useState } from 'react';
import { useInventory } from '../hooks/useInventory';
import { loadSettingsTexts, type SettingsText } from '../components/LayersMap';
import { copyText } from '../components/DeliveryCard';
import { hookSettingsPaths } from '../lib/concepts';
import { hookRows } from '../lib/layers';
import { PORTABLE_ROWS, STATUS_LABEL, portableCounts, setupPrompt, type PortableStatus } from '../lib/portable';

const STATUSES: PortableStatus[] = ['portable', 'translate', 'toolOnly'];

const STATUS_NOTE: Record<PortableStatus, string> = {
  portable: 'Open standards. Copy them over.',
  translate: 'Most agents have an equivalent in their own format.',
  toolOnly: 'Fold what matters into AGENTS.md or a skill first.',
};

export default function PortablePage() {
  const { data, loading, error } = useInventory();
  const [texts, setTexts] = useState<SettingsText[]>([]);
  const [copied, setCopied] = useState<boolean | null>(null);
  const paths = useMemo(() => (data ? hookSettingsPaths(data) : []), [data]);
  useEffect(() => loadSettingsTexts(paths, setTexts), [paths]);
  const counts = useMemo(() => (data ? portableCounts(data, hookRows(texts)) : null), [data, texts]);
  const prompt = useMemo(() => (counts ? setupPrompt(counts) : ''), [counts]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!counts) return null;

  const filesIn = (status: PortableStatus) => PORTABLE_ROWS.filter(r => r.status === status).reduce((sum, r) => sum + counts[r.id].count, 0);

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Take it elsewhere</h1>
          <p className="page-subtitle">What carries over if you ever work with a different coding agent. The examples use Codex; the same steps apply to most agents.</p>
        </div>
      </div>

      <div className="summary-grid">
        {STATUSES.map(s => (
          <div key={s} className="summary-card">
            <div className="label">{STATUS_LABEL[s]}</div>
            <div className="value">{filesIn(s)}</div>
            <div className="detail">{STATUS_NOTE[s]}</div>
          </div>
        ))}
      </div>

      <h2>Piece by piece</h2>
      <div className="portable-table-wrap">
        <table className="data-table portable-table">
          <thead>
            <tr><th>Piece</th><th>On this Mac</th><th>Status</th><th>How to carry it</th><th>For example</th></tr>
          </thead>
          <tbody>
            {PORTABLE_ROWS.map(r => (
              <tr key={r.id}>
                <td><strong>{r.title}</strong></td>
                <td data-label="On this Mac">{counts[r.id].count}</td>
                <td><span className={`badge portable-${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                <td>{r.how}</td>
                <td className="muted">{r.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Setup prompt</h2>
      <p className="muted">Paste this into the new agent. It lists your real files and asks it to set each one up where it reads them, without touching the originals.</p>
      <div className="portable-prompt">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => { copyText(prompt).then(setCopied); }}>
          {copied === null ? 'Copy prompt' : copied ? 'Copied' : 'Copy failed'}
        </button>
        <pre>{prompt}</pre>
      </div>
    </>
  );
}
