import type { ConfigFile } from './types';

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
