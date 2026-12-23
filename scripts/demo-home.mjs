#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = '/tmp/hippo-demo/home';
fs.rmSync(root, { recursive: true, force: true });

const write = (rel, text) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const link = (rel, target) => fs.symlinkSync(target, path.join(root, rel));
fs.mkdirSync(root, { recursive: true });
const realRoot = fs.realpathSync(root);
const slug = rel => path.join(realRoot, rel).replace(/[^A-Za-z0-9]/g, '-');
const old = new Date('2026-08-01T09:00:00Z');
const age = (rel, date = old) => fs.utimesSync(path.join(root, rel), date, date);

write('.claude/CLAUDE.md', `# Global rules

## Production safety

- Production is read-only. Never send writes to a production API without asking first.

## Testing

- TDD: write the failing test first, then implement.
- Anything a user can see gets tested in the browser. Always use the \`/browser-testing\` skill for this.

## Git

- Never work on main. Never commit or push unless asked in that turn.
- Before committing or opening a PR, always use the \`/writing-prs\` skill.
- Always squash merge PRs (\`gh pr merge --squash\`).

## Communication

- Short. No preamble or recap.
- Always use \`/investigating-bugs\` before diagnosing a bug.
- Run \`~/notes-tools/lint_notes.py\` on every draft before showing it.
`);
write('.claude/settings.json', JSON.stringify({
  $schema: 'https://json.schemastore.org/claude-code-settings.json',
  permissions: {
    allow: ['Read', 'Grep', 'Glob', 'Bash(npm run test:*)', 'Bash(npm run lint)', 'WebFetch(domain:docs.northwind.example)'],
    ask: ['Bash(git push*)', 'Bash(npm publish*)'],
    deny: ['Bash(git push --force *)', 'Bash(git reset --hard*)', 'Bash(rm -rf *)', 'Bash(curl * | sh)', 'Read(./.env)'],
  },
  hooks: { PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'npm run lint -- --fix' }] }] },
  env: { NODE_ENV: 'development' },
  enabledPlugins: { 'storybook@northwind-tools': true, 'figma@claude-plugins-official': false },
  statusLine: { type: 'command', command: '~/.claude/statusline.sh' },
  effortLevel: 'high',
  alwaysThinkingEnabled: true,
  editorMode: 'vim',
}, null, 2) + '\n');

const skill = (name, description, body, calls) => write(`.claude/skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n${calls ? `calls: [${calls.join(', ')}]\n` : ''}---\n\n${body}\n`);
skill('browser-testing', 'Use whenever testing anything a user can see in the storefront or mobile app. Covers the dev server, light and dark mode, phone width and what counts as a real repro.',
  '# Browser testing\n\n- Dev server on port 3000.\n- Check light mode, dark mode, desktop and 390px.\n- Compare before and after shots with the `visual-diff` skill.\n- Say what was faked (stubbed responses, injected state).');
skill('writing-prs', 'Use when writing a commit message, PR description or review reply. Covers tone, length and the pre-commit cleanup.',
  '# Writing PRs\n\n- Branch from main as `feature/NW-123-short-name`.\n- Review the full diff first.\n- Run the `browser-testing` skill on anything visual before asking to commit.\n- Strip comments and console logs you added.\n- Plain prose, a few short paragraphs.\n- Check the description with `~/notes-tools/lint_notes.py --type pr draft.txt`, then post it with `~/notes-tools/publish_notes.sh`.', ['browser-testing']);
write('notes-tools/lint_notes.py', `#!/usr/bin/env python3
import json, os, sys

rules = json.load(open(os.path.expanduser('~/notes-tools/lint-rules.json')))
text = open(sys.argv[-1]).read()
for rule in rules['banned']:
    if rule in text:
        print(f'banned: {rule}')
`);
write('notes-tools/lint-rules.json', JSON.stringify({ banned: ['just', 'simply', 'obviously'], maxWords: 80 }, null, 2) + '\n');
skill('investigating-bugs', 'Use when a bug report says data is missing or wrong. Covers checking the API before the UI and how to state a cause.',
  '# Investigating bugs\n\n1. Call the endpoint and read the real response.\n2. Check dev and prod.\n3. Reproduce in the UI with /browser-testing.\n4. Only say "confirmed" when you traced the cause end to end.');
write('.claude.json', JSON.stringify({ mcpServers: { 'northwind-ontology': { command: 'npx', args: ['-y', '@northwind/ontology-mcp'] } } }, null, 2) + '\n');
skill('shop-ontology', 'Use when a question names a store term (order, refund, stock level, warehouse) and you need what it means, how it relates, and the endpoint and field that answer it.',
  '# Shop ontology\n\nOne file per term under terms/. Read the term, then re-check it with a fresh GET before stating it. Read only.');
