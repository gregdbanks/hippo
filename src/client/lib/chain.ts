export const START = '__start__';
export const END = '__end__';

export type GraphEvent = { kind: string; langgraph: string } & Record<string, unknown>;

export interface JournalEntry {
  type: string;
  key?: string;
  agentId?: string;
  label?: string;
  phase?: string;
  result?: unknown;
}

export type RunStatus = 'running' | 'waiting' | 'done' | 'error';

export interface RunSummary {
  runId: string;
  project: string;
  workflowName: string;
  status: RunStatus;
  startTime: number;
  durationMs: number | null;
  ticket: string | null;
  resultStatus: string | null;
  gate: string | null;
  totalTokens: number | null;
  live: boolean;
}

export interface AgentMeta {
  agentId: string;
  description: string;
  phase: string;
  startedAt: number;
  updatedAt: number;
}

export interface RunDetail {
  summary: RunSummary;
  args: unknown;
  result: unknown;
  phases: string[];
  graphEvents: GraphEvent[];
  logs: string[];
  journal: JournalEntry[];
  agents: AgentMeta[];
}

export type NodeKind = 'start' | 'end' | 'step' | 'gate';

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: 'connection' | 'route';
  label: string | null;
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  gates: string[];
  stepLimit: number | null;
  fromEvents: boolean;
}

export interface LayoutNode extends GraphNode {
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
}

export interface LayoutEdge extends GraphEdge {
  loop: boolean;
}

export interface GraphLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export type StepStatus = 'idle' | 'running' | 'done' | 'waiting' | 'error';

export interface BranchState {
  name: string;
  status: StepStatus;
}

export interface RunProgress {
  statuses: Record<string, StepStatus>;
  current: string | null;
  takenEdges: Set<string>;
  visited: string[];
  branches: Record<string, BranchState[]>;
}

export interface StepAgent {
  agentId: string;
  label: string;
  durationMs: number | null;
  done: boolean;
}

export interface GateInfo {
  gate: string;
  step: string | null;
  question: string;
  extra: unknown;
}

export interface StepDetail {
  update: unknown;
  state: unknown;
  agents: StepAgent[];
  gate: GateInfo | null;
  error: string | null;
}

export interface TimelineItem {
  index: number;
  kind: string;
  langgraph: string;
  step: string | null;
  text: string;
}

export interface GateCard extends GateInfo {
  resume: string;
}

export const GLOSSARY: { claude: string; langgraph: string; what: string }[] = [
  { claude: 'Workflow', langgraph: 'StateGraph', what: 'the graph: steps, connections and routes, compiled once, run once per ticket' },
  { claude: 'Run', langgraph: 'thread', what: 'one workflow invocation; its runId is the thread id' },
  { claude: 'Run state', langgraph: 'State, values', what: 'one object every step reads; steps return partial updates' },
  { claude: 'Merge rule', langgraph: 'reducer', what: "how a key's update lands: replace or append" },
  { claude: 'Step', langgraph: 'node', what: 'an async function of the run state that returns a partial update' },
  { claude: 'Partial update', langgraph: 'node output, updates', what: 'what a step returns; merged into the run state' },
  { claude: 'Connection', langgraph: 'edge', what: 'fixed next step' },
  { claude: 'Route', langgraph: 'conditional edge', what: 'function of state that names the next step' },
  { claude: 'Fan-out', langgraph: 'Send', what: 'branches run together; their updates merge by merge rules' },
  { claude: 'Gate', langgraph: 'interrupt', what: 'a step stops the run with a question; the run is waiting' },
  { claude: 'Resume', langgraph: 'Command(resume=...)', what: 'rerun with args.resume = { gate, answer }' },
  { claude: 'Replay cache', langgraph: 'checkpointer', what: 'relaunch with resumeFromRunId; unchanged agent calls return cached results' },
  { claude: 'Step limit', langgraph: 'recursion limit', what: 'max steps per run' },
  { claude: 'GRAPH event', langgraph: 'stream event', what: 'one log line per thing that happened in the run' },
  { claude: 'agent()', langgraph: 'node that calls an LLM', what: 'a subagent call inside a step' },
];

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  waiting: 'Waiting at gate',
  done: 'Done',
  error: 'Error',
};

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  idle: 'Not run',
  running: 'Running',
  done: 'Finished',
  waiting: 'Waiting at gate',
  error: 'Error',
};

