import { describe, expect, it } from 'vitest';
import type { MessageWriterStatus } from '../types';
import { writerSummary } from '../messageWriter';

const base: MessageWriterStatus = { configured: true, writer: null, model: null, appName: 'Rules App', error: null };

describe('writerSummary', () => {
  it('hides the card when no writer is set up', () => {
    expect(writerSummary({ ...base, configured: false })).toBeNull();
  });

  it('shows the other model and its name when it is on', () => {
    expect(writerSummary({ ...base, writer: 'ollama', model: 'small:8b' })).toEqual({ on: true, title: 'On', detail: 'ollama (small:8b) rewrites every draft before the draft check.' });
  });

  it('leaves out the model when the rules name none', () => {
    expect(writerSummary({ ...base, writer: 'ollama' })?.detail).toBe('ollama rewrites every draft before the draft check.');
  });

  it('is off when no writer or the default writer is named', () => {
    const off = { on: false, title: 'Off', detail: 'Drafts keep their original wording.' };
    expect(writerSummary(base)).toEqual(off);
    expect(writerSummary({ ...base, writer: 'claude' })).toEqual(off);
  });

  it('says when the rules file cannot be read', () => {
    expect(writerSummary({ ...base, error: "Couldn't read the rules file." })).toEqual({ on: false, title: 'Unknown', detail: "Couldn't read the rules file." });
  });
});
