import type { MessageWriterStatus } from './types';

export interface WriterSummary { on: boolean; title: string; detail: string }

const DEFAULT_WRITER = 'claude';

export function writerSummary(s: MessageWriterStatus): WriterSummary | null {
  if (!s.configured) return null;
  if (s.error) return { on: false, title: 'Unknown', detail: s.error };
  if (!s.writer || s.writer === DEFAULT_WRITER) return { on: false, title: 'Off', detail: 'Drafts keep their original wording.' };
  const name = s.model ? `${s.writer} (${s.model})` : s.writer;
  return { on: true, title: 'On', detail: `${name} rewrites every draft before the draft check.` };
}
