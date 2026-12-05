import { useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Delivery, TicketInfo } from '../lib/chain';

export function copyText(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return Promise.resolve(false);
  return navigator.clipboard.writeText(text).then(() => true, () => false);
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = () => {
    copyText(text).then(ok => {
      setState(ok ? 'copied' : 'failed');
      setTimeout(() => setState('idle'), 1800);
    });
  };
  return (
    <button type="button" className="btn btn-ghost btn-small" onClick={copy}>{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed, select the text' : label}</button>
  );
}

function OpenButton({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <button type="button" className="btn btn-ghost btn-small" onClick={() => { openUrl(url).catch(() => setFailed(true)); }}>{failed ? 'Could not open' : label}</button>
  );
}

export function ResumeBox({ gate, busy, error, onResume }: { gate: string; busy: boolean; error: string | null; onResume: (answer: string) => void }) {
  const [answer, setAnswer] = useState('');
  return (
    <div className="chain-resume-box">
      <h4>Answer and resume <span className="chain-lg">(LangGraph: Command(resume))</span></h4>
      <textarea className="chain-field chain-field-text" aria-label="Answer" placeholder={`Your answer for the ${gate} gate`} value={answer} onChange={e => setAnswer(e.target.value)} />
      <div className="chain-new-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={busy || !answer.trim()} onClick={() => onResume(answer.trim())}>{busy ? 'Resuming...' : 'Resume'}</button>
        {error && <span className="text-over small">{error}</span>}
      </div>
    </div>
  );
}

interface Props {
  delivery: Delivery;
  ticket: TicketInfo | null;
  gate: string | null;
  resumeBusy: boolean;
  resumeError: string | null;
  onResume: (answer: string) => void;
}

export default function DeliveryCard({ delivery, ticket, gate, resumeBusy, resumeError, onResume }: Props) {
  const ticketUrl = delivery.ticketUrl ?? ticket?.url ?? null;
  const check = delivery.draftCheck;
  const askWho = delivery.to ? `Ask ${delivery.to.name} (ticket creator)` : 'Ask the ticket creator';
  return (
    <div className={`chain-delivery chain-delivery-${delivery.kind}`}>
      <h3 className="chain-delivery-title">Delivery <span className="chain-lg">(LangGraph: output)</span></h3>
      {delivery.kind === 'message' && (
        <>
          <h4 className="chain-delivery-head">{askWho}</h4>
          {delivery.text && <p className="chain-delivery-text">{delivery.text}</p>}
          {check && (
            <p className={`small ${check.pass ? 'chain-check-pass' : 'chain-check-fail'}`}>
              Draft check: {check.pass ? 'Passed' : `Failed: ${check.failures.join('; ') || 'no reason given'}`}
            </p>
          )}
          <div className="chain-delivery-actions">
            {delivery.text && <CopyButton text={delivery.text} label="Copy message" />}
            {ticketUrl && <OpenButton url={ticketUrl} label="Open ticket" />}
          </div>
        </>
      )}
      {delivery.kind === 'pr' && (
        <>
          <h4 className="chain-delivery-head">PR open</h4>
          {delivery.prUrl && <p className="chain-delivery-text mono">{delivery.prUrl}</p>}
          <div className="chain-delivery-actions">
            {delivery.prUrl && <OpenButton url={delivery.prUrl} label="Open PR" />}
            {delivery.channelLine && <CopyButton text={delivery.channelLine} label="Copy PR channel line" />}
          </div>
        </>
      )}
      {delivery.kind === 'action' && (
        <>
          <h4 className="chain-delivery-head">Next step</h4>
          <p className="chain-delivery-text">{delivery.nextStep ?? 'Nothing to do.'}</p>
        </>
      )}
      {gate && delivery.kind !== 'pr' && <ResumeBox gate={gate} busy={resumeBusy} error={resumeError} onResume={onResume} />}
    </div>
  );
}