const term = (chapter, slug, meta, body) => write(`.claude/skills/shop-ontology/terms/${chapter}/${slug}.md`, `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${body}\n`);
const chapter = (slug, title, order, audience, intro) => write(`.claude/skills/shop-ontology/terms/${slug}/_chapter.md`, `---\ntitle: ${title}\norder: ${order}\naudience: ${audience}\n---\n\n${intro}\n`);
chapter('01-store', 'The store', 1, 'business', 'Northwind sells kitchen goods online and from two warehouses.');
chapter('02-orders', 'Orders', 2, 'business', 'How a purchase moves from cart to doorstep, and how it comes back.');
chapter('03-stock', 'Stock', 3, 'business', 'Where goods sit and how counts stay right.');
chapter('04-systems', 'Systems', 4, 'technical', 'The apps and APIs behind the store.');
term('01-store', 'customer', { name: 'Customer', chapter: '01-store', order: 1, parent: '', aka: 'shopper, buyer', related: 'places > order; ships to > address', audience: 'business', checked: '2026-12-14' }, 'Someone with an account who buys from the store.\n\n## Where it lives\n\n- `GET /customers/{id}`\n\n## Sources\n\n- Storefront handbook, Verified');
term('01-store', 'address', { name: 'Address', chapter: '01-store', order: 2, parent: 'customer', aka: 'ship-to', related: '', audience: 'business', checked: '2026-12-14' }, 'Where an order ships. A customer can keep several.');
term('02-orders', 'order', { name: 'Order', chapter: '02-orders', order: 1, parent: '', aka: 'purchase', related: 'picked from > warehouse; can have > refund; reserves > stock-level', audience: 'business', checked: '2026-12-14' }, 'A customer purchase of one or more items.\n\n## Where it lives\n\n- `GET /orders/{id}` field `status`: placed, packed, shipped, cancelled.\n\n## Gotchas\n\n- Cancelled is final; a new order is needed to restart.\n\n## Sources\n\n- Storefront handbook, Verified');
term('02-orders', 'refund', { name: 'Refund', chapter: '02-orders', order: 2, parent: 'order', aka: 'return', related: 'restocks > stock-level', audience: 'business', checked: '2026-12-10' }, 'Money back for an order, in full or for some items.\n\n## Gotchas\n\n- Over 30 days old needs a manager.');
term('03-stock', 'warehouse', { name: 'Warehouse', chapter: '03-stock', order: 1, parent: '', aka: 'DC', related: 'holds > stock-level', audience: 'business', checked: '2026-12-12' }, 'A building that holds stock and ships orders. Northwind has two.');
term('03-stock', 'stock-level', { name: 'Stock level', chapter: '03-stock', order: 2, parent: 'warehouse', aka: 'on hand', related: '', audience: 'business', checked: '' }, 'How many of an item a warehouse has on hand.\n\n## Where it lives\n\n- `GET /inventory` field `onHand`, per warehouse.');
term('04-systems', 'orders-api', { name: 'Orders API', chapter: '04-systems', order: 1, parent: '', aka: '', related: 'stores > order; reads > customer', audience: 'technical', checked: '2026-12-14' }, 'The service that creates and updates orders.\n\n## Where it lives\n\n- `orders.api.northwind.test`');
skill('support-tickets', 'Use whenever a support ticket is pasted. Runs every investigation the same way: parse the ticket, check the data, check the app, give a verdict, draft the reply.',
  '# Support tickets\n\n## 1. Parse the ticket\n\nReporter, screen, order IDs, dates, expected and seen.\n\n## 2. Data check\n\n- Ontology connected: call `check_answerable` first. Low coverage means the data may not track it.\n- Not connected: say so, look terms up in the `shop-ontology` skill, then check the orders API with GETs.\n\n## 3. App check\n\nReproduce with the `browser-testing` skill.\n\n## 4. Reply\n\nDraft it with the `writing-prs` tone rules. Never send it.');
skill('reviewing-prs', "Use when reviewing a teammate's pull request. Covers reading the ticket first, checking each acceptance criterion and what not to flag.",
  '# Reviewing PRs\n\n1. Read the ticket and its acceptance criteria before the diff.\n2. Check each criterion against the code and the screenshots.\n3. Run the `browser-testing` skill on anything visual.\n4. Don\'t flag style the linter already enforces.\n5. Report findings worst first, each with its file and line.');

const standard = (set, name, text) => write(`shared/team-standards/${set}/${name}`, text);
const scoped = (patterns, body) => `---\npaths:\n${patterns.map(p => `  - "${p}"`).join('\n')}\n---\n\n${body}\n`;
standard('web-rules', 'git-and-pr.md', '# Git and pull requests\n\n## Branch\n\n- Name: `<TICKET>_snake_case_words`, for example `NW-212_cart_badge_count`.\n- No other prefix (no `feature/`, no `fix/`).\n\n## Pull request\n\n- Title: `<TICKET>: summary`.\n- Never merge; the person who owns the repo merges.\n');
standard('web-rules', 'code-comments.md', '# Code comments\n\n- Default to no comments. Names and small functions carry the meaning.\n- Only comment a workaround for a library bug, and link the issue.\n');
standard('web-rules', 'testing.md', scoped(['src/**/__tests__/**', 'src/**/*.test.{ts,tsx}'], '# Testing\n\n- Vitest and React Testing Library.\n- Query by role or label, never by test id.'));
standard('web-rules', 'react-components.md', scoped(['src/**/*.tsx'], '# React components\n\n- One component per file, props typed with an interface.\n- Loading, empty and error states for anything that fetches.'));
standard('web-rules', 'styles.md', scoped(['src/**/*.scss'], '# Styles\n\n- Theme variables only, never raw hex colors.\n- Every change gets a dark mode check.'));
standard('web-rules', 'e2e.md', scoped(['e2e/**', 'playwright.config.ts'], '# End to end tests\n\n- Playwright, one page object per screen.'));
standard('api-rules', 'db-migrations.md', `# Database migrations

The api-gateway and the order service share one Postgres database, so a bad migration takes both down.

- Every schema change is a new numbered migration in \`migrations/\`. Never edit a migration that has shipped.
- Each migration has a down step, tested on a copy of production data before release.
- Add columns as nullable or with a default so old code keeps working during the deploy.
- Never rename or drop a column in the release that stops using it. Stop using it, ship, then drop it later.
- Large backfills run in batches of 1,000 rows from a job, never inside the migration.
- Create indexes on big tables concurrently.
- Ship the migration, the model change and the API change in one pull request, and list every service that reads the table.
`);
standard('api-rules', 'testing.md', '# Testing\n\n- Every route gets an integration test with Jest and supertest, against a fresh test database.\n- Run `npx jest --runInBand` so tests that share the database do not collide.\n- Cover the happy path and one failure for each route.\n');
standard('api-rules', 'code-comments.md', scoped(['routes/**/*.js', '**/*.sql'], '# Code comments\n\n- Every route handler starts with a one-line comment naming the endpoint.\n- SQL files explain any query that skips an index.'));
standard('api-rules', 'sql.md', scoped(['**/*.sql'], '# SQL\n\n- Parameterized queries only. Never build SQL by joining strings.'));
fs.mkdirSync(path.join(root, '.claude/rules'), { recursive: true });
link('.claude/rules/web-standards', path.join(realRoot, 'shared/team-standards/web-rules'));
link('.claude/rules/api-standards', path.join(realRoot, 'shared/team-standards/api-rules'));

