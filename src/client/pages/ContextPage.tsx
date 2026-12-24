import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInventory } from '../hooks/useInventory';
import { loadSettingsTexts, type SettingsText } from '../components/LayersMap';
import { hookSettingsPaths } from '../lib/concepts';
import { contextSize } from '../lib/contextSize';
import { editorLink, formatTokens, percentOf } from '../lib/format';
import { hookRows } from '../lib/layers';

const Automatic = () => <span className="badge badge-on">Automatic</span>;
const ByHand = () => <span className="badge badge-off">By hand</span>;

export default function ContextPage() {
  const { data, loading, error } = useInventory();
  const [texts, setTexts] = useState<SettingsText[]>([]);
  const paths = useMemo(() => (data ? hookSettingsPaths(data) : []), [data]);
  useEffect(() => loadSettingsTexts(paths, setTexts), [paths]);
  const size = useMemo(() => (data ? contextSize(data, hookRows(texts)) : null), [data, texts]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data || !size) return null;

  const { busiest } = size;

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Context size</h1>
          <p className="page-subtitle">Context is everything Claude reads. The more it reads, the more it costs and the easier it is to miss a rule. This is how it stays small.</p>
        </div>
      </div>

      {busiest && (
        <>
          <h2>Right now</h2>
          <p>
            Your biggest project is <strong>{busiest.name}</strong>. Claude reads {formatTokens(busiest.start)} tokens before you type, {percentOf(busiest.start, data.contextWindow)} of its context window. Another {formatTokens(busiest.waiting)} waits until it's needed.
          </p>
          <div className="context-bar" role="img" aria-label={`${formatTokens(busiest.start)} tokens load at the start, ${formatTokens(busiest.waiting)} wait`}>
            <div className="context-bar-start" style={{ flexGrow: busiest.start }} />
            <div className="context-bar-waiting" style={{ flexGrow: busiest.waiting }} />
          </div>
          <p className="muted small">Blue loads at the start. Gray waits. See every file in the <Link to="/map">Map</Link>, under Layers.</p>
        </>
      )}

      <h2>What keeps it small</h2>
      <p className="muted">Your rules, skills and memory live on this Mac. Nothing shortens them for you. The first two steps warn, and you decide what to cut.</p>
      <ol className="context-steps">
        <li>
          <div className="context-step-head"><strong>Question new text as it's written</strong>{size.editHook ? <Automatic /> : <span className="badge badge-off">Not set up</span>}</div>
          <p>When Claude edits a file that agents read, a hook tells it how many words changed and asks whether a check could do the job instead.</p>
          {!size.editHook && <p className="muted small">Hippo found no <code>context-change</code> hook in your settings.</p>}
        </li>
        <li>
          <div className="context-step-head"><strong>Warn before a file gets too long</strong><Automatic /></div>
          <p>While Hippo is open, it checks file sizes every 5 minutes against the limits in Claude's docs. It warns at 80%.</p>
          <p className="muted small">{size.over} over a limit, {size.close} close to one or with a problem. <Link to="/">See them in Overview</Link></p>
        </li>
        <li>
          <div className="context-step-head"><strong>Load the rest only when it's needed</strong><Automatic /></div>
          <p>A skill's steps load when the skill is used. A rule with <code>paths:</code> loads when Claude opens a matching file. Only a short description of each skill loads at the start.</p>
        </li>
        <li>
          <div className="context-step-head"><strong>Turn rules into checks</strong><ByHand /></div>
          <p>A test, type or lint catches a mistake every time, and Claude doesn't have to read it first. You move a rule into a check once, then delete the text.</p>
          <p className="muted small">Hippo's own AGENTS.md went from 55 lines to 5 this way. Its checks run with <code>npm run check</code> and on GitHub. They only cover Hippo's code, not the files on this page.</p>
        </li>
        <li>
          <div className="context-step-head"><strong>Test whether text still helps</strong><ByHand /></div>
          <p>Run the same task with and without the text. If the results match, cut it. Each run costs money, so this only happens when you ask.</p>
        </li>
      </ol>

      <h2>Where a new rule goes</h2>
      <p className="muted">Stop at the first one that works.</p>
      <ol className="context-ladder">
        <li><strong>Nowhere.</strong> The code already shows it or enforces it.</li>
        <li><strong>A type</strong> that makes the mistake impossible.</li>
        <li><strong>A test or lint</strong> that explains the rule when it fails.</li>
        <li><strong>A hook or permission</strong>, if it's about what Claude does and not the code.</li>
        <li><strong>One line of text</strong>, in the narrowest file that loads: a skill, then a rule with <code>paths:</code>, then the project's file, then your global file.</li>
      </ol>
      {size.skillPath && <p>Claude follows these steps from the <Link to={editorLink(size.skillPath)}>changing-context skill</Link>.</p>}

      <h2>When a conversation gets long</h2>
      <p>Claude Code handles this part. Near the limit, it replaces the conversation with a summary and keeps going.</p>
      <div className="portable-table-wrap">
        <table className="data-table portable-table">
          <thead><tr><th>What</th><th>After the summary</th></tr></thead>
          <tbody>
            <tr><td><strong>Project CLAUDE.md, rules without <code>paths:</code>, memory index</strong></td><td>Loaded again from disk.</td></tr>
            <tr><td><strong>Rules with <code>paths:</code>, CLAUDE.md in subfolders</strong></td><td>Loaded again when Claude opens a matching file.</td></tr>
            <tr><td><strong>Skills you used</strong></td><td>Added back up to a limit. The oldest drop first.</td></tr>
            <tr><td><strong>Something you only said in chat</strong></td><td>Kept only if the summary mentions it.</td></tr>
          </tbody>
        </table>
      </div>
      <ul>
        <li><code>/context</code> shows what's using space.</li>
        <li><code>/clear</code> starts fresh. Use it when you switch to unrelated work.</li>
        <li><code>/compact</code> makes the summary now. Add what to keep, like <code>/compact focus on the login bug</code>.</li>
      </ul>

      <h2>Don't cut these to save space</h2>
      <p>Keep safety rules, like never writing to production, even if tests pass without them. A few clean runs can't rule out a rare, costly mistake.</p>
    </>
  );
}
