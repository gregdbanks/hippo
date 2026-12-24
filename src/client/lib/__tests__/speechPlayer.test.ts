import { describe, expect, it, vi } from 'vitest';
import { createPlayer, type AudioOut, type SpeechState } from '../speechPlayer';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(fetchClip = vi.fn(async (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer)) {
  const states: SpeechState[] = [];
  const errors: (string | null)[] = [];
  const played: string[] = [];
  let finish = () => undefined as void;
  const out: AudioOut = {
    play: vi.fn((clip: ArrayBuffer) => new Promise<void>(resolve => { played.push(new TextDecoder().decode(clip)); finish = resolve; })),
    pause: vi.fn(),
    resume: vi.fn(),
    stop: vi.fn(() => finish()),
  };
  const player = createPlayer(fetchClip, out, (state, error) => { states.push(state); errors.push(error); });
  return { player, out, states, errors, played, fetchClip, finish: () => finish() };
}

describe('createPlayer', () => {
  it('plays every chunk in order, then goes idle', async () => {
    const s = setup();
    s.player.play(['a', 'b']);
    await flush();
    s.finish();
    await flush();
    s.finish();
    await flush();
    expect(s.played).toEqual(['a', 'b']);
    expect(s.states).toEqual(['loading', 'playing', 'idle']);
  });

  it('unlocks audio during the click, before any clip arrives', () => {
    const s = setup();
    s.player.play(['a']);
    expect(s.out.resume).toHaveBeenCalled();
  });

  it('fetches only one chunk ahead', async () => {
    const s = setup();
    s.player.play(['a', 'b', 'c']);
    await flush();
    expect(s.fetchClip.mock.calls.map(c => c[0])).toEqual(['a', 'b']);
  });

  it('pauses and resumes', async () => {
    const s = setup();
    s.player.play(['a']);
    await flush();
    s.player.pause();
    s.player.resume();
    expect(s.out.pause).toHaveBeenCalled();
    expect(s.states).toEqual(['loading', 'playing', 'paused', 'playing']);
  });

  it('plays nothing more after stop, even if a clip was still loading', async () => {
    const s = setup();
    s.player.play(['a', 'b']);
    s.player.stop();
    await flush();
    expect(s.played).toEqual([]);
    expect(s.states).toEqual(['loading', 'idle']);
  });

  it('reports why it failed', async () => {
    const s = setup(vi.fn(async () => { throw 'The voice stopped.'; }));
    s.player.play(['a', 'b']);
    await flush();
    expect(s.states).toEqual(['loading', 'error']);
    expect(s.errors.at(-1)).toBe('The voice stopped.');
  });
});
