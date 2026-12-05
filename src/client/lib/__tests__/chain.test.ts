import { describe, expect, it } from 'vitest';
import {
  END,
  START,
  buildGraph,
  buildTimeline,
  deriveProgress,
  gateCard,
  launchOutcome,
  launchedRun,
  layoutGraph,
  mapJournalToStep,
  parseGraphEvents,
  readDelivery,
  readTicket,
  stepDetail,
  validateStart,
  type GraphEvent,
  type JournalEntry,
  type RunSummary,
} from '../chain';

const graphEvent: GraphEvent = {
  kind: 'graph',
  langgraph: 'compiled StateGraph',
  steps: ['fetch', 'review', 'ticket-questions', 'kickoff', 'design', 'setup', 'build', 'verify', 'fix', 'browser-recheck', 'proofs'],
  connections: [[START, 'fetch'], ['fetch', 'review'], ['ticket-questions', 'kickoff'], ['design', 'setup'], ['setup', 'build'], ['build', 'verify'], ['browser-recheck', 'proofs'], ['proofs', END]],
  routes: [['review', ['kickoff', 'ticket-questions']], ['kickoff', ['design', 'setup']], ['verify', ['fix', 'browser-recheck', 'proofs']], ['fix', ['fix', 'browser-recheck', 'proofs']]],
  gates: ['pick-ticket', 'pick-repo', 'ticket-questions', 'design'],
  stepLimit: 30,
};

const waitingEvents: GraphEvent[] = [
  graphEvent,
  { kind: 'run-start', langgraph: 'thread start', resume: [], state: { ticket: null, path: [] } },
  { kind: 'step-start', langgraph: 'node start', step: 'fetch', count: 1 },
  { kind: 'step-finish', langgraph: 'node finish (stream mode: updates)', step: 'fetch', update: { ticket: { key: 'NW-57' } } },
  { kind: 'state', langgraph: 'state after super-step (stream mode: values)', step: 'fetch', state: { ticket: { key: 'NW-57' }, path: ['fetch'] } },
  { kind: 'next', langgraph: 'edge', step: 'fetch', next: 'review' },
  { kind: 'step-start', langgraph: 'node start', step: 'review', count: 2 },
  { kind: 'step-finish', langgraph: 'node finish (stream mode: updates)', step: 'review', update: { review: { readiness: 'needs-clarification' } } },
  { kind: 'state', langgraph: 'state after super-step (stream mode: values)', step: 'review', state: { ticket: { key: 'NW-57' }, review: { readiness: 'needs-clarification' }, path: ['fetch', 'review'] } },
  { kind: 'route', langgraph: 'conditional edge', step: 'review', next: 'ticket-questions' },
  { kind: 'step-start', langgraph: 'node start', step: 'ticket-questions', count: 3 },
  { kind: 'gate', langgraph: 'interrupt', step: 'ticket-questions', gate: 'ticket-questions', question: 'What should History be grouped by?', extra: { questions: ['Grouped by what?'] } },
];

const journal: JournalEntry[] = [
  { type: 'launched' },
  { type: 'started', key: 'k1', agentId: 'a1', label: 'fetch (github)', phase: 'Fetch' },
  { type: 'result', key: 'k1', agentId: 'a1', result: { key: 'NW-57' } },
  { type: 'started', key: 'k2', agentId: 'a2', label: 'ticket review', phase: 'Review' },
  { type: 'result', key: 'k2', agentId: 'a2', result: { readiness: 'needs-clarification' } },
];

describe('parseGraphEvents', () => {
  it('keeps only GRAPH lines that parse as json', () => {
    const events = parseGraphEvents(['GRAPH {"kind":"graph","langgraph":"x","steps":[]}', 'plain line', 'GRAPH {broken', 'GRAPH {"kind":"end","langgraph":"END reached","count":3}']);
    expect(events.map(e => e.kind)).toEqual(['graph', 'end']);
  });
});

