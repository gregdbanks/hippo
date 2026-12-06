import type { ConfigFile, Inventory } from './types';
import type { HookRow } from './layers';
import type { IconName } from './configmap';
import { skillOrigin } from './configmap';
import { displayPath, editorLink } from './format';

export type ConceptId =
  | 'claudeMd'
  | 'agentsMd'
  | 'rules'
  | 'settings'
  | 'skills'
  | 'subagents'
  | 'commands'
  | 'hooks'
  | 'memory'
  | 'outputStyles'
  | 'plugins'
  | 'mcp'
  | 'workflows'
  | 'agentTeams';

export type LayerId = 'settings' | 'instructions' | 'capabilities' | 'workers' | 'orchestration';

export type Placement = LayerId | 'packaging';

export interface Layer {
  id: LayerId;
  order: number;
  title: string;
  meaning: string;
  whoWins: string | null;
}

export interface Packaging {
  id: 'packaging';
  title: string;
  meaning: string;
}

export type Decider = 'you' | 'claude' | 'claudeCode';

export const DECIDER_LABEL: Record<Decider, string> = {
  you: 'You decide',
  claude: 'Claude decides',
  claudeCode: 'Claude Code enforces',
};

export interface LangChainEquivalent {
  name: string | null;
  note: string;
}

export interface Concept {
  id: ConceptId;
  title: string;
  icon: IconName;
  what: string;
  where: string[];
  when: string;
  who: Decider;
  whoNote: string;
  layer: Placement;
  primary: ConceptId | null;
  secondaryLabel: string;
  uses: ConceptId[];
  usesLabel: string;
  fits: string | null;
  langchain: LangChainEquivalent;
}

export interface TalkingPoints {
  title: string;
  points: string[];
}

export interface CourseLink {
  label: string;
  href: string;
  note: string;
}

export interface Example {
  label: string;
  to: string | null;
}

export interface OnThisMac {
  count: number;
  examples: Example[];
  note?: string;
}

export interface Explainer {
  title: string;
  points: string[];
  link: { label: string; to: string } | null;
}