const NODE_W = 164;
const NODE_H = 40;
const PILL_W = 64;
const PILL_H = 24;
const LAYER_GAP = 78;
const COL_GAP = 196;
const PAD = 36;

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function parseGraphEvents(logs: string[]): GraphEvent[] {
  const out: GraphEvent[] = [];
  for (const line of logs) {
    if (!line.startsWith('GRAPH ')) continue;
    try {
      const parsed: unknown = JSON.parse(line.slice(6));
      if (parsed && typeof parsed === 'object' && typeof (parsed as { kind?: unknown }).kind === 'string') out.push(parsed as GraphEvent);
    } catch {
      continue;
    }
  }
  return out;
}

const slug = (phase: string) => phase.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function buildGraph(events: GraphEvent[], fallback: { phases: string[]; journal: JournalEntry[] }): GraphModel {
  const graph = events.find(e => e.kind === 'graph');
  if (graph) {
    const steps = strings(graph.steps);
    const gates = strings(graph.gates);
    const nodes: GraphNode[] = [
      { id: START, label: 'START', kind: 'start' },
      ...steps.map(s => ({ id: s, label: s, kind: gates.includes(s) ? ('gate' as const) : ('step' as const) })),
      { id: END, label: 'END', kind: 'end' },
    ];
    const edges: GraphEdge[] = [];
    for (const pair of Array.isArray(graph.connections) ? graph.connections : []) {
      if (!Array.isArray(pair)) continue;
      const [from, to] = [str(pair[0]), str(pair[1])];
      if (from && to) edges.push({ id: `${from}>${to}`, from, to, kind: 'connection', label: null });
    }
    for (const pair of Array.isArray(graph.routes) ? graph.routes : []) {
      if (!Array.isArray(pair)) continue;
      const from = str(pair[0]);
      if (!from) continue;
      for (const to of strings(pair[1])) edges.push({ id: `${from}>${to}`, from, to, kind: 'route', label: to });
    }
    return { nodes, edges, gates, stepLimit: num(graph.stepLimit), fromEvents: true };
  }
  const phases = fallback.phases.length ? fallback.phases : [...new Set(fallback.journal.map(j => j.phase).filter((p): p is string => typeof p === 'string'))];
  const ids = phases.map(slug);
  const nodes: GraphNode[] = [{ id: START, label: 'START', kind: 'start' }, ...ids.map((id, i) => ({ id, label: phases[i], kind: 'step' as const })), { id: END, label: 'END', kind: 'end' }];
  const chain = [START, ...ids, END];
  const edges: GraphEdge[] = chain.slice(1).map((to, i) => ({ id: `${chain[i]}>${to}`, from: chain[i], to, kind: 'connection' as const, label: null }));
  return { nodes, edges, gates: [], stepLimit: null, fromEvents: false };
}

export function layoutGraph(model: GraphModel): GraphLayout {
  const order = new Map(model.nodes.map((n, i) => [n.id, i]));
  const forward = (e: GraphEdge) => (order.get(e.to) ?? -1) > (order.get(e.from) ?? -1);
  const layer = new Map<string, number>();
  if (model.nodes.some(n => n.id === START)) layer.set(START, 0);
  const queue = [START];
  while (queue.length) {
    const id = queue.shift() as string;
    for (const e of model.edges) {
      if (e.from !== id || !forward(e) || layer.has(e.to)) continue;
      layer.set(e.to, (layer.get(id) ?? 0) + 1);
      queue.push(e.to);
    }
  }
  let max = 0;
  for (const n of model.nodes) if (n.id !== END) max = Math.max(max, layer.get(n.id) ?? 0);
  for (const n of model.nodes) if (!layer.has(n.id)) layer.set(n.id, n.id === END ? max + 1 : max);
  if (model.nodes.some(n => n.id === END)) layer.set(END, Math.max(layer.get(END) ?? 0, max + 1));

  const rows = new Map<number, GraphNode[]>();
  for (const n of model.nodes) {
    const l = layer.get(n.id) ?? 0;
    rows.set(l, [...(rows.get(l) ?? []), n]);
  }
  const widest = Math.max(1, ...[...rows.values()].map(r => r.length));
  const width = Math.max(NODE_W + PAD * 2, widest * COL_GAP + PAD * 2);
  const nodes: LayoutNode[] = model.nodes.map(n => {
    const l = layer.get(n.id) ?? 0;
    const row = rows.get(l) ?? [n];
    const i = row.indexOf(n);
    const dot = n.kind === 'start' || n.kind === 'end';
    return {
      ...n,
      layer: l,
      w: dot ? PILL_W : NODE_W,
      h: dot ? PILL_H : NODE_H,
      x: width / 2 + (i - (row.length - 1) / 2) * COL_GAP,
      y: PAD + NODE_H / 2 + l * LAYER_GAP,
    };
  });
  const layers = Math.max(0, ...[...rows.keys()]);
  const edges: LayoutEdge[] = model.edges.map(e => ({ ...e, loop: !forward(e) }));
  return { nodes, edges, width, height: PAD * 2 + NODE_H + layers * LAYER_GAP };
}

