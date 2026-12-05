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

const skill = (name, description, body) => write(`.claude/skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`);
skill('browser-testing', 'Use whenever testing anything a user can see in the storefront or mobile app. Covers the dev server, light and dark mode, phone width and what counts as a real repro.',
  '# Browser testing\n\n- Dev server on port 3000.\n- Check light mode, dark mode, desktop and 390px.\n- Say what was faked (stubbed responses, injected state).');
skill('writing-prs', 'Use when writing a commit message, PR description or review reply. Covers tone, length and the pre-commit cleanup.',
  '# Writing PRs\n\n- Review the full diff first.\n- Run the `browser-testing` skill on anything visual before asking to commit.\n- Strip comments and console logs you added.\n- Plain prose, a few short paragraphs.\n- Check the description with `~/notes-tools/lint_notes.py --type pr draft.txt`, then post it with `~/notes-tools/publish_notes.sh`.');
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
write('.claude/skills/synced/4f1c2e7a-demo_9b8d6c5e-demo/release-notes/SKILL.md', '---\nname: release-notes\ndescription: Use when drafting release notes or a changelog entry for a Northwind deploy. Covers tone and what to leave out.\n---\n\n# Release notes\n\n- One line per user-visible change.\n- Link the PR, not the ticket.\n');

const pluginRoot = '.claude/plugins/cache/northwind-tools/storybook/1.4.0';
write(`${pluginRoot}/skills/story-writer/SKILL.md`, '---\nname: story-writer\ndescription: Use when adding or updating a Storybook story for a storefront component. Covers args, controls and the docs tab.\n---\n\n# Story writer\n\n- One story per visual state.\n- Check the story with /browser-testing before opening a PR.\n');
write(`${pluginRoot}/skills/visual-diff/SKILL.md`, '---\nname: visual-diff\ndescription: Use to compare screenshots of a component before and after a change and report what moved.\n---\n\n# Visual diff\n\n- Same viewport, same data, same theme.\n');
write('.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'storybook@northwind-tools': [{ scope: 'user', installPath: path.join(realRoot, pluginRoot), version: '1.4.0' }] } }, null, 2) + '\n');

write('.claude/agents/pr-reviewer.md', '---\nname: pr-reviewer\ndescription: Reviews a Northwind pull request for correctness and test coverage. Use after the diff is ready.\ntools: Read, Grep, Glob, Bash\nskills:\n  - writing-prs\n---\n\nYou review pull requests for the Northwind team.\n\n1. Read the full diff.\n2. Check every route has an integration test.\n3. Report findings as a short list, worst first.\n');
write('.claude/commands/standup.md', 'Write my standup for today from the commits of the last 24 hours: what shipped, what is in progress, what is blocked. Three short lines, no preamble.\n');

write('.cursor/rules/ask-before-committing.mdc', '---\ndescription: Ask before any git commit\nalwaysApply: true\n---\n\nNever commit or push without asking first.\n');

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
npm test           # unit tests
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
fs.mkdirSync(path.join(root, 'code/storefront/.cursor'), { recursive: true });
fs.mkdirSync(path.join(root, 'code/storefront/.git/worktrees/storefront-pr12'), { recursive: true });
write('code/storefront-pr12/.git', `gitdir: ${path.join(realRoot, 'code/storefront/.git/worktrees/storefront-pr12')}\n`);
write('code/storefront-pr12/CLAUDE.md', storefront);
write('code/storefront-pr12/.claude/rules/style.md', '# Code style\n\n- Few comments. Explain why, never what.\n- Prefer a clear name over a comment.\n');
write('code/storefront-pr12/.claude/skills/checkout-flow/SKILL.md', '---\nname: checkout-flow\ndescription: Use when changing any checkout step. Covers the order of steps, what each one validates and the tests to run.\n---\n\n# Checkout flow\n\n1. Cart, address, payment, review, done. Never reorder.\n2. Run the checkout e2e suite with /browser-testing.\n');
write(`.claude/projects/${slug('code/storefront-pr12')}/memory/MEMORY.md`, '# Memory\n\n- [PR 12 scope](project_pr12_scope.md) - only the address step changes in this branch\n');
write(`.claude/projects/${slug('code/storefront-pr12')}/memory/project_pr12_scope.md`, '---\nname: PR 12 scope\ndescription: only the address step changes in this branch\nmetadata:\n  type: project\n---\n\nAddress step only.\n');

write('code/api-gateway/CLAUDE.md', `# API gateway\n\nThe public Northwind API. Node 20, Express.\n\n## Commands\n\n\`\`\`bash\nnpm run dev   # http://localhost:7100\nnpm test\n\`\`\`\n\n## Rules\n\n- Every route needs an integration test.\n- Never log request bodies; they can contain card data.\n`);
fs.mkdirSync(path.join(root, 'code/api-gateway/.cursor'), { recursive: true });
write('code/api-gateway/.claude/skills/route-tests/SKILL.md', '---\nname: route-tests\ndescription: Use when adding or changing an API route. Covers the integration test every route needs and the fixtures to reuse.\n---\n\n# Route tests\n\n- One integration test per route, happy path and one failure.\n- Reuse the fixtures in test/fixtures.\n');
const git = (args) => execFileSync('git', ['-c', 'user.name=Priya Natarajan', '-c', 'user.email=priya@northwind.example', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: path.join(root, 'code/api-gateway'), stdio: 'ignore' });
git(['init', '-q']);
git(['add', '.']);
git(['commit', '-q', '-m', 'Add route-tests skill']);

write('code/mobile-app/AGENTS.md', '# Mobile app\n\nThe delivery driver app. React Native.\n\n- Test on a 390px wide screen.\n- Offline first: every write goes through the sync queue.\n');
write('code/mobile-app/.cursor/rules/offline.mdc', '---\ndescription: Offline sync rules\nglobs: src/sync/**/*.ts\nalwaysApply: false\n---\n\n- Writes go through the sync queue, never straight to the API.\n');
write('code/mobile-app/.cursor/rules/legacy-notes.md', '# Old notes\n\nThis file has the wrong extension, so Cursor ignores it.\n');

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

console.log(root);