export const CONCEPTS: Concept[] = [
  {
    id: 'settings',
    title: 'Settings',
    icon: 'sliders',
    what: 'Permissions, hooks, enabled plugins, env vars and the model. JSON, not prose: Claude never sees it as text.',
    where: ['~/.claude/settings.json (user)', '<project>/.claude/settings.json (shared)', '<project>/.claude/settings.local.json (this machine)', 'managed settings from your organization'],
    when: 'At launch. Precedence: managed, then CLI flags, then local, project, user.',
    who: 'claudeCode',
    whoNote: 'Claude Code applies it. A denied permission stays denied whatever the prompt says.',
    layer: 'settings',
    primary: null,
    secondaryLabel: '',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: null, note: 'You pick the tools= list yourself and gate risky ones with HumanInTheLoopMiddleware (interrupt_on), which pauses the run like a permission prompt.' },
  },
  {
    id: 'hooks',
    title: 'Hooks',
    icon: 'cog',
    what: 'Shell commands Claude Code runs when something happens: before or after a tool call, on a notification, when Claude stops, at session start. The one thing that is enforced, not suggested.',
    where: ['settings.json (user, project or local)', '<plugin>/hooks/hooks.json', 'frontmatter of a skill or agent'],
    when: 'On the event they are registered for: PreToolUse, PostToolUse, Notification, Stop, SessionStart and others.',
    who: 'claudeCode',
    whoNote: 'Claude Code runs them. Claude cannot skip one.',
    layer: 'settings',
    primary: null,
    secondaryLabel: '',
    uses: ['settings'],
    usesLabel: 'Uses',
    fits: 'Applies to every layer above: a hook fires whether the tool call came from you, a skill, a subagent or a workflow.',
    langchain: { name: 'Middleware (before_model, after_model, wrap_model_call, wrap_tool_call)', note: 'Python you write around each model and tool call, not shell commands from a JSON file.' },
  },
  {
    id: 'claudeMd',
    title: 'CLAUDE.md',
    icon: 'scroll',
    what: 'Standing instructions Claude reads before doing anything. CLAUDE.local.md is a private, per-machine addition, and @path imports pull in other files, up to 4 hops deep.',
    where: ['~/.claude/CLAUDE.md', '<project>/CLAUDE.md, or .claude/CLAUDE.md', '<project>/CLAUDE.local.md (not in git)'],
    when: 'At launch, for the folder you start in and every folder above it. One in a subfolder loads when Claude works on files there.',
    who: 'you',
    whoNote: 'You write it. Claude follows it as guidance; nothing enforces it.',
    layer: 'instructions',
    primary: null,
    secondaryLabel: '',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: 'system_prompt passed to create_agent', note: 'One static string for the whole agent; no folder chain, no @path imports.' },
  },
  {
    id: 'agentsMd',
    title: 'AGENTS.md',
    icon: 'scroll',
    what: 'The cross-tool instructions file that Cursor and other agents read. Claude Code reads it only when no CLAUDE.md applies.',
    where: ['<project>/AGENTS.md'],
    when: 'At launch, only if there is no CLAUDE.md for that folder.',
    who: 'you',
    whoNote: 'You write it. Hippo can make it a link to CLAUDE.md so both tools read one file.',
    layer: 'instructions',
    primary: 'claudeMd',
    secondaryLabel: 'Fallback when there is no CLAUDE.md',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: null, note: 'Also just system_prompt. There is no cross-tool instructions file to fall back to.' },
  },
  {
    id: 'rules',
    title: 'Rules',
    icon: 'list',
    what: 'Smaller instruction files, one topic each, so CLAUDE.md stays short.',
    where: ['~/.claude/rules/*.md', '<project>/.claude/rules/*.md'],
    when: 'At launch when there is no paths: frontmatter. With paths:, only when Claude reads or edits a matching file.',
    who: 'you',
    whoNote: 'You write them. Guidance, like CLAUDE.md.',
    layer: 'instructions',
    primary: null,
    secondaryLabel: '',
    uses: [],
    usesLabel: 'Uses',
    fits: 'Part of Instructions, next to CLAUDE.md. With paths: frontmatter a rule is scoped to matching files.',
    langchain: { name: '@dynamic_prompt middleware', note: 'Code that builds the system prompt per request from state or context, instead of files scoped by paths:.' },
  },
  {
    id: 'memory',
    title: 'Memory',
    icon: 'brain',
    what: 'Notes Claude writes for itself across sessions: feedback, project facts, preferences. MEMORY.md is the index; topic files hold the detail.',
    where: ['~/.claude/projects/<project>/memory/MEMORY.md', '~/.claude/projects/<project>/memory/<topic>.md'],
    when: 'The first 200 lines (25KB) of MEMORY.md at launch. Topic files when Claude decides one is relevant.',
    who: 'claude',
    whoNote: 'Claude writes and reads it. You can edit it, and Hippo keeps the index in step.',
    layer: 'instructions',
    primary: null,
    secondaryLabel: '',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: 'Long-term memory store (store= on create_agent)', note: 'Your tools read and write it through runtime.store; nothing writes notes on its own. The conversation itself is short-term memory: a checkpointer keyed by thread_id.' },
  },
  {
    id: 'outputStyles',
    title: 'Output styles',
    icon: 'palette',
    what: 'Changes how Claude responds, for example more explaining or terser answers, without changing what it can do.',
    where: ['~/.claude/output-styles/<name>.md', '<project>/.claude/output-styles/<name>.md'],
    when: 'Read at startup. Only the style selected in settings is active.',
    who: 'you',
    whoNote: 'You pick one in settings.',
    layer: 'instructions',
    primary: null,
    secondaryLabel: '',
    uses: ['settings'],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: null, note: 'Tone lives in system_prompt. For a fixed shape of answer there is response_format (structured output).' },
  },
  {
    id: 'skills',
    title: 'Skills',
    icon: 'zap',
    what: 'A how-to for one kind of task. Only the name and description sit in context; the full body loads when it is used, and Claude follows it in the current conversation.',
    where: ['~/.claude/skills/<name>/SKILL.md', '<project>/.claude/skills/<name>/SKILL.md', 'skills inside plugins'],
    when: 'Name and description at launch. The body when Claude matches the description or you type /name.',
    who: 'claude',
    whoNote: 'Claude decides when the description fits. You can force it with /name. With context: fork it runs as a subagent instead.',
    layer: 'capabilities',
    primary: null,
    secondaryLabel: '',
    uses: ['subagents'],
    usesLabel: 'Forks into',
    fits: null,
    langchain: { name: 'Skills pattern: a load_skill tool that returns a prompt on demand', note: 'You write the loader and list the skills in the system prompt; nothing scans a folder of SKILL.md files for you.' },
  },
  {
    id: 'mcp',
    title: 'MCP servers',
    icon: 'plug',
    what: 'Extra tools from outside Claude Code, such as a database, a browser or an issue tracker, each served by a process Claude Code talks to.',
    where: ['<project>/.mcp.json (shared with the team)', '~/.claude.json (user scope; Hippo only checks it exists)'],
    when: 'Servers start with the session. Tool schemas load on demand through tool search, not all at launch.',
    who: 'claudeCode',
    whoNote: 'You configure them. Claude Code starts them and Claude calls the tools.',
    layer: 'capabilities',
    primary: null,
    secondaryLabel: '',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: 'Tools from the MCP adapter (MCPAdapter in langchain.mcp)', note: 'adapter.list_tools() returns the server tools and you pass them to create_agent like any @tool.' },
  },
  {
    id: 'commands',
    title: 'Slash commands',
    icon: 'terminal',
    what: 'A single Markdown prompt that runs when you type /name. The older form of a skill.',
    where: ['~/.claude/commands/<name>.md', '<project>/.claude/commands/<name>.md'],
    when: 'Only when you type /name. If a skill has the same name, the skill wins.',
    who: 'you',
    whoNote: 'You run it. New ones should be skills.',
    layer: 'capabilities',
    primary: 'skills',
    secondaryLabel: 'Older form of Skills',
    uses: [],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: null, note: 'Closest is a plain user message, or a @tool you call directly. Nothing is bound to typing /name.' },
  },
  {
    id: 'subagents',
    title: 'Subagents',
    icon: 'bot',
    what: 'A separate worker with a fresh context. It gets its own prompt, the task, CLAUDE.md and any preloaded skills, does the work on its own and returns a report. It never sees your conversation.',
    where: ['~/.claude/agents/<name>.md', '<project>/.claude/agents/<name>.md', 'plugins, plus built-ins: Explore, Plan, general-purpose'],
    when: 'When Claude picks one by its description for a task, or you @-mention it.',
    who: 'claude',
    whoNote: 'You define it in Markdown with frontmatter (name and description required; tools, model, skills, memory, isolation and more optional). Claude decides when to use it.',
    layer: 'workers',
    primary: null,
    secondaryLabel: '',
    uses: ['skills', 'mcp', 'claudeMd'],
    usesLabel: 'Uses',
    fits: null,
    langchain: { name: 'Multi-agent subagents pattern: a create_agent wrapped in a @tool', note: 'The main agent (the supervisor) calls it like any tool; you write the wrapper instead of a Markdown file with frontmatter.' },
  },
  {
    id: 'workflows',
    title: 'Workflows',
    icon: 'flow',
    what: 'A script that runs many subagents with agent(), parallel() and pipeline(). The code decides the order; Claude does the steps.',
    where: ['~/.claude/workflows/<name>.js', '<project>/.claude/workflows/<name>.js'],
    when: 'Only when you run it.',
    who: 'you',
    whoNote: 'Your code controls the flow.',
    layer: 'orchestration',
    primary: null,
    secondaryLabel: '',
    uses: ['subagents'],
    usesLabel: 'Runs',
    fits: null,
    langchain: { name: 'LangGraph StateGraph (nodes, edges, conditional edges, Send)', note: 'Same idea: your code sets the order and a model does the steps. You compile the graph and invoke it; a gate is interrupt() and Command(resume=...).' },
  },
  {
    id: 'agentTeams',
    title: 'Agent teams',
    icon: 'blocks',
    what: 'Experimental: several full Claude Code sessions that share one task list and a mailbox, and divide the work between them.',
    where: ['No file of its own. An env setting, in settings.json env or your shell'],
    when: 'Only when you ask for a team, and only once the setting is on.',
    who: 'you',
    whoNote: 'Off by default. You turn it on and ask for a team; the session you started leads it.',
    layer: 'orchestration',
    primary: null,
    secondaryLabel: '',
    uses: ['subagents'],
    usesLabel: 'Runs',
    fits: null,
    langchain: { name: null, note: 'Closest is a supervisor or router over several agents. There is no shared task list or mailbox between them.' },
  },
  {
    id: 'plugins',
    title: 'Plugins',
    icon: 'puzzle',
    what: 'A bundle you install once: skills, agents, hooks, commands and MCP servers together.',
    where: ['~/.claude/plugins (installed copies)', 'settings.json: enabledPlugins'],
    when: 'Each part loads like its standalone kind: skill descriptions at launch, hooks on events, and so on.',
    who: 'you',
    whoNote: 'You install and enable them. Their skills then behave like your own.',
    layer: 'packaging',
    primary: null,
    secondaryLabel: '',
    uses: ['skills', 'subagents', 'hooks', 'mcp', 'commands'],
    usesLabel: 'Packages',
    fits: null,
    langchain: { name: 'Integration packages (langchain-<provider>, such as langchain-anthropic)', note: 'pip installs that add models and tools. Nothing bundles prompts, hooks and tools together for you.' },
  },
];