export function mapJournalToStep(entry: JournalEntry, steps: string[]): string | null {
  if (entry.type !== 'started' && entry.type !== 'result') return null;
  const phase = entry.phase ? slug(entry.phase) : null;
  if (phase && steps.includes(phase)) return phase;
  const label = slug(entry.label ?? '');
  const longest = (list: string[]) => [...list].sort((a, b) => b.length - a.length)[0] ?? null;
  const byPrefix = label ? longest(steps.filter(s => label.startsWith(s))) : null;
  if (byPrefix) return byPrefix;
  const ofPhase = phase ? steps.filter(s => s.startsWith(phase)) : [];
  if (ofPhase.length) return ofPhase[0];
  return label ? longest(steps.filter(s => label.includes(s))) : null;
}

function journalSteps(journal: JournalEntry[], steps: string[]): Map<string, string | null> {
  const byKey = new Map<string, string | null>();
  const out = new Map<string, string | null>();
  for (const entry of journal) {
    if (entry.type === 'started') {
      const step = mapJournalToStep(entry, steps);
      if (entry.key) byKey.set(entry.key, step);
      if (entry.agentId) out.set(entry.agentId, step);
    }
    if (entry.type === 'result' && entry.agentId && !out.has(entry.agentId)) out.set(entry.agentId, entry.key ? byKey.get(entry.key) ?? null : null);
  }
  return out;
}

export function deriveProgress(model: GraphModel, events: GraphEvent[], journal: JournalEntry[], live: boolean): RunProgress {
  const statuses: Record<string, StepStatus> = Object.fromEntries(model.nodes.map(n => [n.id, 'idle' as StepStatus]));
  const takenEdges = new Set<string>();
  const visited: string[] = [];
  const branches: Record<string, BranchState[]> = {};
  let current: string | null = null;
  let finished = false;
  for (const e of events) {
    const step = str(e.step);
    switch (e.kind) {
      case 'run-start':
        statuses[START] = 'done';
        break;
      case 'step-start':
        if (step) {
          if (!visited.length) takenEdges.add(`${START}>${step}`);
          statuses[step] = 'running';
          if (!visited.includes(step) || visited[visited.length - 1] !== step) visited.push(step);
          current = step;
        }
        break;
      case 'step-finish':
        if (step) {
          statuses[step] = 'done';
          for (const b of branches[step] ?? []) b.status = 'done';
          if (current === step) current = null;
        }
        break;
      case 'gate':
        if (step) {
          statuses[step] = 'waiting';
          current = step;
        }
        finished = true;
        break;
      case 'step-error':
      case 'step-limit':
        if (step) {
          statuses[step] = 'error';
          current = step;
        }
        finished = true;
        break;
      case 'next':
      case 'route': {
        const next = str(e.next);
        if (step && next) takenEdges.add(`${step}>${next}`);
        if (next && next !== END && statuses[next] === 'idle') {
          statuses[next] = 'running';
          current = next;
        }
        break;
      }
      case 'fan-out':
        if (step) branches[step] = strings(e.branches).map(name => ({ name, status: 'running' }));
        break;
      case 'fan-in': {
        const branch = str(e.branch);
        if (step && branch) for (const b of branches[step] ?? []) if (b.name === branch) b.status = 'done';
        break;
      }
      case 'end':
        statuses[END] = 'done';
        current = null;
        finished = true;
        break;
      default:
        break;
    }
  }
  if (visited.length && statuses[START] === 'idle') statuses[START] = 'done';
  if (!finished && live) {
    const steps = model.nodes.filter(n => n.kind === 'step' || n.kind === 'gate').map(n => n.id);
    const open = new Set<string>();
    const results = new Set(journal.filter(j => j.type === 'result').map(j => j.agentId ?? j.key ?? ''));
    for (const entry of journal) {
      if (entry.type !== 'started') continue;
      const step = mapJournalToStep(entry, steps);
      if (step && !results.has(entry.agentId ?? '') && !results.has(entry.key ?? '')) open.add(step);
    }
    for (const step of open) {
      if (statuses[step] === 'idle' || statuses[step] === 'running') {
        statuses[step] = 'running';
        current = step;
        if (!visited.includes(step)) visited.push(step);
      }
    }
    if (open.size === 0 && current === null && !model.fromEvents) {
      for (const entry of journal) {
        const step = entry.type === 'started' ? mapJournalToStep(entry, steps) : null;
        if (step && statuses[step] === 'idle') statuses[step] = 'done';
      }
    }
  }
  return { statuses, current, takenEdges, visited, branches };
}

