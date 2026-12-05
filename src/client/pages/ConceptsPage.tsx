import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInventory } from '../hooks/useInventory';
import { Icon } from '../components/Icons';
import { loadSettingsTexts, type SettingsText } from '../components/LayersMap';
import { CONCEPTS, DECIDER_LABEL, EXPLAINERS, hookSettingsPaths, onThisMac, type Concept, type OnThisMac } from '../lib/concepts';
import { hookRows } from '../lib/layers';

function OnThisMacSection({ found }: { found: OnThisMac }) {
  return (
    <div className="concept-mac">
      <h3>On this Mac</h3>
      {found.count === 0 ? <p className="muted">You don't have one yet.</p> : (
        <>
          <p><b>{found.count}</b> found{found.count > found.examples.length ? `, first ${found.examples.length}` : ''}</p>
          <ul>
            {found.examples.map(e => (
              <li key={e.label}>{e.to ? <Link to={e.to}>{e.label}</Link> : <span className="muted">{e.label}</span>}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ConceptCard({ concept, found }: { concept: Concept; found: OnThisMac }) {
  return (
    <article className="concept-card" data-concept={concept.id}>
      <h2><Icon name={concept.icon} className={`concept-icon concept-icon-${concept.id}`} />{concept.title}</h2>
      <p className="concept-what">{concept.what}</p>
      <dl className="concept-facts">
        <dt>Where</dt>
        <dd><ul>{concept.where.map(w => <li key={w}><code>{w}</code></li>)}</ul></dd>
        <dt>When</dt>
        <dd>{concept.when}</dd>
        <dt>Who</dt>
        <dd><span className={`badge badge-who-${concept.who}`}>{DECIDER_LABEL[concept.who]}</span> {concept.whoNote}</dd>
      </dl>
      <OnThisMacSection found={found} />
    </article>
  );
}

export default function ConceptsPage() {
  const { data, loading, error } = useInventory();
  const [texts, setTexts] = useState<SettingsText[]>([]);
  const paths = useMemo(() => (data ? hookSettingsPaths(data) : []), [data]);
  useEffect(() => loadSettingsTexts(paths, setTexts), [paths]);
  const hooks = useMemo(() => hookRows(texts), [texts]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data) return null;

  return (
    <>
      <h1>Concepts</h1>
      <p className="page-subtitle">Each kind of Claude Code config file: what it is, where it lives, when it loads, who decides, and what you have on this Mac.</p>

      <div className="concept-cards">
        {CONCEPTS.map(c => <ConceptCard key={c.id} concept={c} found={onThisMac(data, hooks, c.id)} />)}
      </div>

      <h2>How they fit</h2>
      <div className="explainers">
        {EXPLAINERS.map(e => (
          <section key={e.title} className="explainer">
            <h3>{e.title}</h3>
            <ul className="help-list">{e.points.map(p => <li key={p}>{p}</li>)}</ul>
            {e.link && <Link to={e.link.to}>{e.link.label}</Link>}
          </section>
        ))}
      </div>
    </>
  );
}
