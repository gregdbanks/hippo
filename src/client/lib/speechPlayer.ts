export type SpeechState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface AudioOut {
  play: (clip: ArrayBuffer) => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

export interface SpeechPlayer {
  play: (chunks: string[]) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

type Notify = (state: SpeechState, error: string | null) => void;

export function createPlayer(fetchClip: (text: string) => Promise<ArrayBuffer>, out: AudioOut, notify: Notify): SpeechPlayer {
  let run = 0;

  const fetchAhead = (text: string | undefined): Promise<ArrayBuffer> | null => {
    if (text === undefined) return null;
    const clip = fetchClip(text);
    clip.catch(() => undefined);
    return clip;
  };

  const playAll = async (chunks: string[], mine: number) => {
    let upcoming = fetchAhead(chunks[0]);
    for (let i = 0; upcoming; i += 1) {
      const clip = await upcoming;
      if (mine !== run) return;
      upcoming = fetchAhead(chunks[i + 1]);
      if (i === 0) notify('playing', null);
      await out.play(clip);
      if (mine !== run) return;
    }
    notify('idle', null);
  };

  return {
    play: chunks => {
      run += 1;
      const mine = run;
      out.stop();
      out.resume();
      notify('loading', null);
      playAll(chunks, mine).catch((e: unknown) => { if (mine === run) notify('error', e instanceof Error ? e.message : String(e)); });
    },
    pause: () => { out.pause(); notify('paused', null); },
    resume: () => { out.resume(); notify('playing', null); },
    stop: () => { run += 1; out.stop(); notify('idle', null); },
  };
}

export function webAudioOut(): AudioOut {
  let context: AudioContext | null = null;
  let stops = 0;
  let stopCurrent = () => undefined as void;
  const open = () => (context ??= new AudioContext());
  return {
    play: async clip => {
      const audio = open();
      const before = stops;
      const buffer = await audio.decodeAudioData(clip);
      if (stops !== before) return;
      await new Promise<void>(resolve => {
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        source.onended = () => resolve();
        stopCurrent = () => { source.stop(); resolve(); };
        source.start();
      });
      stopCurrent = () => undefined;
    },
    pause: () => { void open().suspend(); },
    resume: () => { void open().resume(); },
    stop: () => { stops += 1; stopCurrent(); },
  };
}
