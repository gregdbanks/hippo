import type { ConfigFile, Inventory } from './types';
import type { HookRow } from './layers';

export type PortableStatus = 'portable' | 'translate' | 'toolOnly';

export type PortableId =
  | 'agentsMd'
  | 'skills'
  | 'mcp'
  | 'claudeMd'
  | 'rules'
  | 'hooks'
  | 'settings'
  | 'subagents'
  | 'commands'
  | 'plugins'
  | 'memory'
  | 'workflows'
  | 'outputStyles';

export interface PortableRow {
  id: PortableId;
  title: string;
  status: PortableStatus;
  how: string;
  example: string;
}

export interface PortableCount {
  count: number;
  paths: string[];
}

export const STATUS_LABEL: Record<PortableStatus, string> = {
  portable: 'Works elsewhere',
  translate: 'Needs translating',
  toolOnly: 'Claude only',
};

export const PORTABLE_ROWS: PortableRow[] = [
  { id: 'agentsMd', title: 'AGENTS.md', status: 'portable', how: 'An open format most coding agents read as project instructions. Copy as is.', example: 'Codex reads ~/.codex/AGENTS.md globally and stacks project AGENTS.md files from the repo root down.' },
  { id: 'skills', title: 'Skills', status: 'portable', how: 'The Agent Skills standard: a folder with a SKILL.md that has a name and description. Copy the folders to wherever the agent loads skills.', example: 'Codex loads ~/.agents/skills and a repo\'s .agents/skills.' },
  { id: 'mcp', title: 'MCP servers', status: 'translate', how: 'The servers are an open standard and run anywhere. Only the config moves: same command, args and env in the new tool\'s MCP settings.', example: 'Codex: a [mcp_servers.<name>] table in ~/.codex/config.toml, or `codex mcp add`.' },
  { id: 'claudeMd', title: 'CLAUDE.md', status: 'translate', how: 'Same idea as AGENTS.md under a Claude name. Move the content into an AGENTS.md next to it and keep only Claude-specific lines behind.', example: 'Rename it, or copy its text into the AGENTS.md in the same folder.' },
  { id: 'rules', title: 'Rules', status: 'translate', how: 'Fold each rule into the AGENTS.md of the folder it applies to. Path scoping turns into folder scoping.', example: 'A rule for TypeScript pages goes in the frontend folder\'s AGENTS.md.' },
  { id: 'hooks', title: 'Hooks', status: 'translate', how: 'Most agents have lifecycle hooks with similar events, in their own file format. Rewrite each command against the new events.', example: 'Codex has hooks.json with PreToolUse, PostToolUse, Stop and more.' },
  { id: 'settings', title: 'Settings and permissions', status: 'translate', how: 'Allow and deny lists, model and options map to the new tool\'s approval and sandbox settings. Expect a looser match.', example: 'Codex uses approval_policy and sandbox_mode in config.toml.' },
  { id: 'subagents', title: 'Subagents', status: 'translate', how: 'Keep the name, description and prompt; the file format changes.', example: 'Codex custom agents are TOML files in ~/.codex/agents with developer_instructions.' },
  { id: 'commands', title: 'Commands', status: 'translate', how: 'Turn each command into a skill, which travels further.', example: 'A /deploy command becomes a deploy skill.' },
  { id: 'plugins', title: 'Plugins', status: 'translate', how: 'Unpack them: the skills and MCP servers inside carry over one by one.', example: 'Copy a plugin\'s skills folder and add its MCP servers.' },
  { id: 'memory', title: 'Memory', status: 'toolOnly', how: 'Claude\'s own notes. Move anything worth keeping into AGENTS.md or a skill before switching.', example: 'A "the admin app is desktop only" memory becomes a line in that repo\'s AGENTS.md.' },
  { id: 'workflows', title: 'Workflows', status: 'toolOnly', how: 'Scripts for Claude Code\'s workflow runner. Keep the steps as a skill or a plain checklist instead.', example: 'A ticket-to-PR workflow becomes a skill that lists the same steps.' },
  { id: 'outputStyles', title: 'Output styles', status: 'toolOnly', how: 'Copy the tone and format guidance into AGENTS.md.', example: 'A "concise" style becomes a few lines under a Communication heading.' },
];

