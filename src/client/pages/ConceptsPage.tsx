import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInventory } from '../hooks/useInventory';
import { Icon } from '../components/Icons';
import { loadSettingsTexts, type SettingsText } from '../components/LayersMap';
import { CONCEPTS, DECIDER_LABEL, EXPLAINERS, LANGCHAIN_COURSE, LANGCHAIN_TALK, LAYERS, PACKAGING, conceptsIn, hookSettingsPaths, langchainName, onThisMac, usedBy, type Concept, type ConceptId, type Layer, type OnThisMac, type Placement } from '../lib/concepts';
import { hookRows } from '../lib/layers';

const byId = new Map(CONCEPTS.map(c => [c.id, c]));

const layerAnchor = (id: Placement) => `layer-${id}`;
const conceptAnchor = (id: ConceptId) => `concept-${id}`;

function jumpTo(anchor: string) {
  document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function ConceptJump({ id }: { id: ConceptId }) {
  return <button type="button" className="concept-jump" onClick={() => jumpTo(conceptAnchor(id))}>{byId.get(id)?.title}</button>;
}

function ConceptLinks({ ids }: { ids: ConceptId[] }) {
  return <>{ids.map((id, i) => <span key={id}>{i > 0 && ', '}<ConceptJump id={id} /></span>)}</>;
}

function StackLayer({ layer }: { layer: Layer }) {
  return (
    <button type="button" className="stack-layer" data-order={layer.order} data-layer={layer.id} onClick={() => jumpTo(layerAnchor(layer.id))}>
      <span className="stack-num">{layer.order}</span>
      <span className="stack-text">
        <strong>{layer.title}</strong>
        <span className="stack-meaning">{layer.meaning}</span>
        <span className="stack-members">{conceptsIn(layer.id).map(c => <span key={c.id} className={c.primary ? 'stack-member stack-member-secondary' : 'stack-member'}>{c.title}</span>)}</span>
      </span>
    </button>
  );
}

function Stack() {
  const topDown = [...LAYERS].sort((a, b) => b.order - a.order);
  return (
    <div className="concept-stack" aria-label="How the concepts stack">
      <div className="stack-layers">
        {topDown.map((layer, i) => (
          <div key={layer.id} className="stack-row">
            {i > 0 && <div className="stack-arrow"><Icon name="chevron" /><span>builds on</span></div>}
            <StackLayer layer={layer} />
          </div>
        ))}
      </div>
      <button type="button" className="stack-side" data-layer={PACKAGING.id} onClick={() => jumpTo(layerAnchor(PACKAGING.id))}>
        <strong>{PACKAGING.title}</strong>
        <span className="stack-meaning">{PACKAGING.meaning}</span>
        <span className="stack-members">{conceptsIn(PACKAGING.id).map(c => <span key={c.id} className="stack-member">{c.title}</span>)}</span>
      </button>
    </div>
  );
}

function OnThisMacSection({ found }: { found: OnThisMac }) {
  return (
    <div className="concept-mac">
      <h3>On this Mac</h3>
      {found.note ? <p className="muted">{found.note}</p> : found.count === 0 ? <p className="muted">You don't have one yet.</p> : (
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
  const users = usedBy(concept.id);
  return (
    <article id={conceptAnchor(concept.id)} className={concept.primary ? 'concept-card concept-secondary' : 'concept-card'} data-concept={concept.id}>
      {concept.primary && <p className="concept-secondary-label">{concept.secondaryLabel}</p>}
      <h2><Icon name={concept.icon} className={`concept-icon concept-icon-${concept.id}`} />{concept.title}</h2>
      <p className="concept-what">{concept.what}</p>
      <dl className="concept-facts">
        <dt>Where</dt>
        <dd><ul>{concept.where.map(w => <li key={w}><code>{w}</code></li>)}</ul></dd>
        <dt>When</dt>
        <dd>{concept.when}</dd>
        <dt>Who</dt>
        <dd><span className={`badge badge-who-${concept.who}`}>{DECIDER_LABEL[concept.who]}</span> {concept.whoNote}</dd>
        {concept.uses.length > 0 && <><dt>{concept.usesLabel}</dt><dd><ConceptLinks ids={concept.uses} /></dd></>}
        {users.length > 0 && <><dt>Used by</dt><dd><ConceptLinks ids={users} /></dd></>}
        {concept.fits && <><dt>Fits</dt><dd>{concept.fits}</dd></>}
        <dt className="concept-lc-term">In LangChain</dt>
        <dd className="concept-lc"><b className={concept.langchain.name ? 'concept-lc-name' : 'concept-lc-none'}>{langchainName(concept)}</b> {concept.langchain.note}</dd>
      </dl>
      <OnThisMacSection found={found} />
    </article>
  );
}

function LayerSection({ id, number, title, meaning, whoWins, cards }: { id: Placement; number: string; title: string; meaning: string; whoWins: string | null; cards: (concept: Concept) => JSX.Element }) {
  const primaries = conceptsIn(id).filter(c => c.primary === null);
  return (
    <section id={layerAnchor(id)} className="concept-layer" data-layer={id}>
      <h2><span className="layer-num">{number}</span>{title}</h2>
      <p className="layer-meaning">{meaning}</p>
      {whoWins && <p className="layer-wins"><b>Who wins</b> {whoWins}</p>}
      <div className="concept-cards">
        {primaries.map(p => (
          <div key={p.id} className="concept-group">
            {cards(p)}
            {conceptsIn(id).filter(c => c.primary === p.id).map(cards)}
          </div>
        ))}
      </div>
    </section>
  );
}

function TalkingAboutLangChain() {
  return (
    <section className="concept-langchain" aria-labelledby="concept-langchain-title">
      <h2 id="concept-langchain-title">Talking about LangChain</h2>
      <p className="layer-meaning">Claude term first, LangChain term after it. Everything on this page has a name over there.</p>
      <div className="concept-lc-grid">
        <table className="concept-lc-table">
          <thead>
            <tr><th>You already use</th><th>LangChain name</th></tr>
          </thead>
          <tbody>
            {CONCEPTS.map(c => (
              <tr key={c.id}>
                <td><ConceptJump id={c.id} /></td>
                <td className={c.langchain.name ? '' : 'concept-lc-none'}>{langchainName(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="explainer">
          <h3>{LANGCHAIN_TALK.title}</h3>
          <ol className="help-list concept-lc-points">{LANGCHAIN_TALK.points.map(p => <li key={p}>{p}</li>)}</ol>
          <p className="concept-lc-course">{LANGCHAIN_COURSE.note} <a href={LANGCHAIN_COURSE.href} target="_blank" rel="noreferrer">{LANGCHAIN_COURSE.label}</a></p>
        </div>
      </div>
    </section>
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

  const card = (c: Concept) => <ConceptCard key={c.id} concept={c} found={onThisMac(data, hooks, c.id)} />;

  return (
    <>
      <h1>Concepts</h1>
      <p className="page-subtitle">Each kind of Claude Code config, in layers. Each layer builds on the one below it. Click a layer to jump to its cards.</p>

      <Stack />

      {LAYERS.map(l => <LayerSection key={l.id} id={l.id} number={String(l.order)} title={l.title} meaning={l.meaning} whoWins={l.whoWins} cards={card} />)}
      <LayerSection id={PACKAGING.id} number="+" title={PACKAGING.title} meaning={PACKAGING.meaning} whoWins={null} cards={card} />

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

      <TalkingAboutLangChain />
    </>
  );
}