describe('buildGraph', () => {
  it('builds START, steps, END with connections and labelled routes', () => {
    const g = buildGraph([graphEvent], { phases: [], journal: [] });
    expect(g.fromEvents).toBe(true);
    expect(g.nodes[0]).toMatchObject({ id: START, kind: 'start' });
    expect(g.nodes[g.nodes.length - 1]).toMatchObject({ id: END, kind: 'end' });
    expect(g.nodes.find(n => n.id === 'ticket-questions')?.kind).toBe('gate');
    expect(g.nodes.find(n => n.id === 'design')?.kind).toBe('gate');
    expect(g.nodes.find(n => n.id === 'fetch')?.kind).toBe('step');
    const connection = g.edges.find(e => e.from === 'setup' && e.to === 'build');
    expect(connection).toMatchObject({ kind: 'connection', label: null });
    const route = g.edges.find(e => e.from === 'review' && e.to === 'ticket-questions');
    expect(route).toMatchObject({ kind: 'route', label: 'ticket-questions' });
    expect(g.edges.filter(e => e.from === 'verify')).toHaveLength(3);
    expect(g.stepLimit).toBe(30);
  });

  it('falls back to phases and journal when there is no graph event yet', () => {
    const g = buildGraph([], { phases: ['Fetch', 'Review', 'Kickoff'], journal });
    expect(g.fromEvents).toBe(false);
    expect(g.nodes.map(n => n.id)).toEqual([START, 'fetch', 'review', 'kickoff', END]);
    expect(g.edges.map(e => `${e.from}>${e.to}`)).toEqual([`${START}>fetch`, 'fetch>review', 'review>kickoff', `kickoff>${END}`]);
  });
});

describe('layoutGraph', () => {
  it('places each node one layer below its nearest predecessor, side steps beside the main path, and marks loops', () => {
    const layout = layoutGraph(buildGraph([graphEvent], { phases: [], journal: [] }));
    const layer = (id: string) => layout.nodes.find(n => n.id === id)?.layer;
    expect(layer(START)).toBe(0);
    expect(layer('fetch')).toBe(1);
    expect(layer('review')).toBe(2);
    expect(layer('ticket-questions')).toBe(3);
    expect(layer('kickoff')).toBe(3);
    expect(layer('design')).toBe(4);
    expect(layer('setup')).toBe(4);
    expect(layer('fix')).toBe(7);
    expect(layer('browser-recheck')).toBe(7);
    expect(layer('proofs')).toBe(7);
    expect(layer(END)).toBe(8);
    const selfLoop = layout.edges.find(e => e.from === 'fix' && e.to === 'fix');
    expect(selfLoop?.loop).toBe(true);
    expect(layout.edges.find(e => e.from === 'verify' && e.to === 'fix')?.loop).toBe(false);
    expect(layout.edges.find(e => e.from === 'ticket-questions' && e.to === 'kickoff')?.loop).toBe(false);
    for (const e of layout.edges) {
      const a = layout.nodes.find(n => n.id === e.from)!;
      const b = layout.nodes.find(n => n.id === e.to)!;
      if (!e.loop) expect(b.y).toBeGreaterThanOrEqual(a.y);
      if (!e.loop && b.y === a.y) expect(b.x).toBeGreaterThan(a.x);
    }
    expect(layout.height).toBeGreaterThan(layout.nodes[layout.nodes.length - 1].y);
    expect(layout.width).toBeGreaterThan(0);
  });

  it('spreads nodes that share a layer side by side', () => {
    const two: GraphEvent = { kind: 'graph', langgraph: 'g', steps: ['a', 'b', 'c'], connections: [[START, 'a'], ['b', 'c'], ['c', END]], routes: [['a', ['b', 'c']]], gates: [], stepLimit: 5 };
    const layout = layoutGraph(buildGraph([two], { phases: [], journal: [] }));
    const b = layout.nodes.find(n => n.id === 'b')!;
    const c = layout.nodes.find(n => n.id === 'c')!;
    expect(c.layer).toBe(b.layer);
    expect(c.x).toBeGreaterThan(b.x);
    const a = layout.nodes.find(n => n.id === 'a')!;
    expect(a.x).toBe(layout.nodes.find(n => n.id === START)!.x);
  });
});

