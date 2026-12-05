import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openPath } from '@tauri-apps/plugin-opener';
import { fitChain, renderChain, type ChainScene } from '../components/chainCanvas';
import DeliveryCard, { ResumeBox } from '../components/DeliveryCard';
import NewRunPanel from '../components/NewRunPanel';
import {
  END,
  GLOSSARY,
  START,
  STATUS_LABEL,
  STEP_STATUS_LABEL,
  buildGraph,
  buildTimeline,
  deriveProgress,
  formatDuration,
  gateCard,
  launchOutcome,
  launchedRun,
  layoutGraph,
  readDelivery,
  readTicket,
  stepDetail,
  ticketLabel,
  type ChainProfile,
  type FailedLaunch,
  type GraphModel,
  type LaunchInfo,
  type LaunchStatus,
  type PendingLaunch,
  type RunDetail,
  type RunProgress,
  type RunStatus,
  type RunSummary,
  type StartArgs,
  type TimelineItem,
} from '../lib/chain';

const LIVE_POLL_MS = 1500;
const IDLE_POLL_MS = 5000;
const DEFAULT_PROFILES: ChainProfile[] = [{ name: 'Default' }];
const EMPTY_SCENE: ChainScene = { layout: { nodes: [], edges: [], width: 1, height: 1 }, progress: { statuses: {}, current: null, takenEdges: new Set(), visited: [], branches: {} }, selected: null };