export function stepDetail(step: string, events: GraphEvent[], journal: JournalEntry[], agents: AgentMeta[]): StepDetail {
  const mine = events.filter(e => str(e.step) === step);
  const finish = [...mine].reverse().find(e => e.kind === 'step-finish');
  const state = [...mine].reverse().find(e => e.kind === 'state');
  const gateEvent = [...mine].reverse().find(e => e.kind === 'gate');
  const error = [...mine].reverse().find(e => e.kind === 'step-error' || e.kind === 'step-limit');
  const steps = [...new Set(events.filter(e => typeof e.step === 'string').map(e => String(e.step)))];
  const owner = journalSteps(journal, steps.length ? steps : [step]);
  const done = new Set(journal.filter(j => j.type === 'result').map(j => j.agentId ?? ''));
  const stepAgents: StepAgent[] = journal
    .filter(j => j.type === 'started' && j.agentId && owner.get(j.agentId) === step)
    .map(j => {
      const meta = agents.find(a => a.agentId === j.agentId);
      const finishedAgent = done.has(j.agentId ?? '');
      return {
        agentId: j.agentId ?? '',
        label: j.label ?? meta?.description ?? '',
        durationMs: meta && finishedAgent ? Math.max(0, meta.updatedAt - meta.startedAt) : null,
        done: finishedAgent,
      };
    });
  return {
    update: finish ? finish.update ?? null : null,
    state: state ? state.state ?? null : null,
    agents: stepAgents,
    gate: gateEvent ? { gate: str(gateEvent.gate) ?? step, step, question: str(gateEvent.question) ?? '', extra: gateEvent.extra ?? null } : null,
    error: error ? str(error.error) ?? (error.kind === 'step-limit' ? 'Step limit reached' : 'Error') : null,
  };
}

function eventText(e: GraphEvent): string {
  const step = str(e.step);
  switch (e.kind) {
    case 'graph':
      return `${strings(e.steps).length} steps, ${strings(e.gates).length} gates`;
    case 'run-start':
      return strings(e.resume).length ? `resumed with answers for ${strings(e.resume).join(', ')}` : 'fresh run';
    case 'step-start':
      return `${step} started`;
    case 'step-finish':
      return `${step} returned ${Object.keys(e.update && typeof e.update === 'object' ? (e.update as object) : {}).join(', ') || 'nothing'}`;
    case 'state':
      return `state after ${step}`;
    case 'next':
      return `${step} to ${str(e.next)}`;
    case 'route':
      return `${step} chose ${str(e.next)}`;
    case 'fan-out':
      return `${step} runs ${strings(e.branches).join(' and ')} together`;
    case 'fan-in':
      return `${step} merged ${str(e.branch)}`;
    case 'gate':
      return `${str(e.gate)}: ${str(e.question) ?? ''}`;
    case 'resume':
      return `${str(e.gate)} answered`;
    case 'step-error':
      return `${step}: ${str(e.error) ?? 'error'}`;
    case 'step-limit':
      return `${step}: step limit hit after ${num(e.count) ?? '?'} steps`;
    case 'end':
      return `END after ${num(e.count) ?? '?'} steps`;
    default:
      return e.kind;
  }
}