describe('mapJournalToStep', () => {
  const steps = ['fetch', 'review', 'ticket-questions', 'kickoff', 'verify', 'fix', 'browser-recheck'];
  it('maps by phase first, then by label', () => {
    expect(mapJournalToStep({ type: 'started', label: 'fetch (github)', phase: 'Fetch' }, steps)).toBe('fetch');
    expect(mapJournalToStep({ type: 'started', label: 'ticket review', phase: 'Review' }, steps)).toBe('review');
    expect(mapJournalToStep({ type: 'started', label: 'browser test', phase: 'Verify' }, steps)).toBe('verify');
    expect(mapJournalToStep({ type: 'started', label: 'browser re-check', phase: 'Fix' }, steps)).toBe('fix');
    expect(mapJournalToStep({ type: 'started', label: 'fix round 1', phase: 'Odd' }, steps)).toBe('fix');
    expect(mapJournalToStep({ type: 'launched' }, steps)).toBe(null);
  });

  it('maps a phase with several steps by the label prefix, then by the phase', () => {
    const withBackend = [...steps, 'backend-check', 'api-token', 'backend-support'];
    expect(mapJournalToStep({ type: 'started', label: 'backend check (attempt 2)', phase: 'Backend' }, withBackend)).toBe('backend-check');
    expect(mapJournalToStep({ type: 'started', label: 'backend check (attempt 1)', phase: 'Backend' }, steps)).toBe(null);
    expect(mapJournalToStep({ type: 'started', label: 'prove endpoints', phase: 'Backend' }, withBackend)).toBe('backend-check');
    expect(mapJournalToStep({ type: 'started', label: 'proofs', phase: 'Proofs' }, [...steps, 'proofs'])).toBe('proofs');
  });
});

describe('validateStart', () => {
  const base = { source: 'jira' as const, input: '', repo: '', devUrl: '', devCommand: '', noDesign: false };
  it('needs a Jira browse link for the Jira source', () => {
    expect(validateStart({ ...base, input: 'https://tracker.example.net/browse/NW-42' })).toEqual({ ok: true, args: { ticket: 'https://tracker.example.net/browse/NW-42' } });
    expect(validateStart({ ...base, input: 'https://github.com/acme/storefront/issues/7' })).toEqual({ ok: false, error: 'Paste a Jira ticket link, like https://yourteam.atlassian.net/browse/KEY-123.' });
    expect(validateStart({ ...base, input: '  ' })).toEqual({ ok: false, error: 'Paste a Jira ticket link, like https://yourteam.atlassian.net/browse/KEY-123.' });
  });
  it('needs a GitHub issue or pull link for the GitHub source', () => {
    expect(validateStart({ ...base, source: 'github', input: 'https://github.com/acme/storefront/issues/7' })).toEqual({ ok: true, args: { ticket: 'https://github.com/acme/storefront/issues/7' } });
    expect(validateStart({ ...base, source: 'github', input: 'https://github.com/acme/storefront/pull/9' })).toMatchObject({ ok: true });
    expect(validateStart({ ...base, source: 'github', input: 'https://github.com/acme/storefront' })).toEqual({ ok: false, error: 'Paste a GitHub issue link, like https://github.com/org/repo/issues/123.' });
  });
  it('sends my in-progress for that source and plain text for pasted tickets', () => {
    expect(validateStart({ ...base, source: 'in-progress', input: 'ignored' })).toEqual({ ok: true, args: { ticket: 'my in-progress' } });
    expect(validateStart({ ...base, source: 'text', input: 'NW-9 Add export\n\nAC: a CSV downloads' })).toEqual({ ok: true, args: { ticket: 'NW-9 Add export\n\nAC: a CSV downloads' } });
    expect(validateStart({ ...base, source: 'text', input: ' ' })).toEqual({ ok: false, error: 'Paste the ticket text.' });
    expect(validateStart({ ...base, source: 'text', input: 'x'.repeat(20001) })).toEqual({ ok: false, error: 'Ticket text is too long (20000 characters max).' });
  });
  it('passes the optional fields only when filled', () => {
    expect(validateStart({ ...base, source: 'in-progress', repo: ' /home/me/code/storefront ', devUrl: 'http://localhost:3000', devCommand: 'npm run dev', noDesign: true })).toEqual({
      ok: true,
      args: { ticket: 'my in-progress', repo: '/home/me/code/storefront', devUrl: 'http://localhost:3000', devCommand: 'npm run dev', noDesign: true },
    });
    expect(validateStart({ ...base, source: 'in-progress', devUrl: 'localhost:3000' })).toEqual({ ok: false, error: 'Dev server URL must start with http:// or https://.' });
  });
});