function pollRuns(setRuns: (r: RunSummary[]) => void, setError: (e: string | null) => void, fast: boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const tick = async () => {
    try {
      const runs = await invoke<RunSummary[]>('list_workflow_runs');
      if (stopped) return;
      setRuns(runs);
      setError(null);
      timer = setTimeout(tick, fast || runs.some(r => r.live) ? LIVE_POLL_MS : IDLE_POLL_MS);
    } catch (e) {
      if (stopped) return;
      setError(String(e));
      timer = setTimeout(tick, IDLE_POLL_MS);
    }
  };
  tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

function pollRun(runId: string | null, setDetail: (d: RunDetail | null) => void, setError: (e: string | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  if (!runId) {
    setDetail(null);
    return () => undefined;
  }
  const tick = async () => {
    try {
      const detail = await invoke<RunDetail>('get_workflow_run', { runId });
      if (stopped) return;
      setDetail(detail);
      setError(null);
      if (detail.summary.live) timer = setTimeout(tick, LIVE_POLL_MS);
    } catch (e) {
      if (stopped) return;
      setError(String(e));
    }
  };
  tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

function loadProfiles(setProfiles: (p: ChainProfile[]) => void): () => void {
  let stopped = false;
  invoke<ChainProfile[]>('get_chain_profiles').then(
    p => { if (!stopped) setProfiles(p.length ? p : DEFAULT_PROFILES); },
    () => { if (!stopped) setProfiles(DEFAULT_PROFILES); },
  );
  return () => {
    stopped = true;
  };
}

interface LaunchWatch {
  matched: (launch: PendingLaunch, run: RunSummary) => void;
  exited: (launch: PendingLaunch) => void;
  failed: (launch: PendingLaunch, logTail: string) => void;
}

function watchLaunches(pending: PendingLaunch[], runs: RunSummary[] | null, on: LaunchWatch): () => void {
  let stopped = false;
  if (!runs) return () => undefined;
  for (const launch of pending) {
    const run = launchedRun(launch, runs);
    if (run) {
      on.matched(launch, run);
      continue;
    }
    invoke<LaunchStatus>('launch_status', { pid: launch.pid, logPath: launch.logPath }).then(status => {
      if (stopped) return;
      const outcome = launchOutcome(launch, status, Date.now());
      if (outcome === 'failed') on.failed(launch, status.logTail);
      else if (outcome === 'exited' && launch.exitedAt === null) on.exited(launch);
    }, () => undefined);
  }
  return () => {
    stopped = true;
  };
}

const when = (ms: number): string => (ms ? new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <p className="muted small">none</p>;
  return <pre className="chain-json">{JSON.stringify(value, null, 2)}</pre>;
}

function Chip({ status }: { status: RunStatus }) {
  return <span className={`chain-chip chain-chip-${status}`}>{STATUS_LABEL[status]}</span>;
}

interface RunsListProps {
  runs: RunSummary[] | null;
  pending: PendingLaunch[];
  failed: FailedLaunch[];
  active: string | null;
  onPick: (id: string) => void;
  onDismiss: (id: string) => void;
}

function RunsList({ runs, pending, failed, active, onPick, onDismiss }: RunsListProps) {
  return (
    <section className="chain-runs">
      <h2 className="chain-panel-title">Runs <span className="chain-lg">(LangGraph: threads)</span></h2>
      {runs === null && <p className="muted small">Loading...</p>}
      {runs && runs.length === 0 && pending.length === 0 && failed.length === 0 && <p className="empty-note">No workflow runs yet. Start one above and it shows up here.</p>}
      <ul className="chain-run-list">
        {failed.map(f => (
          <li key={f.id}>
            <div className="chain-run chain-run-failed">
              <span className="chain-run-top">
                <span className="chain-run-name">execute-ticket</span>
                <span className="chain-chip chain-chip-error">Did not start</span>
              </span>
              <span className="chain-run-meta">{ticketLabel(f.ticket) && <span className="mono">{ticketLabel(f.ticket)}</span>}<span>claude exited without writing a run</span></span>
              {f.logTail && <pre className="chain-log-tail">{f.logTail.trim().split('\n').slice(-6).join('\n')}</pre>}
              <span className="chain-run-actions">
                <button type="button" className="btn btn-ghost btn-small" onClick={() => { openPath(f.logPath).catch(() => undefined); }}>Open log</button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => onDismiss(f.id)}>Dismiss</button>
              </span>
            </div>
          </li>
        ))}
        {pending.map(p => (
          <li key={p.id}>
            <div className="chain-run chain-run-pending">
              <span className="chain-run-top">
                <span className="chain-run-name">execute-ticket</span>
                <span className="chain-chip chain-chip-running">Starting...</span>
              </span>
              <span className="chain-run-meta">{ticketLabel(p.ticket) && <span className="mono">{ticketLabel(p.ticket)}</span>}<span>{when(p.startedAt)}</span></span>
            </div>
          </li>
        ))}
        {(runs ?? []).map(r => (
          <li key={r.runId}>
            <button className={`chain-run ${r.runId === active ? 'active' : ''}`} onClick={() => onPick(r.runId)}>
              <span className="chain-run-top">
                <span className="chain-run-name">{r.workflowName}</span>
                <Chip status={r.status} />
              </span>
              <span className="chain-run-meta">
                {ticketLabel(r.ticket) && <span className="mono">{ticketLabel(r.ticket)}</span>}
                <span>{when(r.startTime)}</span>
                {r.durationMs !== null && <span>{formatDuration(r.durationMs)}</span>}
              </span>
              {r.gate && <span className="chain-run-gate">Gate: {r.gate}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Timeline({ items, selected, onPick }: { items: TimelineItem[]; selected: string | null; onPick: (step: string | null) => void }) {
  return (
    <section className="chain-timeline">
      <h2 className="chain-panel-title">Timeline <span className="chain-lg">(LangGraph: stream events)</span></h2>
      {items.length === 0 && <p className="muted small">No events yet.</p>}
      <ol className="chain-events">
        {items.map(item => (
          <li key={item.index}>
            <button className={`chain-event kind-${item.kind} ${item.step && item.step === selected ? 'active' : ''}`} onClick={() => onPick(item.step)} disabled={!item.step}>
              <span className="chain-event-n">{item.index + 1}</span>
              <span className="chain-event-kind">{item.kind}</span>
              <span className="chain-event-text">{item.text}</span>
              <span className="chain-event-lg">{item.langgraph}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepCard({ step, detail, progress, model }: { step: string; detail: RunDetail; progress: RunProgress; model: GraphModel }) {
  const node = model.nodes.find(n => n.id === step);
  const info = stepDetail(step, detail.graphEvents, detail.journal, detail.agents);
  const status = progress.statuses[step] ?? 'idle';
  const isTerminal = step === START || step === END;
  return (
    <>
      <div className="chain-inspector-head">
        <span className="chain-kicker">{node?.kind === 'gate' ? 'Gate step' : isTerminal ? 'Terminal' : 'Step'} <span className="chain-lg">{node?.kind === 'gate' ? '(LangGraph: node calling interrupt)' : isTerminal ? `(LangGraph: ${node?.label})` : '(LangGraph: node)'}</span></span>
        <h2 className="chain-title mono">{node?.label ?? step}</h2>
        <span className={`chain-chip chain-step-${status}`}>{STEP_STATUS_LABEL[status]}</span>
      </div>
      {info.gate && (
        <div className="chain-gate-card">
          <h3>Gate <span className="chain-lg">(LangGraph: interrupt)</span>: {info.gate.gate}</h3>
          <p className="chain-question">{info.gate.question}</p>
        </div>
      )}
      {info.error && <p className="text-over small">{info.error}</p>}
      {!isTerminal && (
        <div className="detail-section">
          <h3>Agents <span className="chain-lg">(LangGraph: LLM calls)</span></h3>
          {info.agents.length === 0 && <p className="muted small">No agent calls recorded for this step.</p>}
          {info.agents.map(a => (
            <p key={a.agentId} className="chain-agent">
              <span className={`dot ${a.done ? 'dot-ok' : 'dot-warn'}`} /> {a.label}
              <span className="muted"> {a.done ? (a.durationMs !== null ? formatDuration(a.durationMs) : 'finished') : 'running'}</span>
            </p>
          ))}
        </div>
      )}
      {progress.branches[step] && (
        <div className="detail-section">
          <h3>Fan-out <span className="chain-lg">(LangGraph: Send)</span></h3>
          {progress.branches[step].map(b => (
            <p key={b.name} className="chain-agent"><span className={`dot ${b.status === 'done' ? 'dot-ok' : 'dot-warn'}`} /> {b.name}</p>
          ))}
        </div>
      )}
      {!isTerminal && (
        <div className="detail-section">
          <h3>Partial update <span className="chain-lg">(LangGraph: node output, updates)</span></h3>
          <Json value={info.update} />
        </div>
      )}
      {!isTerminal && (
        <div className="detail-section">
          <h3>Run state after this step <span className="chain-lg">(LangGraph: state, values)</span></h3>
          <Json value={info.state} />
        </div>
      )}
    </>
  );
}

interface RunCardProps {
  detail: RunDetail;
  model: GraphModel;
  resumeBusy: boolean;
  resumeError: string | null;
  onResume: (gate: string, answer: string) => void;
}

function RunCard({ detail, model, resumeBusy, resumeError, onResume }: RunCardProps) {
  const s = detail.summary;
  const gate = s.status === 'waiting' ? gateCard(s.runId, detail.result, detail.graphEvents) : null;
  const delivery = readDelivery(detail.result);
  const resumeInDelivery = Boolean(gate && delivery && delivery.kind !== 'pr');
  return (
    <>
      <div className="chain-inspector-head">
        <span className="chain-kicker">Run <span className="chain-lg">(LangGraph: thread)</span></span>
        <h2 className="chain-title">{s.workflowName}</h2>
        <Chip status={s.status} />
      </div>
      <p className="detail-path">{s.runId}</p>
      {delivery && (
        <DeliveryCard delivery={delivery} ticket={readTicket(detail.result)} gate={gate?.gate ?? null} resumeBusy={resumeBusy} resumeError={resumeError} onResume={answer => { if (gate) onResume(gate.gate, answer); }} />
      )}
      {gate && (
        <div className="chain-gate-card">
          <h3>Waiting at gate <span className="chain-lg">(LangGraph: interrupt)</span>: {gate.gate}</h3>
          <p className="chain-question">{gate.question}</p>
          {!resumeInDelivery && <ResumeBox gate={gate.gate} busy={resumeBusy} error={resumeError} onResume={answer => onResume(gate.gate, answer)} />}
        </div>
      )}
      <div className="chain-facts">
        <span>Started</span><span>{when(s.startTime)}</span>
        <span>Duration</span><span>{s.durationMs !== null ? formatDuration(s.durationMs) : s.live ? 'running' : 'unknown'}</span>
        <span>Steps run</span><span>{detail.graphEvents.filter(e => e.kind === 'step-start').length}{model.stepLimit ? ` of max ${model.stepLimit}` : ''}</span>
        <span>Agents</span><span>{detail.agents.length}</span>
        {s.totalTokens !== null && <><span>Tokens</span><span>{s.totalTokens.toLocaleString()}</span></>}
        <span>Project</span><span className="mono chain-wrap">{s.project}</span>
      </div>
      {!model.fromEvents && <p className="muted small">The graph shape arrives with the run summary. Until then the steps shown are the workflow phases, lit from the agent journal.</p>}
      <div className="detail-section">
        <h3>Args <span className="chain-lg">(LangGraph: input)</span></h3>
        <Json value={detail.args} />
      </div>
      <div className="detail-section">
        <h3>Result <span className="chain-lg">(LangGraph: final state)</span></h3>
        <Json value={detail.result} />
      </div>
      {detail.logs.length > 0 && (
        <div className="detail-section">
          <h3>Log lines</h3>
          <pre className="chain-json">{detail.logs.join('\n')}</pre>
        </div>
      )}
    </>
  );
}

function Glossary() {
  const [open, setOpen] = useState(false);
  return (
    <section className="chain-glossary">
      <button className="chain-glossary-toggle" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'} glossary: Claude term (LangGraph term)</button>
      {open && (
        <dl>
          {GLOSSARY.map(g => (
            <div key={g.claude}>
              <dt>{g.claude} <span className="chain-lg">({g.langgraph})</span></dt>
              <dd>{g.what}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export default function ClaudeChainPage() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [profiles, setProfiles] = useState<ChainProfile[]>(DEFAULT_PROFILES);
  const [profile, setProfile] = useState('Default');
  const [pending, setPending] = useState<PendingLaunch[]>([]);
  const [failed, setFailed] = useState<FailedLaunch[]>([]);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);

  const active = picked ?? runs?.[0]?.runId ?? null;
  const shown = detail && detail.summary.runId === active ? detail : null;

  const model = useMemo(() => (shown ? buildGraph(shown.graphEvents, { phases: shown.phases, journal: shown.journal }) : null), [shown]);
  const layout = useMemo(() => (model ? layoutGraph(model) : null), [model]);
  const progress = useMemo(() => (shown && model ? deriveProgress(model, shown.graphEvents, shown.journal, shown.summary.live) : null), [shown, model]);
  const timeline = useMemo(() => (shown ? buildTimeline(shown.graphEvents, shown.journal) : []), [shown]);
  const scene = useMemo<ChainScene | null>(() => (layout && progress ? { layout, progress, selected: selectedStep } : null), [layout, progress, selectedStep]);

  const hasPending = pending.length > 0;
  const launchWatch: LaunchWatch = {
    matched: (launch, run) => {
      setPending(list => list.filter(l => l.id !== launch.id));
      setPicked(run.runId);
      setSelectedStep(null);
    },
    exited: launch => setPending(list => list.map(l => (l.id === launch.id ? { ...l, exitedAt: Date.now() } : l))),
    failed: (launch, logTail) => {
      setPending(list => list.filter(l => l.id !== launch.id));
      setFailed(list => [{ id: launch.id, ticket: launch.ticket, logPath: launch.logPath, logTail }, ...list]);
    },
  };

  useEffect(() => pollRuns(setRuns, setError, hasPending), [hasPending]);
  useEffect(() => pollRun(active, setDetail, setError), [active]);
  useEffect(() => renderChain(host, scene ?? EMPTY_SCENE, setSelectedStep), [host, scene]);
  useEffect(() => loadProfiles(setProfiles), []);
  useEffect(() => watchLaunches(pending, runs, launchWatch), [pending, runs]);

  const pickRun = (id: string) => {
    setPicked(id);
    setSelectedStep(null);
  };
  const track = (info: LaunchInfo, ticket: string, exceptRunId: string | null) => {
    const knownIds = (runs ?? []).map(r => r.runId).filter(id => id !== exceptRunId);
    setPending(list => [{ id: `${info.pid}-${info.logPath}`, startedAt: Date.now(), knownIds, pid: info.pid, logPath: info.logPath, ticket, exitedAt: null }, ...list]);
  };
  const start = (args: StartArgs) => {
    setStarting(true);
    setStartError(null);
    invoke<LaunchInfo>('start_workflow_run', { args, profile }).then(
      info => { track(info, args.ticket, null); setStarting(false); },
      e => { setStartError(String(e)); setStarting(false); },
    );
  };
  const resume = (gate: string, answer: string) => {
    if (!shown) return;
    setResuming(true);
    setResumeError(null);
    invoke<LaunchInfo>('resume_workflow_run', { runId: shown.summary.runId, gate, answer, profile }).then(
      info => { track(info, shown.summary.ticket ?? '', shown.summary.runId); setResuming(false); },
      e => { setResumeError(String(e)); setResuming(false); },
    );
  };
  const stepNode = selectedStep && model ? model.nodes.find(n => n.id === selectedStep) : null;

  return (
    <>
      <h1>Claude Chain</h1>
      <p className="page-subtitle">Workflow runs as a live graph, the way LangGraph Studio shows a StateGraph. Claude term first, LangGraph term in parentheses.</p>
      {error && <p className="text-over small">{error}</p>}
      <NewRunPanel profiles={profiles} profile={profile} onProfile={setProfile} busy={starting} error={startError} onStart={start} />
      <div className="chain-layout">
        <RunsList runs={runs} pending={pending} failed={failed} active={active} onPick={pickRun} onDismiss={id => setFailed(list => list.filter(f => f.id !== id))} />
        <div className="chain-center">
          <section className="chain-canvas-panel">
            <div className="chain-canvas-bar">
              <span className="chain-panel-title">Workflow <span className="chain-lg">(LangGraph: StateGraph)</span>{shown ? `: ${shown.summary.workflowName}` : ''}</span>
              <button className="btn btn-ghost btn-small" onClick={() => fitChain(host)}>Fit</button>
            </div>
            <div className="chain-host" ref={setHost}>
              {!shown && <p className="chain-empty muted small">{runs && runs.length === 0 ? 'Nothing to draw yet.' : 'Pick a run to see its graph.'}</p>}
            </div>
            <span className="chain-legend">
              <span><i className="chain-key chain-key-connection" /> Connection (edge)</span>
              <span><i className="chain-key chain-key-route" /> Route (conditional edge)</span>
              <span><i className="chain-key chain-key-gate" /> Gate (interrupt)</span>
              <span><i className="chain-key chain-key-fanout" /> Fan-out (Send)</span>
            </span>
          </section>
          <Timeline items={timeline} selected={selectedStep} onPick={setSelectedStep} />
        </div>
        <aside className="chain-inspector">
          {shown && model && progress && stepNode && selectedStep ? (
            <>
              <button className="btn btn-ghost btn-small chain-back" onClick={() => setSelectedStep(null)}>Back to run</button>
              <StepCard step={selectedStep} detail={shown} progress={progress} model={model} />
            </>
          ) : shown && model ? (
            <RunCard detail={shown} model={model} resumeBusy={resuming} resumeError={resumeError} onResume={resume} />
          ) : (
            <p className="muted small">Select a run to inspect it.</p>
          )}
          <Glossary />
        </aside>
      </div>
    </>
  );
}
