import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { Term } from '../lib/ontologyBook';
import { speechChunks } from '../lib/speech';
import { createPlayer, webAudioOut, type SpeechPlayer, type SpeechState } from '../lib/speechPlayer';

const speakers = webAudioOut();

const fetchClip = (text: string) => invoke<ArrayBuffer>('speak', { text });

function checkInstalled(set: (installed: boolean) => void): () => void {
  let live = true;
  invoke<boolean>('voice_installed').catch(() => false).then(installed => { if (live) set(installed); });
  return () => { live = false; };
}

const stopOnLeave = (player: SpeechPlayer) => () => player.stop();

export function ListenButton({ term }: { term: Term }) {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [status, setStatus] = useState<{ state: SpeechState; error: string | null }>({ state: 'idle', error: null });
  const [player] = useState(() => createPlayer(fetchClip, speakers, (state, error) => setStatus({ state, error })));
  useEffect(() => checkInstalled(setInstalled), []);
  useEffect(() => stopOnLeave(player), [player]);

  if (installed === null) return null;
  if (!installed) return <p className="muted small">To hear this read aloud, run <code>npm run voice</code> in the Hippo folder.</p>;

  const { state, error } = status;
  const active = state === 'loading' || state === 'playing' || state === 'paused';

  return (
    <div className="onto-listen">
      {!active && <button type="button" className="btn btn-primary btn-small" onClick={() => player.play(speechChunks(term))}>Listen</button>}
      {state === 'loading' && <button type="button" className="btn btn-primary btn-small" disabled>Getting ready...</button>}
      {state === 'playing' && <button type="button" className="btn btn-primary btn-small" onClick={player.pause}>Pause</button>}
      {state === 'paused' && <button type="button" className="btn btn-primary btn-small" onClick={player.resume}>Resume</button>}
      {active && <button type="button" className="btn btn-ghost btn-small" onClick={player.stop}>Stop</button>}
      {error ? <span className="error-msg" role="alert">{error}</span> : <span className="muted small">Skips data paths and sources.</span>}
    </div>
  );
}
