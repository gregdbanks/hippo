import type { ConfigFile, Inventory } from './types';

export interface GlobalBreakdown {
  yours: number;
  plugins: number;
  synced: number;
}

export function globalBreakdown(files: ConfigFile[]): GlobalBreakdown {
  const plugins = files.filter(f => f.path.includes('/plugins/cache/')).length;
  const synced = files.filter(f => f.path.includes('/skills/synced/')).length;
  return { yours: files.length - plugins - synced, plugins, synced };
}

export function globalDetail(b: GlobalBreakdown): string {
  return [`${b.yours} yours`, b.plugins ? `${b.plugins} from plugins` : '', b.synced ? `${b.synced} synced` : ''].filter(Boolean).join(', ');
}

export interface MemoryFolder {
  name: string;
  slug: string;
  memories: number;
}

export function memoryFolders(inv: Inventory): MemoryFolder[] {
  return inv.projects
    .filter((p): p is typeof p & { memorySlug: string } => p.memorySlug !== null && p.files.some(f => f.kind === 'memory' || f.kind === 'memoryIndex'))
    .map(p => ({ name: p.name, slug: p.memorySlug, memories: p.files.filter(f => f.kind === 'memory').length }))
    .sort((a, b) => b.memories - a.memories || a.name.localeCompare(b.name));
}