describe('readDelivery', () => {
  const delivery = { kind: 'message', to: { name: 'Priya Natarajan', handle: 'priya' }, channel: 'ticket', ticketUrl: 'https://tracker.example.net/browse/NW-57', text: 'Hi Priya, what should History be grouped by?', draftCheck: { pass: true, scores: { tone: 9 }, failures: [], rounds: 1 }, prUrl: null, channelLine: null, nextStep: null };
  it('reads a well formed delivery and ticket from the result', () => {
    const result = { status: 'waiting', gate: 'ticket-questions', delivery, ticket: { key: 'NW-57', title: 'Make History easier', url: 'https://tracker.example.net/browse/NW-57', creator: 'Priya Natarajan' } };
    expect(readDelivery(result)).toEqual(delivery);
    expect(readTicket(result)).toEqual({ key: 'NW-57', title: 'Make History easier', url: 'https://tracker.example.net/browse/NW-57', creator: 'Priya Natarajan' });
  });
  it('fills gaps with nulls and rejects unknown kinds', () => {
    expect(readDelivery({ delivery: { kind: 'pr', prUrl: 'https://github.com/acme/storefront/pull/9', channelLine: 'NW-42 History groups https://github.com/acme/storefront/pull/9' } })).toEqual({
      kind: 'pr', to: null, channel: null, ticketUrl: null, text: null, draftCheck: null, prUrl: 'https://github.com/acme/storefront/pull/9', channelLine: 'NW-42 History groups https://github.com/acme/storefront/pull/9', nextStep: null,
    });
    expect(readDelivery({ delivery: { kind: 'action', nextStep: 'Refresh the token, then resume.', draftCheck: { pass: false, failures: ['too long'] } } })).toMatchObject({ kind: 'action', nextStep: 'Refresh the token, then resume.', draftCheck: { pass: false, scores: {}, failures: ['too long'], rounds: null } });
    expect(readDelivery({ delivery: { kind: 'carrier-pigeon' } })).toBe(null);
    expect(readDelivery({ status: 'done' })).toBe(null);
    expect(readDelivery(null)).toBe(null);
    expect(readTicket({ ticket: { key: 'NW-1' } })).toEqual({ key: 'NW-1', title: null, url: null, creator: null });
    expect(readTicket({})).toBe(null);
  });
});