export const LAYERS: Layer[] = [
  {
    id: 'settings',
    order: 1,
    title: 'Settings',
    meaning: "The rules of the house. Claude Code enforces these; Claude can't argue with them.",
    whoWins: 'managed > CLI flag > local > project > user.',
  },
  {
    id: 'instructions',
    order: 2,
    title: 'Instructions',
    meaning: 'What Claude is told every session.',
    whoWins: 'CLAUDE.md files from the folder and its parents all load; they add up, closer ones read last. AGENTS.md is read only when there is no CLAUDE.md.',
  },
  {
    id: 'capabilities',
    order: 3,
    title: 'Capabilities',
    meaning: 'What Claude picks up on demand.',
    whoWins: 'A skill wins over a slash command with the same name.',
  },
  {
    id: 'workers',
    order: 4,
    title: 'Workers',
    meaning: 'Subagents use everything below: their own prompt, CLAUDE.md, preloaded skills and tools.',
    whoWins: null,
  },
  {
    id: 'orchestration',
    order: 5,
    title: 'Orchestration',
    meaning: 'Runs many subagents: your script sets the order, or a team shares the work.',
    whoWins: null,
  },
];

export const PACKAGING: Packaging = {
  id: 'packaging',
  title: 'Packaging',
  meaning: 'Plugins bundle skills, agents, hooks and MCP servers so they install together.',
};