export function buildTimeline(events: GraphEvent[], journal: JournalEntry[]): TimelineItem[] {
  const steps = [...new Set(events.filter(e => typeof e.step === 'string').map(e => String(e.step)))];
  const owner = journalSteps(journal, steps);
  const agentItems = (step: string | null): Omit<TimelineItem, 'index'>[] =>
    journal
      .filter(j => (j.type === 'started' || j.type === 'result') && (step === null || owner.get(j.agentId ?? '') === step))
      .map(j => ({
        kind: j.type === 'started' ? 'agent-started' : 'agent-result',
        langgraph: j.type === 'started' ? 'LLM call start' : 'LLM call end',
        step: owner.get(j.agentId ?? '') ?? null,
        text: j.type === 'started' ? j.label ?? j.agentId ?? '' : `${labelFor(journal, j)} returned`,
      }));
  const items: Omit<TimelineItem, 'index'>[] = [];
  if (!events.length) items.push(...agentItems(null));
  for (const e of events) {
    const step = str(e.step);
    items.push({ kind: e.kind, langgraph: e.langgraph, step, text: eventText(e) });
    if (e.kind === 'step-start' && step) items.push(...agentItems(step));
  }
  const unplaced = journal.filter(j => (j.type === 'started' || j.type === 'result') && events.length && !steps.includes(owner.get(j.agentId ?? '') ?? ''));
  for (const j of unplaced) items.push({ kind: j.type === 'started' ? 'agent-started' : 'agent-result', langgraph: j.type === 'started' ? 'LLM call start' : 'LLM call end', step: null, text: j.label ?? `${labelFor(journal, j)} returned` });
  return items.map((item, index) => ({ ...item, index }));
}

function labelFor(journal: JournalEntry[], result: JournalEntry): string {
  return journal.find(j => j.type === 'started' && j.agentId === result.agentId)?.label ?? result.agentId ?? 'agent';
}

export function gateCard(runId: string, result: unknown, events: GraphEvent[]): GateCard | null {
  const r = result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
  const gateEvent = [...events].reverse().find(e => e.kind === 'gate');
  const resumed = events.some(e => e.kind === 'resume' && str(e.gate) === str(gateEvent?.gate));
  let gate: string | null = null;
  let question = '';
  let extra: unknown = null;
  if (r && r.status === 'waiting' && typeof r.gate === 'string') {
    gate = r.gate;
    question = str(r.question) ?? '';
    extra = r.options ?? null;
  } else if (!r && gateEvent && !resumed) {
    gate = str(gateEvent.gate);
    question = str(gateEvent.question) ?? '';
    extra = gateEvent.extra ?? null;
  }
  if (!gate) return null;
  const step = str(gateEvent?.gate) === gate ? str(gateEvent?.step) : null;
  const resume = `Rerun the workflow with resumeFromRunId: '${runId}' and args.resume = { gate: '${gate}', answer: <your answer> }. Keep earlier answers in a list.`;
  return { gate, step, question, extra, resume };
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? `${m} min ${s} s` : `${m} min`;
}

export function ticketLabel(ticket: string | null): string {
  if (!ticket) return '';
  const key = /([A-Z][A-Z0-9]+-\d+)/.exec(ticket);
  if (key) return key[1];
  const issue = /github\.com\/[^/]+\/([^/]+)\/issues\/(\d+)/.exec(ticket);
  if (issue) return `${issue[1]} #${issue[2]}`;
  return ticket.length > 40 ? `${ticket.slice(0, 37)}...` : ticket;
}

export type SourceKind = 'jira' | 'github' | 'in-progress' | 'text';

export interface StartForm {
  source: SourceKind;
  input: string;
  repo: string;
  devUrl: string;
  devCommand: string;
  noDesign: boolean;
}

export interface StartArgs {
  ticket: string;
  repo?: string;
  devUrl?: string;
  devCommand?: string;
  noDesign?: boolean;
}

export type StartCheck = { ok: true; args: StartArgs } | { ok: false; error: string };

export interface ChainProfile {
  name: string;
}

export interface LaunchInfo {
  pid: number;
  logPath: string;
}

export interface LaunchStatus {
  running: boolean;
  logTail: string;
}

export interface PendingLaunch {
  id: string;
  startedAt: number;
  knownIds: string[];
  pid: number;
  logPath: string;
  ticket: string;
  exitedAt: number | null;
}

export interface FailedLaunch {
  id: string;
  ticket: string;
  logPath: string;
  logTail: string;
}

export type DeliveryKind = 'message' | 'pr' | 'action';

export interface DraftCheck {
  pass: boolean;
  scores: Record<string, number>;
  failures: string[];
  rounds: number | null;
}