describe('launchedRun', () => {
  const run = (runId: string, startTime: number): RunSummary => ({ runId, project: 'p', workflowName: 'execute-ticket', status: 'running', startTime, durationMs: null, ticket: null, resultStatus: null, gate: null, totalTokens: null, live: true });
  it('matches the first run that is new since the launch and not older than it', () => {
    const launch = { id: 'l1', startedAt: 1_000_000, knownIds: ['wf_old'], pid: 7, logPath: '/data/runs/1.log', ticket: 'my in-progress', exitedAt: null };
    expect(launchedRun(launch, [run('wf_old', 900_000)])).toBe(null);
    expect(launchedRun(launch, [run('wf_stale', 800_000)])).toBe(null);
    expect(launchedRun(launch, [run('wf_new', 1_000_500), run('wf_old', 900_000)])?.runId).toBe('wf_new');
    expect(launchedRun(launch, [run('wf_clock', 999_000)])?.runId).toBe('wf_clock');
  });

  it('gives an exited process a grace period for its run file before calling it failed', () => {
    const launch = { id: 'l1', startedAt: 1_000_000, knownIds: [], pid: 7, logPath: '/data/runs/1.log', ticket: 'my in-progress', exitedAt: null };
    expect(launchOutcome(launch, { running: true, logTail: '' }, 1_000_000)).toBe('waiting');
    expect(launchOutcome(launch, { running: false, logTail: 'boom' }, 1_000_000)).toBe('exited');
    expect(launchOutcome({ ...launch, exitedAt: 1_000_000 }, { running: false, logTail: 'boom' }, 1_004_000)).toBe('exited');
    expect(launchOutcome({ ...launch, exitedAt: 1_000_000 }, { running: false, logTail: 'boom' }, 1_009_000)).toBe('failed');
    expect(launchOutcome({ ...launch, exitedAt: 1_000_000 }, { running: true, logTail: '' }, 1_009_000)).toBe('waiting');
  });
});

describe('deriveProgress', () => {
  it('marks finished steps done, the gate waiting, and the taken path', () => {
    const model = buildGraph(waitingEvents, { phases: [], journal });
    const p = deriveProgress(model, waitingEvents, journal, false);
    expect(p.statuses[START]).toBe('done');
    expect(p.statuses.fetch).toBe('done');
    expect(p.statuses.review).toBe('done');
    expect(p.statuses['ticket-questions']).toBe('waiting');
    expect(p.statuses.kickoff).toBe('idle');
    expect(p.current).toBe('ticket-questions');
    expect(p.takenEdges.has(`${START}>fetch`)).toBe(true);
    expect(p.takenEdges.has('review>ticket-questions')).toBe(true);
    expect(p.takenEdges.has('review>kickoff')).toBe(false);
    expect(p.visited).toEqual(['fetch', 'review', 'ticket-questions']);
  });

  it('shows a step as running from the journal when the graph events lag behind', () => {
    const model = buildGraph(waitingEvents.slice(0, 6), { phases: [], journal });
    const live: JournalEntry[] = [...journal, { type: 'started', key: 'k3', agentId: 'a3', label: 'kickoff', phase: 'Kickoff' }];
    const p = deriveProgress(model, waitingEvents.slice(0, 6), live, true);
    expect(p.statuses.fetch).toBe('done');
    expect(p.statuses.review).toBe('running');
    expect(p.statuses.kickoff).toBe('running');
    expect(p.current).toBe('kickoff');
  });

  it('records fan-out branches and END', () => {
    const events: GraphEvent[] = [
      { kind: 'graph', langgraph: 'g', steps: ['verify', 'proofs'], connections: [[START, 'verify'], ['verify', 'proofs'], ['proofs', END]], routes: [], gates: [], stepLimit: 5 },
      { kind: 'run-start', langgraph: 't', resume: [], state: {} },
      { kind: 'step-start', langgraph: 'n', step: 'verify', count: 1 },
      { kind: 'fan-out', langgraph: 'Send', step: 'verify', branches: ['review', 'browser'] },
      { kind: 'fan-in', langgraph: 'reducer merge of branch update', step: 'verify', branch: 'review', update: { review: { clean: true } } },
      { kind: 'step-finish', langgraph: 'f', step: 'verify', update: {} },
      { kind: 'next', langgraph: 'edge', step: 'verify', next: 'proofs' },
      { kind: 'step-start', langgraph: 'n', step: 'proofs', count: 2 },
      { kind: 'step-finish', langgraph: 'f', step: 'proofs', update: {} },
      { kind: 'next', langgraph: 'edge', step: 'proofs', next: END },
      { kind: 'end', langgraph: 'END reached', count: 2 },
    ];
    const p = deriveProgress(buildGraph(events, { phases: [], journal: [] }), events, [], false);
    expect(p.branches.verify).toEqual([{ name: 'review', status: 'done' }, { name: 'browser', status: 'done' }]);
    expect(p.statuses[END]).toBe('done');
    expect(p.current).toBe(null);
    expect(p.takenEdges.has(`proofs>${END}`)).toBe(true);
  });

  it('marks a step that errored', () => {
    const events: GraphEvent[] = [
      { kind: 'graph', langgraph: 'g', steps: ['a'], connections: [[START, 'a'], ['a', END]], routes: [], gates: [], stepLimit: 5 },
      { kind: 'step-start', langgraph: 'n', step: 'a', count: 1 },
      { kind: 'step-error', langgraph: 'node error', step: 'a', error: 'boom' },
    ];
    const p = deriveProgress(buildGraph(events, { phases: [], journal: [] }), events, [], false);
    expect(p.statuses.a).toBe('error');
  });
});

