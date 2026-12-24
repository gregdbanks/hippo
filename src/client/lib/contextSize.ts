import type { Inventory } from './types';
import { worstLevel } from './format';
import { assignBands, type HookRow } from './layers';

const EDIT_HOOK = 'context-change';
const CONTEXT_SKILL = 'changing-context';

export interface ContextSize {
  busiest: { name: string; start: number; waiting: number } | null;
  over: number;
  close: number;
  editHook: boolean;
  skillPath: string | null;
}

function waitingTokens(inv: Inventory, root: string): number {
  const waiting = assignBands(inv, root, []).find(b => b.id === 'demand')?.groups.flatMap(g => g.items) ?? [];
  return waiting.reduce((sum, i) => sum + (i.tokens ?? 0), 0);
}

export function contextSize(inv: Inventory, hooks: HookRow[]): ContextSize {
  const [top] = inv.projects.filter(p => p.exists).sort((a, b) => b.claudeSession.tokens - a.claudeSession.tokens);
  const levels = [...inv.claudeGlobal, ...inv.projects.flatMap(p => p.files)].filter(f => !f.linkTarget).map(worstLevel);
  return {
    busiest: top ? { name: top.name, start: top.claudeSession.tokens, waiting: waitingTokens(inv, top.root) } : null,
    over: levels.filter(l => l === 'over').length,
    close: levels.filter(l => l === 'warn').length,
    editHook: hooks.some(h => h.event === 'PostToolUse' && h.command.includes(EDIT_HOOK)),
    skillPath: inv.claudeGlobal.find(f => f.kind === 'skill' && f.name === CONTEXT_SKILL)?.path ?? null,
  };
}