export const conceptsIn = (layer: Placement): Concept[] => CONCEPTS.filter(c => c.layer === layer);

export const usedBy = (id: ConceptId): ConceptId[] => CONCEPTS.filter(c => c.uses.includes(id)).map(c => c.id);

export const EXPLAINERS: Explainer[] = [
  {
    title: 'Skills vs subagents vs commands',
    points: [
      'A skill is instructions Claude follows in this conversation. It shares your context.',
      'A subagent is a separate worker with its own context. It gets the task, does it and reports back.',
      'A command is the old single-file skill. It only runs when you type /name.',
      'They combine both ways: a subagent can preload skills (skills: in its frontmatter), and a skill can fork into a subagent (context: fork).',
      'A skill that names another skill is just text Claude reads and follows, not a formal call.',
    ],
    link: null,
  },
  {
    title: 'What loads when',
    points: [
      'Always: ~/.claude/CLAUDE.md, rules without paths:, settings, every skill description, the active output style.',
      'Per project: the CLAUDE.md chain for the folder you start in, its rules, the first 200 lines of its memory index, its .mcp.json.',
      'On demand: skill bodies, subagents, rules with paths:, memory topic files, MCP tool schemas.',
      'On events: hooks.',
    ],
    link: { label: 'See it for this Mac in the Layers view', to: '/map?view=layers' },
  },
];

export const langchainName = (c: Concept): string => c.langchain.name ?? 'No direct equivalent';