describe('stepDetail', () => {
  it('collects the update, the state after, agents and the gate for a step', () => {
    const agents = [
      { agentId: 'a1', description: 'fetch (github)', phase: 'Fetch', startedAt: 1000, updatedAt: 7000 },
      { agentId: 'a2', description: 'ticket review', phase: 'Review', startedAt: 8000, updatedAt: 30000 },
    ];
    const fetch = stepDetail('fetch', waitingEvents, journal, agents);
    expect(fetch.update).toEqual({ ticket: { key: 'NW-57' } });
    expect(fetch.state).toEqual({ ticket: { key: 'NW-57' }, path: ['fetch'] });
    expect(fetch.agents).toEqual([{ agentId: 'a1', label: 'fetch (github)', durationMs: 6000, done: true }]);
    expect(fetch.gate).toBe(null);
    const gate = stepDetail('ticket-questions', waitingEvents, journal, agents);
    expect(gate.gate).toMatchObject({ gate: 'ticket-questions', question: 'What should History be grouped by?' });
    expect(gate.update).toBe(null);
    expect(gate.agents).toEqual([]);
  });
});

describe('buildTimeline', () => {
  it('lists graph events with their step and slots agent entries after their step start', () => {
    const items = buildTimeline(waitingEvents, journal);
    const kinds = items.map(i => i.kind);
    expect(kinds.slice(0, 5)).toEqual(['graph', 'run-start', 'step-start', 'agent-started', 'agent-result']);
    expect(items[2]).toMatchObject({ step: 'fetch', langgraph: 'node start' });
    expect(items[3]).toMatchObject({ step: 'fetch', text: 'fetch (github)' });
    expect(items[items.length - 1]).toMatchObject({ kind: 'gate', step: 'ticket-questions' });
    expect(items.every((i, n) => i.index === n)).toBe(true);
  });

  it('uses the journal alone when there are no graph events', () => {
    const items = buildTimeline([], journal);
    expect(items.map(i => i.kind)).toEqual(['agent-started', 'agent-result', 'agent-started', 'agent-result']);
  });
});

describe('gateCard', () => {
  it('reads the gate from the result and writes resume instructions', () => {
    const card = gateCard('wf_abc', { status: 'waiting', gate: 'ticket-questions', question: 'Grouped by what?', options: { questions: ['Grouped by what?'] } }, waitingEvents);
    expect(card).toMatchObject({ gate: 'ticket-questions', step: 'ticket-questions', question: 'Grouped by what?' });
    expect(card?.resume).toContain('wf_abc');
    expect(card?.resume).toContain("gate: 'ticket-questions'");
    expect(gateCard('wf_abc', { status: 'done' }, waitingEvents)).toBe(null);
  });

  it('falls back to the gate event when the result is not written yet', () => {
    const card = gateCard('wf_abc', null, waitingEvents);
    expect(card).toMatchObject({ gate: 'ticket-questions', question: 'What should History be grouped by?' });
  });
});
