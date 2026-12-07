export type Tool = 'claude' | 'cursor' | 'shared';
export type Kind =
  | 'instructions'
  | 'rule'
  | 'skill'
  | 'settings'
  | 'memoryIndex'
  | 'memory'
  | 'reference'
  | 'agent'
  | 'command'
  | 'outputStyle'
  | 'workflow'
  | 'mcp';
export type Loading =
  | 'always'
  | 'scoped'
  | 'agentDecides'
  | 'manual'
  | 'onDemand'
  | 'config'
  | 'ignored'
  | 'skipped';
export type Level = 'ok' | 'warn' | 'over';
export type Unit = 'lines' | 'bytes' | 'chars';

export interface Budget {
  label: string;
  used: number;
  limit: number;
  unit: Unit;
  level: Level;
  note: string;
  source: string;
}

export interface ConfigFile {
  path: string;
  name: string;
  tool: Tool;
  kind: Kind;
  loading: Loading;
  loadingNote: string;
  description: string;
  lines: number;
  bytes: number;
  tokens: number;
  modified: string;
  budgets: Budget[];
  issues: string[];
  linkTarget: string | null;
  mirroredFrom: string | null;
  references: Reference[];
  uses: ToolUse[];
  addedBy: AddedBy | null;
}

export interface AddedBy {
  author: string;
  email: string;
  repo: string;
}

export interface GitUser {
  name: string | null;
  email: string | null;
}

export type UseKind = 'script' | 'data';

export interface ToolUse {
  path: string;
  exists: boolean;
  kind: UseKind;
  via: string | null;
}

export type RefKind = 'file' | 'skill';

export interface Reference {
  label: string;
  path: string;
  kind: RefKind;
}

export type AgentsLink = 'linked' | 'separate' | 'unshared' | 'noClaudeMd';
export type MirrorState = 'missing' | 'outdated' | 'current' | 'handWritten' | 'orphaned';

export interface MirrorItem {
  source: string | null;
  dest: string;
  state: MirrorState;
}

export interface MirrorReport {
  created: string[];
  updated: string[];
  removed: string[];
  unchanged: string[];
  skipped: string[];
}

export interface LoadItem {
  path: string;
  label: string;
  tokens: number;
}

export interface SessionLoad {
  tokens: number;
  items: LoadItem[];
}

export interface Project {
  root: string;
  name: string;
  exists: boolean;
  memorySlug: string | null;
  files: ConfigFile[];
  claudeSession: SessionLoad;
  cursorSession: SessionLoad;
  agentsLink: AgentsLink;
  mirror: MirrorItem[];
  usesCursor: boolean;
  worktreeOf: string | null;
}

export interface ProfileLink {
  name: string;
  path: string;
  target: string;
}

export interface Profile {
  root: string;
  name: string;
  files: ConfigFile[];
  links: ProfileLink[];
}

export interface InstalledPlugin {
  id: string;
  installPath: string;
  version: string | null;
  installedAt: string | null;
  scope: string | null;
}

export interface Inventory {
  home: string;
  contextWindow: number;
  claudeGlobal: ConfigFile[];
  cursorGlobal: ConfigFile[];
  projects: Project[];
  profiles: Profile[];
  hasUserMcpConfig: boolean;
  plugins: InstalledPlugin[];
  gitUser: GitUser | null;
}

export interface FolderOverride {
  icon: string | null;
  label: string | null;
}

export interface CustomCategory {
  id: string;
  label: string;
  icon: string;
}

export interface MapOverrides {
  folders: Record<string, FolderOverride>;
  skills: Record<string, string>;
  categories: CustomCategory[];
  sources: Record<string, string>;
  skillSources: Record<string, string>;
}

export type UsageKind = 'loaded' | 'typed';

export interface UsageEvent {
  id: string;
  skill: string;
  kind: UsageKind;
  at: string;
  session: string;
  project: string;
}

export type NewFileKind = 'claudeRule' | 'cursorRule' | 'claudeSkill' | 'cursorSkill';

export interface FileData {
  content: string;
  sizeBytes: number;
  modified: string;
  tokens: number;
}

export interface MessageWriterStatus {
  configured: boolean;
  writer: string | null;
  model: string | null;
  appName: string | null;
  error: string | null;
}