export const LANGCHAIN_TALK: TalkingPoints = {
  title: 'Four things to say',
  points: [
    'An agent is a model calling tools in a loop until the task is done. Claude Code is that loop already built, with the tools, memory and guards wired in.',
    'In LangChain you write that yourself: create_agent for the loop, @tool for each tool, a checkpointer and a store for memory, middleware for the guards. Claude Code gives you all of it for free.',
    'Claude Code fits when you are working with Claude yourself. LangChain fits when you are building an AI feature inside your own app and need the loop under your control.',
    'Several terminal sessions are several agents. Each Claude Code session is one agent with its own loop, tools and conversation (LangChain calls that a thread). Sessions on separate issues are independent agents, not a multi-agent system, because they share no state; you are the supervisor routing work by hand. It becomes multi-agent when agents coordinate: a session handing work to subagents is a supervisor with workers (LangChain: subagents as tools, the supervisor pattern). So: I already run several agents in parallel and supervise them by hand; LangChain lets you write that supervisor in code.',
  ],
};

export const LANGCHAIN_COURSE: CourseLink = {
  label: 'Introduction to LangChain (Python)',
  href: 'https://academy.langchain.com/courses/foundation-introduction-to-langchain-python',
  note: 'The free intro course covers all of this in about 1.5 hours of video.',
};

export const mapLink = (id: string): string => `/map?select=${encodeURIComponent(id)}`;

const everyFile = (inv: Inventory): ConfigFile[] => [...inv.claudeGlobal, ...inv.cursorGlobal, ...inv.projects.flatMap(p => p.files)];

const claudeFiles = (inv: Inventory): ConfigFile[] => everyFile(inv).filter(f => f.tool === 'claude');

export function hookSettingsPaths(inv: Inventory): string[] {
  return claudeFiles(inv).filter(f => f.kind === 'settings').map(f => f.path);
}

const MAX_EXAMPLES = 3;

function fromFiles(inv: Inventory, files: ConfigFile[], label: (f: ConfigFile) => string = f => displayPath(inv.home, f.path)): OnThisMac {
  return { count: files.length, examples: files.slice(0, MAX_EXAMPLES).map(f => ({ label: label(f), to: mapLink(f.path) })) };
}

const stem = (f: ConfigFile) => f.name.replace(/\.md$/, '');

export function onThisMac(inv: Inventory, hooks: HookRow[], id: ConceptId): OnThisMac {
  const claude = claudeFiles(inv);
  const ofKind = (...kinds: ConfigFile['kind'][]) => claude.filter(f => kinds.includes(f.kind));
  switch (id) {
    case 'claudeMd':
      return fromFiles(inv, ofKind('instructions'));
    case 'agentsMd':
      return fromFiles(inv, everyFile(inv).filter(f => f.tool === 'shared' && f.kind === 'instructions'));
    case 'rules':
      return fromFiles(inv, ofKind('rule'));
    case 'settings':
      return fromFiles(inv, ofKind('settings'));
    case 'skills':
      return fromFiles(inv, ofKind('skill'), f => `/${f.name}`);
    case 'subagents':
      return fromFiles(inv, ofKind('agent'), f => `@${stem(f)}`);
    case 'commands':
      return fromFiles(inv, ofKind('command'), f => `/${stem(f)}`);
    case 'hooks':
      return { count: hooks.length, examples: hooks.slice(0, MAX_EXAMPLES).map(h => ({ label: `${h.event}: ${h.command}`, to: editorLink(h.from) })) };
    case 'memory':
      return fromFiles(inv, [...ofKind('memoryIndex'), ...ofKind('memory')]);
    case 'outputStyles':
      return fromFiles(inv, ofKind('outputStyle'));
    case 'workflows':
      return fromFiles(inv, ofKind('workflow'));
    case 'agentTeams':
      return { count: 0, examples: [], note: 'Experimental and off by default. There is no file to count.' };
    case 'plugins': {
      const names = [...new Set(ofKind('skill').map(f => skillOrigin(inv.home, f.path).plugin).filter((p): p is string => p !== null))];
      return { count: names.length, examples: names.slice(0, MAX_EXAMPLES).map(name => ({ label: name, to: mapLink(`~/.claude/plugins/${name}`) })) };
    }
    case 'mcp': {
      const files = fromFiles(inv, ofKind('mcp'));
      if (!inv.hasUserMcpConfig) return files;
      return { count: files.count + 1, examples: [...files.examples, { label: '~/.claude.json (user scope, not read by Hippo)', to: null }].slice(0, MAX_EXAMPLES) };
    }
  }
}
