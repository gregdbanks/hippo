import { useState } from 'react';
import { SOURCE_LABEL, validateStart, type ChainProfile, type SourceKind, type StartArgs, type StartForm } from '../lib/chain';

const SOURCES: SourceKind[] = ['jira', 'github', 'in-progress', 'text'];
const PLACEHOLDER: Record<SourceKind, string> = {
  jira: 'https://yourteam.atlassian.net/browse/KEY-123',
  github: 'https://github.com/org/repo/issues/123',
  'in-progress': '',
  text: 'Paste the ticket: title, description, acceptance criteria',
};
const EMPTY_FORM: StartForm = { source: 'jira', input: '', repo: '', devUrl: '', devCommand: '', noDesign: false };

interface Props {
  profiles: ChainProfile[];
  profile: string;
  onProfile: (name: string) => void;
  busy: boolean;
  error: string | null;
  onStart: (args: StartArgs) => void;
}

export default function NewRunPanel({ profiles, profile, onProfile, busy, error, onStart }: Props) {
  const [open, setOpen] = useState(true);
  const [form, setForm] = useState<StartForm>(EMPTY_FORM);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof StartForm>(key: K, value: StartForm[K]) => {
    setProblem(null);
    setForm(f => ({ ...f, [key]: value }));
  };
  const start = () => {
    const check = validateStart(form);
    if (!check.ok) {
      setProblem(check.error);
      return;
    }
    setProblem(null);
    onStart(check.args);
  };
  return (
    <section className="chain-new">
      <div className="chain-new-head">
        <h2 className="chain-panel-title">New run <span className="chain-lg">(LangGraph: invoke)</span></h2>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open && (
        <div className="chain-new-body">
          <div className="chain-seg" role="tablist" aria-label="Ticket source">
            {SOURCES.map(s => (
              <button key={s} type="button" role="tab" aria-selected={form.source === s} className={`chain-seg-btn ${form.source === s ? 'active' : ''}`} onClick={() => set('source', s)}>{SOURCE_LABEL[s]}</button>
            ))}
          </div>
          {form.source === 'text' && <textarea className="chain-field chain-field-text" aria-label="Ticket text" placeholder={PLACEHOLDER.text} value={form.input} onChange={e => set('input', e.target.value)} />}
          {(form.source === 'jira' || form.source === 'github') && (
            <input className="chain-field" aria-label="Ticket link" placeholder={PLACEHOLDER[form.source]} value={form.input} onChange={e => set('input', e.target.value)} onKeyDown={e => { if (e.key === 'Enter') start(); }} />
          )}
          {form.source === 'in-progress' && <p className="muted small chain-new-note">Uses the Jira ticket you have in progress.</p>}
          <div className="chain-new-row">
            <label className="chain-new-label"><span>Repo path <span className="muted">(optional)</span></span>
              <input className="chain-field" placeholder="leave empty to pick from the ticket" value={form.repo} onChange={e => set('repo', e.target.value)} />
            </label>
            <label className="chain-new-label chain-new-profile"><span>Profile</span>
              <select className="chain-field" value={profile} onChange={e => onProfile(e.target.value)}>
                {profiles.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            </label>
          </div>
          <details className="chain-advanced">
            <summary>Advanced</summary>
            <div className="chain-new-row">
              <label className="chain-new-label"><span>Dev server URL</span>
                <input className="chain-field" placeholder="http://localhost:3000" value={form.devUrl} onChange={e => set('devUrl', e.target.value)} />
              </label>
              <label className="chain-new-label"><span>Dev command</span>
                <input className="chain-field" placeholder="npm run dev" value={form.devCommand} onChange={e => set('devCommand', e.target.value)} />
              </label>
            </div>
            <label className="chain-check"><input type="checkbox" checked={form.noDesign} onChange={e => set('noDesign', e.target.checked)} /> No design: follow sibling screens</label>
          </details>
          <div className="chain-new-actions">
            <button type="button" className="btn btn-primary" onClick={start} disabled={busy}>{busy ? 'Starting...' : 'Start'}</button>
            {(problem ?? error) && <span className="text-over small">{problem ?? error}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