export interface Delivery {
  kind: DeliveryKind;
  to: { name: string; handle: string | null } | null;
  channel: string | null;
  ticketUrl: string | null;
  text: string | null;
  draftCheck: DraftCheck | null;
  prUrl: string | null;
  channelLine: string | null;
  nextStep: string | null;
}

export interface TicketInfo {
  key: string;
  title: string | null;
  url: string | null;
  creator: string | null;
}

export const SOURCE_LABEL: Record<SourceKind, string> = {
  jira: 'Jira link',
  github: 'GitHub link',
  'in-progress': 'My in-progress Jira',
  text: 'Pasted text',
};

const MAX_TICKET_TEXT = 20000;
const JIRA_LINK = /^https:\/\/[^/\s]+\/browse\/[A-Z][A-Z0-9]+-\d+\/?$/;
const GITHUB_LINK = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(issues|pull)\/\d+\/?$/;

export function validateStart(form: StartForm): StartCheck {
  const input = form.input.trim();
  let ticket: string;
  if (form.source === 'jira') {
    if (!JIRA_LINK.test(input)) return { ok: false, error: 'Paste a Jira ticket link, like https://yourteam.atlassian.net/browse/KEY-123.' };
    ticket = input;
  } else if (form.source === 'github') {
    if (!GITHUB_LINK.test(input)) return { ok: false, error: 'Paste a GitHub issue link, like https://github.com/org/repo/issues/123.' };
    ticket = input;
  } else if (form.source === 'in-progress') {
    ticket = 'my in-progress';
  } else {
    if (!input) return { ok: false, error: 'Paste the ticket text.' };
    if (input.length > MAX_TICKET_TEXT) return { ok: false, error: `Ticket text is too long (${MAX_TICKET_TEXT} characters max).` };
    ticket = input;
  }
  const devUrl = form.devUrl.trim();
  if (devUrl && !/^https?:\/\//.test(devUrl)) return { ok: false, error: 'Dev server URL must start with http:// or https://.' };
  const args: StartArgs = { ticket };
  const repo = form.repo.trim();
  const devCommand = form.devCommand.trim();
  if (repo) args.repo = repo;
  if (devUrl) args.devUrl = devUrl;
  if (devCommand) args.devCommand = devCommand;
  if (form.noDesign) args.noDesign = true;
  return { ok: true, args };
}

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function readDraftCheck(v: unknown): DraftCheck | null {
  const r = record(v);
  if (!r) return null;
  const scores = record(r.scores) ?? {};
  return {
    pass: r.pass === true,
    scores: Object.fromEntries(Object.entries(scores).filter((pair): pair is [string, number] => typeof pair[1] === 'number')),
    failures: strings(r.failures),
    rounds: num(r.rounds),
  };
}

export function readDelivery(result: unknown): Delivery | null {
  const d = record(record(result)?.delivery);
  const kind = str(d?.kind);
  if (!d || (kind !== 'message' && kind !== 'pr' && kind !== 'action')) return null;
  const to = record(d.to);
  const name = str(to?.name);
  return {
    kind,
    to: to && name ? { name, handle: str(to.handle) } : null,
    channel: str(d.channel),
    ticketUrl: str(d.ticketUrl),
    text: str(d.text),
    draftCheck: readDraftCheck(d.draftCheck),
    prUrl: str(d.prUrl),
    channelLine: str(d.channelLine),
    nextStep: str(d.nextStep),
  };
}

export function readTicket(result: unknown): TicketInfo | null {
  const t = record(record(result)?.ticket);
  const key = str(t?.key);
  if (!t || !key) return null;
  return { key, title: str(t.title), url: str(t.url), creator: str(t.creator) };
}

const LAUNCH_CLOCK_SLACK_MS = 5000;

export function launchedRun(launch: PendingLaunch, runs: RunSummary[]): RunSummary | null {
  return runs.find(r => !launch.knownIds.includes(r.runId) && r.startTime >= launch.startedAt - LAUNCH_CLOCK_SLACK_MS) ?? null;
}

const EXIT_GRACE_MS = 8000;

export function launchOutcome(launch: PendingLaunch, status: LaunchStatus, now: number): 'waiting' | 'exited' | 'failed' {
  if (status.running) return 'waiting';
  if (launch.exitedAt !== null && now - launch.exitedAt > EXIT_GRACE_MS) return 'failed';
  return 'exited';
}