write('.claude/skills/synced/4f1c2e7a-demo_9b8d6c5e-demo/release-notes/SKILL.md', '---\nname: release-notes\ndescription: Use when drafting release notes or a changelog entry for a Northwind deploy. Covers tone and what to leave out.\n---\n\n# Release notes\n\n- One line per user-visible change.\n- Link the PR, not the ticket.\n');

const pluginRoot = '.claude/plugins/cache/northwind-tools/storybook/1.4.0';
write(`${pluginRoot}/skills/story-writer/SKILL.md`, '---\nname: story-writer\ndescription: Use when adding or updating a Storybook story for a storefront component. Covers args, controls and the docs tab.\n---\n\n# Story writer\n\n- One story per visual state.\n- Check the story with /browser-testing before opening a PR.\n');
write(`${pluginRoot}/skills/visual-diff/SKILL.md`, '---\nname: visual-diff\ndescription: Use to compare screenshots of a component before and after a change and report what moved.\n---\n\n# Visual diff\n\n- Same viewport, same data, same theme.\n');
write('.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'storybook@northwind-tools': [{ scope: 'user', installPath: path.join(realRoot, pluginRoot), version: '1.4.0', installedAt: '2026-09-14T15:20:00.000Z', lastUpdated: '2026-11-03T09:05:00.000Z' }] } }, null, 2) + '\n');

write('.claude/agents/pr-reviewer.md', '---\nname: pr-reviewer\ndescription: Reviews a Northwind pull request for correctness and test coverage. Use after the diff is ready.\ntools: Read, Grep, Glob, Bash\nskills:\n  - writing-prs\n---\n\nYou review pull requests for the Northwind team.\n\n1. Read the full diff.\n2. Check every route has an integration test.\n3. Report findings as a short list, worst first.\n');
write('.claude/commands/standup.md', 'Write my standup for today from the commits of the last 24 hours: what shipped, what is in progress, what is blocked. Three short lines, no preamble.\n');

write('code/CLAUDE.md', `# Northwind code

Every Northwind app lives in this folder.

- \`storefront/\`: the customer web shop (React, Vite)
- \`api-gateway/\`: the public API (Node)
- \`mobile-app/\`: the delivery driver app

Shared conventions: TypeScript strict, no \`any\`, Prettier, conventional commit messages.
`);

const sections = ['Checkout', 'Cart', 'Product pages', 'Search', 'Accounts', 'Promotions', 'Inventory sync', 'Analytics', 'Feature flags', 'Error pages'];
let storefront = `# Storefront

The Northwind customer web shop. React 18, Vite, TypeScript.

## Commands

\`\`\`bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (Vitest)
npm run e2e        # Playwright
\`\`\`

## Where the details are

\`docs/claude/architecture.md\` has the full data flow. Read it before changing how orders are saved.

`;
for (const name of sections) {
  storefront += `## ${name}\n\n`;
  for (let i = 1; i <= 19; i++) storefront += `- ${name} note ${i}: keep this behavior when touching the ${name.toLowerCase()} code.\n`;
  storefront += '\n';
}
write('code/storefront/CLAUDE.md', storefront);
link('code/storefront/AGENTS.md', 'CLAUDE.md');
write('code/storefront/docs/claude/architecture.md', '# Storefront architecture\n\nOrders flow from the cart to the checkout service, then to the order API.\n');
write('code/storefront/.mcp.json', JSON.stringify({ mcpServers: { 'northwind-db': { command: 'npx', args: ['-y', '@northwind/mcp-postgres'], env: { DATABASE_URL: '${STOREFRONT_DATABASE_URL}' } }, playwright: { command: 'npx', args: ['@playwright/mcp@latest'] } } }, null, 2) + '\n');
write('code/storefront/.claude/rules/forms.md', '---\ndescription: Form conventions\npaths:\n  - "src/forms/**/*.tsx"\n---\n\n- Every input has a label.\n- Show errors under the field, not in a toast.\n');
write('code/storefront/.claude/rules/style.md', '# Code style\n\n- Few comments. Explain why, never what.\n- Prefer a clear name over a comment.\n');
write('code/storefront/.claude/skills/checkout-flow/SKILL.md', '---\nname: checkout-flow\ndescription: Use when changing any checkout step. Covers the order of steps, what each one validates and the tests to run.\n---\n\n# Checkout flow\n\n1. Cart, address, payment, review, done. Never reorder.\n2. Run the checkout e2e suite with /browser-testing.\n');
fs.mkdirSync(path.join(root, 'code/storefront/.git/worktrees/storefront-pr12'), { recursive: true });
write('code/storefront-pr12/.git', `gitdir: ${path.join(realRoot, 'code/storefront/.git/worktrees/storefront-pr12')}\n`);
write('code/storefront-pr12/CLAUDE.md', storefront);
write('code/storefront-pr12/.claude/rules/style.md', '# Code style\n\n- Few comments. Explain why, never what.\n- Prefer a clear name over a comment.\n');
write('code/storefront-pr12/.claude/skills/checkout-flow/SKILL.md', '---\nname: checkout-flow\ndescription: Use when changing any checkout step. Covers the order of steps, what each one validates and the tests to run.\n---\n\n# Checkout flow\n\n1. Cart, address, payment, review, done. Never reorder.\n2. Run the checkout e2e suite with /browser-testing.\n');
write(`.claude/projects/${slug('code/storefront-pr12')}/memory/MEMORY.md`, '# Memory\n\n- [PR 12 scope](project_pr12_scope.md) - only the address step changes in this branch\n');
write(`.claude/projects/${slug('code/storefront-pr12')}/memory/project_pr12_scope.md`, '---\nname: PR 12 scope\ndescription: only the address step changes in this branch\nmetadata:\n  type: project\n---\n\nAddress step only.\n');

write('code/api-gateway/CLAUDE.md', `# API gateway\n\nThe public Northwind API. Node 20, Express.\n\n## Commands\n\n\`\`\`bash\nnpm run dev   # http://localhost:7100\nnpm test\n\`\`\`\n\n## Rules\n\n- Every route needs an integration test.\n- Never log request bodies; they can contain card data.\n`);
write('code/api-gateway/.claude/skills/route-tests/SKILL.md', '---\nname: route-tests\ndescription: Use when adding or changing an API route. Covers the integration test every route needs and the fixtures to reuse.\n---\n\n# Route tests\n\n- One integration test per route, happy path and one failure.\n- Reuse the fixtures in test/fixtures.\n');
const git = (args) => execFileSync('git', ['-c', 'user.name=Priya Natarajan', '-c', 'user.email=priya@northwind.example', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: path.join(root, 'code/api-gateway'), stdio: 'ignore' });
git(['init', '-q']);
git(['add', '.']);
git(['commit', '-q', '-m', 'Add route-tests skill']);

write('code/mobile-app/AGENTS.md', '# Mobile app\n\nThe delivery driver app. React Native.\n\n- Test on a 390px wide screen.\n- Offline first: every write goes through the sync queue.\n');

const mem = `.claude/projects/${slug('code/storefront')}/memory`;
write(`${mem}/MEMORY.md`, '# Memory\n\n- [Checkout totals](feedback_checkout_totals.md) - totals come from the API, never recalculated in the browser\n- [Staging login](reference_staging_login.md) - staging uses a separate test account\n- [Q3 redesign](project_q3_redesign.md) - redesign of product pages, waiting on final designs\n');
write(`${mem}/feedback_checkout_totals.md`, '---\nname: Checkout totals\ndescription: totals come from the API, never recalculated in the browser\nmetadata:\n  type: feedback\n---\n\nShow the total the API returns.\n');
write(`${mem}/reference_staging_login.md`, '---\nname: Staging login\ndescription: staging uses a separate test account\nmetadata:\n  type: reference\n---\n\nUse the staging test account from the team vault.\n');
write(`${mem}/project_q3_redesign.md`, '---\nname: Q3 redesign\ndescription: redesign of product pages, waiting on final designs\nmetadata:\n  type: project\n---\n\nWaiting on final designs.\n');
age(`${mem}/project_q3_redesign.md`);
age('code/api-gateway/CLAUDE.md');

write('.claude-review/settings.json', JSON.stringify({ permissions: { allow: ['Read', 'Grep', 'Glob'], deny: ['Edit', 'Write', 'Bash(git push*)'] } }, null, 2) + '\n');
link('.claude-review/CLAUDE.md', path.join(realRoot, '.claude/CLAUDE.md'));
link('.claude-review/skills', path.join(realRoot, '.claude/skills'));
fs.mkdirSync(path.join(root, `.claude-review/projects/${slug('code/storefront')}`), { recursive: true });
link(`.claude-review/projects/${slug('code/storefront')}/memory`, path.join(realRoot, mem));

const graphEvent = (kind, langgraph, fields) => `GRAPH ${JSON.stringify({ kind, langgraph, ...fields })}`;
const workflowGraph = graphEvent('graph', 'compiled StateGraph', {
  steps: ['fetch', 'review', 'ticket-questions', 'backend-check', 'api-token', 'backend-support', 'kickoff', 'design', 'setup', 'build', 'verify', 'fix', 'browser-recheck', 'proofs', 'commit-and-pr', 'ship'],
  connections: [['__start__', 'fetch'], ['fetch', 'review'], ['ticket-questions', 'backend-check'], ['api-token', 'backend-check'], ['backend-support', 'backend-check'], ['design', 'setup'], ['setup', 'build'], ['build', 'verify'], ['browser-recheck', 'proofs'], ['proofs', 'commit-and-pr'], ['ship', '__end__']],
  routes: [['review', ['backend-check', 'ticket-questions']], ['backend-check', ['kickoff', 'api-token', 'backend-support']], ['kickoff', ['design', 'setup']], ['verify', ['fix', 'browser-recheck', 'proofs']], ['fix', ['fix', 'browser-recheck', 'proofs']], ['commit-and-pr', ['ship', '__end__']]],
  gates: ['pick-ticket', 'pick-repo', 'ticket-questions', 'api-token', 'backend-support', 'design', 'commit-and-pr'],
  stepLimit: 30,
});
const workflowPhases = [
  { title: 'Fetch', detail: 'read the ticket, pick the repo' },
  { title: 'Review', detail: 'ticket review: AC, gaps, questions, readiness' },
  { title: 'Backend', detail: 'prove each endpoint the ticket needs on dev; gate on missing support or an expired token' },
  { title: 'Kickoff', detail: 'AC checklist, open questions, views to shoot' },
  { title: 'Setup', detail: 'worktree, dev server, before shots' },
  { title: 'Build', detail: 'failing tests first, then the change' },
  { title: 'Verify', detail: 'browser test and reviewer pass side by side' },
  { title: 'Fix', detail: 'fix review findings test first, re-review, loop max 2' },
  { title: 'Proofs', detail: 'after shots, composites, PR screenshots' },
  { title: 'Ship', detail: 'commit-and-pr gate, then commit, push, PR with screenshots, PR channel line' },
];
const emptyState = { ticket: null, repo: null, review: null, clarifications: [], backend: null, kickoff: null, setup: null, build: null, browser: null, testData: [], reviewHistory: [], fixRounds: 0, fixedSomething: false, proofs: null, shipApproved: false, pr: null, path: [] };
function workflowLogs(storyline) {
  let state = { ...emptyState, repo: storyline.repo };
  const logs = [workflowGraph, graphEvent('run-start', 'thread start', { resume: [], state })];
  let count = 0;
  for (const s of storyline.steps) {
    count++;
    logs.push(graphEvent('step-start', 'node start', { step: s.step, count }));
    if (s.branches) {
      logs.push(graphEvent('fan-out', 'Send', { step: s.step, branches: Object.keys(s.branches) }));
      for (const [branch, update] of Object.entries(s.branches)) logs.push(graphEvent('fan-in', 'reducer merge of branch update', { step: s.step, branch, update }));
    }
    if (s.log) logs.push(s.log);
    if (s.resume) logs.push(graphEvent('resume', 'Command(resume=...)', { step: s.step, gate: s.resume.gate, answer: s.resume.answer }));
    if (s.gate) {
      logs.push(graphEvent('gate', 'interrupt', { step: s.step, gate: s.gate.gate, question: s.gate.question, extra: s.gate.extra }));
      return { logs, state };
    }
    logs.push(graphEvent('step-finish', 'node finish (stream mode: updates)', { step: s.step, update: s.update }));
    state = { ...state, ...s.update, reviewHistory: [...state.reviewHistory, ...(s.update.reviewHistory ?? [])], path: [...state.path, s.step] };
    logs.push(graphEvent('state', 'state after super-step (stream mode: values)', { step: s.step, state }));
    if (s.route) logs.push(graphEvent('route', 'conditional edge', { step: s.step, next: s.route }));
    else logs.push(graphEvent('next', 'edge', { step: s.step, next: s.next }));
  }
  logs.push(graphEvent('end', 'END reached', { count }));
  return { logs, state };
}
function writeWorkflowRun(session, run) {
  const { logs, state } = workflowLogs(run.storyline);
  const agents = run.storyline.steps.flatMap(s => s.agents ?? []);
  const summary = {
    runId: run.runId, timestamp: new Date(run.startTime + run.durationMs).toISOString(), taskId: run.taskId, script: '// execute-ticket demo script', scriptPath: path.join(realRoot, '.claude/workflows/execute-ticket.js'),
    args: run.args, result: run.result(state), agentCount: agents.length, logs, durationMs: run.durationMs,
    summary: 'Ticket to PR-ready as a state graph: fetch, ticket review, kickoff, setup, test-first build, browser test and reviewer pass in parallel, fix loop, proofs.',
    workflowName: 'execute-ticket', status: 'completed', startTime: run.startTime, phases: workflowPhases, defaultModel: 'demo-model',
    workflowProgress: workflowPhases.map((p, i) => ({ type: 'workflow_phase', index: i + 1, title: p.title })), totalTokens: run.totalTokens, totalToolCalls: agents.length * 7,
  };
  write(`${session}/workflows/${run.runId}.json`, JSON.stringify(summary, null, 2) + '\n');
  const journal = [{ type: 'launched' }];
  agents.forEach((a, i) => {
    const id = `a${run.runId.slice(-4)}${String(i).padStart(2, '0')}0000000000`;
    journal.push({ type: 'started', key: `v2:${run.runId}-${i}`, agentId: id, label: a.label, phase: a.phase });
    if (a.result !== undefined) journal.push({ type: 'result', key: `v2:${run.runId}-${i}`, agentId: id, result: a.result });
    const metaFile = `${session}/subagents/workflows/${run.runId}/agent-${id}.meta.json`;
    const startedAt = new Date(run.startTime + i * 3 * 60 * 1000);
    write(metaFile, JSON.stringify({ agentType: 'workflow-subagent', description: a.label, workflowPhase: a.phase, spawnDepth: 1 }));
    age(metaFile, startedAt);
    if (a.result !== undefined) {
      const transcript = `${session}/subagents/workflows/${run.runId}/agent-${id}.jsonl`;
      write(transcript, '{"type":"user"}\n');
      age(transcript, new Date(startedAt.getTime() + (90 + i * 25) * 1000));
    }
  });
  write(`${session}/subagents/workflows/${run.runId}/journal.jsonl`, journal.map(j => JSON.stringify(j)).join('\n') + '\n');
}

const workflowSession = `.claude/projects/${slug('code/storefront')}/7c1e9d2a-demo-4b3f-8a6e-northwind0001`;
const ticket42 = { key: 'NW-42', title: 'Group History by day', body: 'The History page is one long list. Group runs by day with a sticky date header so older runs are easier to find.', ac: 'Given more than one day of runs, when I open History, then runs are grouped under Today, Yesterday and dated headers.', designLinks: ['https://design.northwind.example/file/history-groups'], source: 'jira' };
const review42 = { explicitAc: 'Grouping by day with sticky headers.', implied: 'Empty state when there are no runs.', questions: [], readiness: 'ready', readinessWhy: 'AC and design are both present.', reopenRisk: 'low', clean: true, findings: [] };
const kickoff42 = { ac: ['Runs grouped under Today, Yesterday and dated headers', 'Headers stay visible while scrolling', 'Empty state unchanged'], isUi: true, hasDesign: true, blockers: [], questions: [], views: ['History with 3 days of runs', 'History empty'] };
const setup42 = { worktree: path.join(realRoot, 'code/storefront-nw42'), branch: 'nw-42-history-groups', devUrl: 'http://localhost:3000', beforeShots: ['before/history.png', 'before/history-empty.png'] };
const build42 = { testsAdded: ['groupRunsByDay.test.ts', 'HistoryPage.test.tsx'], sawTestsFail: true, testsPass: true, typecheckPass: true, lintNote: 'clean', acCoverage: ['1 covered', '2 covered', '3 covered'] };
const browser42 = { checks: ['History shows Today, Yesterday, 12 Nov headers', 'Headers stick on scroll', 'Empty state unchanged'], issues: [] };
const reviewFindings = { clean: false, findings: ['groupRunsByDay drops runs whose timestamp is midnight exactly'], explicitAc: review42.explicitAc, implied: review42.implied, questions: [], readiness: 'ready', readinessWhy: review42.readinessWhy, reopenRisk: 'low' };
const reviewClean = { ...reviewFindings, clean: true, findings: [] };
const backend42 = { needsBackend: true, gateway: 'ok', needs: [{ method: 'GET', path: '/runs', fields: ['id', 'startedAt'] }], notes: 'GET /runs returns startedAt as ISO; grouping is client side.' };
const pr42 = { url: 'https://github.com/northwind/storefront/pull/88', number: 88, branch: setup42.branch };
const channelLine42 = `NW-42 Group History by day ${pr42.url}`;
writeWorkflowRun(workflowSession, {
  runId: 'wf_nw42done', taskId: 'nw42task', startTime: Date.parse('2026-11-12T14:02:00Z'), durationMs: 41 * 60 * 1000 + 12 * 1000, totalTokens: 412380,
  args: { ticket: 'https://issues.northwind.example/browse/NW-42', repo: path.join(realRoot, 'code/storefront'), devUrl: 'http://localhost:3000', devCommand: 'npm run dev', resume: [{ gate: 'commit-and-pr', answer: 'ship' }] },
  result: s => ({ status: 'done', key: 'NW-42', title: ticket42.title, repo: s.repo, worktree: setup42.worktree, branch: setup42.branch, ticket: { key: 'NW-42', title: ticket42.title, url: 'https://issues.northwind.example/browse/NW-42', creator: 'Priya Natarajan' }, backend: backend42, ac: build42.acCoverage, tests: { added: build42.testsAdded, sawFail: true, pass: true, typecheck: true }, browser: browser42.checks, review: { clean: true, open: [], fixRounds: 1 }, proofs: s.proofs, pr: pr42, path: s.path, next: 'PR open', delivery: { kind: 'pr', to: null, channel: 'pr-channel', ticketUrl: 'https://issues.northwind.example/browse/NW-42', text: null, draftCheck: { pass: true, scores: { length: 10, tone: 9 }, failures: [], rounds: 1 }, prUrl: pr42.url, channelLine: channelLine42, nextStep: 'Post the PR channel line, then wait for review.' } }),
  storyline: {
    repo: path.join(realRoot, 'code/storefront'),
    steps: [
      { step: 'fetch', update: { ticket: ticket42, repo: path.join(realRoot, 'code/storefront') }, next: 'review', log: `NW-42: ${ticket42.title} -> code/storefront`, agents: [{ label: 'fetch (jira)', phase: 'Fetch', result: { ...ticket42, repoGuess: 'storefront', candidates: [] } }] },
      { step: 'review', update: { review: review42 }, route: 'backend-check', log: 'Ticket review: ready (0 questions)', agents: [{ label: 'ticket review', phase: 'Review', result: review42 }] },
      { step: 'backend-check', update: { backend: backend42, backendAttempts: 1 }, route: 'kickoff', log: 'Backend check: 1 need, all proven on dev', agents: [{ label: 'backend check (attempt 1)', phase: 'Backend', result: backend42 }] },
      { step: 'kickoff', update: { kickoff: kickoff42 }, route: 'setup', log: '3 acceptance criteria, 2 views to shoot', agents: [{ label: 'kickoff', phase: 'Kickoff', result: kickoff42 }] },
      { step: 'setup', update: { setup: setup42 }, next: 'build', agents: [{ label: 'worktree + before shots', phase: 'Setup', result: setup42 }] },
      { step: 'build', update: { build: build42 }, next: 'verify', agents: [{ label: 'build test-first', phase: 'Build', result: build42 }] },
      { step: 'verify', branches: { review: { review: reviewFindings, reviewHistory: ['round 0'] }, browser: { browser: browser42 } }, update: { review: reviewFindings, reviewHistory: ['round 0'], browser: browser42 }, route: 'fix', agents: [{ label: 'reviewer pass', phase: 'Verify', result: reviewFindings }, { label: 'browser test', phase: 'Verify', result: browser42 }] },
      { step: 'fix', update: { review: reviewClean, reviewHistory: ['round 1: 1 finding fixed'], fixRounds: 1, fixedSomething: true }, route: 'browser-recheck', agents: [{ label: 'fix round 1', phase: 'Fix', result: { fixed: ['midnight boundary'] } }, { label: 're-review 1', phase: 'Fix', result: reviewClean }] },
      { step: 'browser-recheck', update: { browser: browser42 }, next: 'proofs', agents: [{ label: 'browser re-check', phase: 'Fix', result: browser42 }] },
      { step: 'proofs', update: { proofs: { composites: ['proof/NW-42/history.png'], prShots: ['proof/NW-42/pr/history.png'] } }, next: 'commit-and-pr', agents: [{ label: 'proofs', phase: 'Proofs', result: { composites: 1, prShots: 1 } }] },
      { step: 'commit-and-pr', update: { shipApproved: true }, route: 'ship', resume: { gate: 'commit-and-pr', answer: 'ship' }, log: 'commit-and-pr answered: ship' },
      { step: 'ship', update: { pr: pr42 }, next: '__end__', log: `PR open: ${pr42.url}`, agents: [{ label: 'commit, push, PR', phase: 'Ship', result: pr42 }] },
    ],
  },
});
const ticket57 = { key: 'NW-57', title: 'Make History easier to work with', body: 'History gets long and it is hard to find older runs. It would be nice to make it easier to work with, maybe grouping things.', ac: '', designLinks: [], source: 'jira' };
const review57 = { explicitAc: 'None. The acceptance criteria section is empty.', implied: 'Grouping runs is only a suggestion; the grouping key is undefined.', questions: ['What should History be grouped by: date, request name, or status?', 'Should older groups be collapsed by default?', 'Is there a design, or should sibling pages set the pattern?'], readiness: 'needs-clarification', readinessWhy: 'No acceptance criteria and no design, so there is nothing concrete to build or verify against.', reopenRisk: 'high', clean: false, findings: [] };
const message57 = 'Hi Priya, quick check on NW-57 before I build it. What should History be grouped by: date, request name, or status? Should older groups start collapsed? And is there a design, or should I follow the sibling pages?';
const question57 = `Ticket NW-57 is needs-clarification: ${review57.readinessWhy}\nQuestions:\n${review57.questions.map(q => `- ${q}`).join('\n')}\nAnswer with the clarifications to build with, or 'proceed' to build the literal ticket.`;
writeWorkflowRun(workflowSession, {
  runId: 'wf_nw57wait', taskId: 'nw57task', startTime: Date.parse('2026-11-14T09:30:00Z'), durationMs: 31 * 1000, totalTokens: 80410,
  args: { ticket: 'https://issues.northwind.example/browse/NW-57', repo: path.join(realRoot, 'code/storefront') },
  result: s => ({ status: 'waiting', gate: 'ticket-questions', question: question57, options: { readiness: 'needs-clarification', questions: review57.questions }, resumeWith: "Rerun with resumeFromRunId and args.resume = { gate: 'ticket-questions', answer: <your answer> } (keep earlier answers in a list)", path: s.path, ticket: { key: ticket57.key, title: ticket57.title, url: 'https://issues.northwind.example/browse/NW-57', creator: 'Priya Natarajan' }, review: review57, delivery: { kind: 'message', to: { name: 'Priya Natarajan', handle: 'priya' }, channel: 'ticket', ticketUrl: 'https://issues.northwind.example/browse/NW-57', text: message57, draftCheck: { pass: true, scores: { length: 9, tone: 10, clarity: 9 }, failures: [], rounds: 2 }, prUrl: null, channelLine: null, nextStep: 'Post the questions on NW-57, then resume with the answers.' } }),
  storyline: {
    repo: path.join(realRoot, 'code/storefront'),
    steps: [
      { step: 'fetch', update: { ticket: ticket57, repo: path.join(realRoot, 'code/storefront') }, next: 'review', log: `NW-57: ${ticket57.title} -> code/storefront`, agents: [{ label: 'fetch (jira)', phase: 'Fetch', result: { ...ticket57, repoGuess: 'storefront', candidates: [] } }] },
      { step: 'review', update: { review: review57 }, route: 'ticket-questions', log: 'Ticket review: needs-clarification (3 questions)', agents: [{ label: 'ticket review', phase: 'Review', result: review57 }] },
      { step: 'ticket-questions', gate: { gate: 'ticket-questions', question: question57, extra: { readiness: 'needs-clarification', questions: review57.questions } } },
    ],
  },
});
const ticket48 = { key: 'NW-48', title: 'Show unit status on the Fleet page', body: 'Each fleet row should show the latest unit status with a colored dot.', ac: 'Given a unit with a status, when I open Fleet, then its row shows the status and a matching dot.', designLinks: ['https://design.northwind.example/file/fleet-status'], source: 'jira' };
const review48 = { explicitAc: 'Status text and dot per fleet row.', implied: 'Unknown status renders as grey.', questions: [], readiness: 'ready', readinessWhy: 'AC and design are present.', reopenRisk: 'low', clean: true, findings: [] };
const backend48 = { needsBackend: true, gateway: 'expired', needs: [{ method: 'GET', path: '/units', fields: ['id', 'status'] }], notes: 'The API gateway returned 401 before any endpoint was checked.' };
const question48 = 'Hard stop: the API gateway token has expired (401), so the check stopped. Refresh the saved token in the API gateway panel at 127.0.0.1:4545. Then resume: the run reruns the backend check from the start.';
writeWorkflowRun(workflowSession, {
  runId: 'wf_nw48token', taskId: 'nw48task', startTime: Date.parse('2026-11-13T16:45:00Z'), durationMs: 2 * 60 * 1000 + 8 * 1000, totalTokens: 96210,
  args: { ticket: 'https://issues.northwind.example/browse/NW-48', repo: path.join(realRoot, 'code/storefront') },
  result: s => ({ status: 'waiting', gate: 'api-token', question: question48, options: { gateway: 'expired', tokenPanel: '127.0.0.1:4545' }, resumeWith: "Rerun with resumeFromRunId and args.resume = { gate: 'api-token', answer: <your answer> } (keep earlier answers in a list)", path: s.path, ticket: { key: ticket48.key, title: ticket48.title, url: 'https://issues.northwind.example/browse/NW-48', creator: 'Sam Ortega' }, review: review48, backend: backend48, delivery: { kind: 'action', to: null, channel: null, ticketUrl: 'https://issues.northwind.example/browse/NW-48', text: null, draftCheck: null, prUrl: null, channelLine: null, nextStep: 'Refresh the API gateway token, then answer "refreshed" to resume. The backend check reruns from the start.' } }),
  storyline: {
    repo: path.join(realRoot, 'code/storefront'),
    steps: [
      { step: 'fetch', update: { ticket: ticket48, repo: path.join(realRoot, 'code/storefront') }, next: 'review', log: `NW-48: ${ticket48.title} -> code/storefront`, agents: [{ label: 'fetch (jira)', phase: 'Fetch', result: { ...ticket48, repoGuess: 'storefront', candidates: [] } }] },
      { step: 'review', update: { review: review48 }, route: 'backend-check', log: 'Ticket review: ready (0 questions)', agents: [{ label: 'ticket review', phase: 'Review', result: review48 }] },
      { step: 'backend-check', update: { backend: backend48, backendAttempts: 1 }, route: 'api-token', log: 'Backend check: token expired', agents: [{ label: 'backend check (attempt 1)', phase: 'Backend', result: backend48 }] },
      { step: 'api-token', gate: { gate: 'api-token', question: question48, extra: { gateway: 'expired', tokenPanel: '127.0.0.1:4545' } } },
    ],
  },
});
const daysAgo = (n, hour) => new Date(Date.now() - n * 86400000).toISOString().replace(/T.*/, `T${String(hour).padStart(2, '0')}:00:00.000Z`);
let usageSeq = 0;
const loadedSkill = (skill, at) => ({ type: 'assistant', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Loading the skill.' }, { type: 'tool_use', id: `toolu_demo${String(usageSeq++).padStart(4, '0')}`, name: 'Skill', input: { skill, args: '' } }] } });
const typedSkill = (name, at) => ({ type: 'user', uuid: `u-demo-${String(usageSeq++).padStart(4, '0')}`, timestamp: at, message: { role: 'user', content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args></command-args>` } });
const transcript = (rel, lines) => write(rel, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
const storefrontProject = `.claude/projects/${slug('code/storefront')}`;
transcript(`${storefrontProject}/8d2f4c1b-demo-4e7a-9b3c-northwind0002.jsonl`, [
  loadedSkill('browser-testing', daysAgo(29, 9)), loadedSkill('writing-prs', daysAgo(29, 11)),
  loadedSkill('browser-testing', daysAgo(24, 10)), loadedSkill('investigating-bugs', daysAgo(24, 14)),
  typedSkill('writing-prs', daysAgo(22, 16)), loadedSkill('browser-testing', daysAgo(22, 16)),
  loadedSkill('storybook:story-writer', daysAgo(18, 10)), loadedSkill('browser-testing', daysAgo(18, 10)),
  loadedSkill('browser-testing', daysAgo(12, 9)), loadedSkill('browser-testing', daysAgo(12, 15)), typedSkill('writing-prs', daysAgo(12, 17)),
  loadedSkill('investigating-bugs', daysAgo(8, 9)), loadedSkill('browser-testing', daysAgo(8, 10)),
  loadedSkill('anthropic-skills:release-notes', daysAgo(5, 11)), typedSkill('release-notes', daysAgo(5, 11)),
  loadedSkill('browser-testing', daysAgo(2, 9)), loadedSkill('browser-testing', daysAgo(2, 13)), loadedSkill('writing-prs', daysAgo(2, 15)),
  loadedSkill('browser-testing', daysAgo(0, 9)), typedSkill('writing-prs', daysAgo(0, 10)),
]);
transcript(`${storefrontProject}/8d2f4c1b-demo-4e7a-9b3c-northwind0002/subagents/agent-demo01.jsonl`, [
  loadedSkill('browser-testing', daysAgo(1, 12)), loadedSkill('storybook:story-writer', daysAgo(1, 12)),
]);
transcript(`${storefrontProject}/9e3a5d2c-demo-4f8b-ac4d-northwind0003.jsonl`, [
  typedSkill('checkout-flow', daysAgo(47, 10)), loadedSkill('browser-testing', daysAgo(47, 10)), loadedSkill('writing-prs', daysAgo(46, 15)),
  typedSkill('clear', daysAgo(46, 15)),
]);
transcript(`.claude/projects/${slug('code/api-gateway')}/a1b2c3d4-demo-4a5b-8c9d-northwind0004.jsonl`, [
  loadedSkill('route-tests', daysAgo(35, 9)), loadedSkill('writing-prs', daysAgo(35, 12)),
]);

const liveRun = `${workflowSession}/subagents/workflows/wf_nw61live`;
write(`${liveRun}/agent-a61live000000000.meta.json`, JSON.stringify({ agentType: 'workflow-subagent', description: 'fetch (jira)', workflowPhase: 'Fetch', spawnDepth: 1 }));
write(`${liveRun}/agent-a61live000000000.jsonl`, '{"type":"user"}\n');
write(`${liveRun}/agent-a61live000000001.meta.json`, JSON.stringify({ agentType: 'workflow-subagent', description: 'ticket review', workflowPhase: 'Review', spawnDepth: 1 }));
write(`${liveRun}/journal.jsonl`, [
  { type: 'launched' },
  { type: 'started', key: 'v2:live-0', agentId: 'a61live000000000', label: 'fetch (jira)', phase: 'Fetch' },
  { type: 'result', key: 'v2:live-0', agentId: 'a61live000000000', result: { key: 'NW-61', title: 'Export History as CSV', body: 'Add an export button.', ac: 'Given runs, when I click Export, then a CSV downloads.', designLinks: [], repoGuess: 'storefront', candidates: [] } },
  { type: 'started', key: 'v2:live-1', agentId: 'a61live000000001', label: 'ticket review', phase: 'Review' },
].map(j => JSON.stringify(j)).join('\n') + '\n');

console.log(root);