const rel = (home: string, path: string) => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);

function everyFile(inv: Inventory): ConfigFile[] {
  const seen = new Map<string, ConfigFile>();
  [...inv.claudeGlobal, ...inv.projects.flatMap(p => p.files)].forEach(f => seen.set(f.path, f));
  return [...seen.values()];
}

const isPluginFile = (f: ConfigFile) => f.path.includes('/.claude/plugins/');

export function portableCounts(inv: Inventory, hooks: HookRow[]): Record<PortableId, PortableCount> {
  const files = everyFile(inv);
  const pick = (test: (f: ConfigFile) => boolean): PortableCount => {
    const paths = files.filter(test).map(f => rel(inv.home, f.path));
    return { count: paths.length, paths };
  };
  const ofKind = (...kinds: ConfigFile['kind'][]) => (f: ConfigFile) => kinds.includes(f.kind) && !isPluginFile(f);
  const mcp = pick(ofKind('mcp'));
  const hookFiles = [...new Set(hooks.map(h => rel(inv.home, h.from)))];
  return {
    agentsMd: pick(f => f.name === 'AGENTS.md'),
    claudeMd: pick(f => f.kind === 'instructions' && f.name !== 'AGENTS.md'),
    skills: pick(ofKind('skill')),
    mcp: inv.hasUserMcpConfig ? { count: mcp.count + 1, paths: [...mcp.paths, '~/.claude.json'] } : mcp,
    rules: pick(ofKind('rule')),
    hooks: { count: hooks.length, paths: hookFiles },
    settings: pick(ofKind('settings')),
    subagents: pick(ofKind('agent')),
    commands: pick(ofKind('command')),
    plugins: { count: inv.plugins.length, paths: inv.plugins.length ? ['~/.claude/plugins'] : [] },
    memory: pick(ofKind('memory', 'memoryIndex')),
    workflows: pick(ofKind('workflow')),
    outputStyles: pick(ofKind('outputStyle')),
  };
}

const PROMPT_LINE: Record<PortableId, string> = {
  agentsMd: 'AGENTS.md files: read them as my instructions, global and per project.',
  claudeMd: 'CLAUDE.md files: copy their content into an AGENTS.md in the same folder (or my global instructions file) and leave out lines about Claude-only features.',
  skills: 'Skills (each folder has a SKILL.md): install every folder where you read skills.',
  mcp: 'MCP server config: add each server to your MCP config with the same command, args, env and URL.',
  rules: 'Rules: fold each into the instructions file of the folder it applies to.',
  hooks: 'Hooks (the "hooks" block in these settings files): recreate the ones you have an equivalent event for.',
  settings: 'Settings: map the permission allow and deny lists to your approval and sandbox settings.',
  subagents: 'Subagents: recreate each with the same name, description and prompt if you support custom agents.',
  commands: 'Commands: turn each into a skill.',
  plugins: 'Plugins: install the skills and MCP servers inside each one.',
  memory: 'Memory notes: read them and propose lines for my instructions file. Don\'t copy them as is.',
  workflows: 'Workflows: list them as not carried over, with one line on what each did.',
  outputStyles: 'Output styles: add their tone and format guidance to my instructions file.',
};

const MAX_PATHS = 12;

export function setupPrompt(counts: Record<PortableId, PortableCount>): string {
  const sections = PORTABLE_ROWS.filter(r => counts[r.id].count > 0).map(r => {
    const { count, paths } = counts[r.id];
    const shown = paths.slice(0, MAX_PATHS).map(p => `  - ${p}`);
    const more = paths.length > MAX_PATHS ? [`  - and ${paths.length - MAX_PATHS} more in the same folders`] : [];
    return [`${r.title} (${count}). ${PROMPT_LINE[r.id]}`, ...shown, ...more].join('\n');
  });
  return [
    'I\'m moving my coding agent setup to you from Claude Code. Below is everything I have. For each part, put it where you read that kind of thing, translate what you have an equivalent for, and skip what you don\'t.',
    '',
    ...sections.flatMap(s => [s, '']),
    'Don\'t change or delete the original files; work on copies. When you\'re done, show me what you set up and where, what you translated and how, and what you skipped and why.',
  ].join('\n');
}
