import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { MessageWriterStatus } from '../lib/types';
import { writerSummary } from '../lib/messageWriter';

function loadStatus(setStatus: (s: MessageWriterStatus) => void): () => void {
  let live = true;
  invoke<MessageWriterStatus>('message_writer_status')
    .then(s => { if (live) setStatus(s); })
    .catch(() => undefined);
  return () => { live = false; };
}

export function MessageWriterCard() {
  const [status, setStatus] = useState<MessageWriterStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => loadStatus(setStatus), []);

  const summary = status ? writerSummary(status) : null;
  if (!status || !summary) return null;

  return (
    <>
      <h2>Message writer</h2>
      <div className="writer-card">
        <div>
          <span className={`badge ${summary.on ? 'badge-on' : 'badge-off'}`}>{summary.title}</span>
          <span className="writer-detail">{summary.detail}</span>
          <p className="muted small">Managed in {status.appName ?? 'the rules app'}, along with the draft rules it follows.</p>
          {error && <p className="error-msg">{error}</p>}
        </div>
        <button className="btn btn-ghost" onClick={() => { invoke('open_message_writer').catch(e => setError(String(e))); }}>
          Open {status.appName ?? 'rules app'}
        </button>
      </div>
    </>
  );
}
