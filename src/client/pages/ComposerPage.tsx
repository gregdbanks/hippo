import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ComposerDiagram } from '../components/ComposerDiagram';
import { FileContents } from '../components/FileContents';
import { SkillCardProvider } from '../components/SkillHoverCard';
import { useInventory } from '../hooks/useInventory';
import { useMapOverrides } from '../hooks/useMapOverrides';
import { useSkillUsage } from '../hooks/useSkillUsage';
import { LEVEL_LIMIT, callsOf, compose, masterSkills, ownCallers, usesLabel, type ComposerNode, type Composition } from '../lib/composer';
import { skillInfos, sourcesByPath, type FileSource, type SkillInfo } from '../lib/configmap';
import { usageByPath, usageLine, type SkillUsage } from '../lib/usage';

const editLink = (path: string) => `/edit?path=${encodeURIComponent(path)}`;

function Status({ composition }: { composition: Composition }) {
  const over = composition.nodes.filter(n => n.overLimit);
  const problems = [
    ...(over.length > 0 ? [`Past level ${LEVEL_LIMIT}: ${[...new Set(over.map(n => n.name))].join(', ')}.`] : []),
    ...composition.loops.map(loop => `Loop: ${loop.join(' > ')}.`),
    ...composition.missing.map(m => `${m.from} lists ${m.name}, but no skill has that name.`),
  ];
  return (
    <div className={`composer-status ${problems.length > 0 ? 'bad' : ''}`} role="status">
      <strong>{composition.depth} levels, limit {LEVEL_LIMIT}.</strong>{' '}
      {problems.length === 0 ? 'No loops, nothing past the limit.' : problems.join(' ')}
    </div>
  );
}

function SkillChips({ skills, empty, open }: { skills: SkillInfo[]; empty: string; open: (s: SkillInfo) => void }) {
  if (skills.length === 0) return <p className="muted">{empty}</p>;
  return <div className="composer-chips">{skills.map(s => <button key={s.file.path} type="button" className="chip-button" onClick={() => open(s)}>/{s.name}</button>)}</div>;
}

interface DetailProps {
  node: ComposerNode;
  infos: SkillInfo[];
  sources: Map<string, FileSource>;
  usage: Map<string, SkillUsage>;
  select: (s: SkillInfo) => void;
}

function SkillDetail({ skill, infos, sources, usage, select }: Omit<DetailProps, 'node'> & { skill: SkillInfo }) {
  const calls = callsOf(skill, infos);
  return (
    <section className="composer-detail">
      <h2>/{skill.name}</h2>
      <p>{skill.file.description}</p>
      <p className="muted">{usageLine(usage.get(skill.file.path))}</p>
      <h3>Calls</h3>
      <SkillChips skills={calls.skills} empty="Calls no other skill." open={select} />
      {!calls.listed && calls.skills.length > 0 && <p className="muted">Guessed from its text. Add a calls: list to its frontmatter to set this exactly.</p>}
      {calls.unlisted.length > 0 && <p className="muted">Its text also mentions {calls.unlisted.map(s => s.name).join(', ')}, not on its calls list.</p>}
      <h3>Called by</h3>
      <SkillChips skills={ownCallers(skill, infos, sources)} empty="None of your skills. You start this one." open={select} />
      <FileContents key={skill.file.path} f={skill.file} full />
    </section>
  );
}

function SharedDetail({ node, sources, usage }: Pick<DetailProps, 'node' | 'sources' | 'usage'>) {
  return (
    <section className="composer-detail">
      <h2>Shared skills</h2>
      <p className="muted">Skills someone else maintains. They count as one level here, and the calls between them aren't followed.</p>
      <ul className="composer-shared">
        {node.members.map(s => (
          <li key={s.file.path}>
            <Link className="clickable" to={editLink(s.file.path)}>/{s.name}</Link>
            <span className="badge badge-source">{sources.get(s.file.path)?.label ?? s.origin}</span>
            <span className="muted">{usageLine(usage.get(s.file.path))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ComposerPage() {
  const { data, loading, error } = useInventory();
  const events = useSkillUsage();
  const [overrides] = useMapOverrides();
  const [params, setParams] = useSearchParams();
  const infos = useMemo(() => (data ? skillInfos(data, overrides) : []), [data, overrides]);
  const sources = useMemo(() => (data ? sourcesByPath(data, overrides) : new Map<string, FileSource>()), [data, overrides]);
  const usage = useMemo(() => usageByPath(events, infos), [events, infos]);
  const maps = useMemo(() => masterSkills(infos, sources, usage).map(skill => ({ skill, composition: compose(skill, infos, sources, usage) })), [infos, sources, usage]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;

  const current = maps.find(m => m.skill.name === params.get('master')) ?? maps[0];
  const open = (master: string, node: string | null) => setParams(node ? { master, node } : { master });
  const node = current?.composition.nodes.find(n => n.key === params.get('node')) ?? null;
  const selectNode = (key: string) => open(current.skill.name, node?.key === key ? null : key);
  const selectSkill = (s: SkillInfo) => {
    const holds = (c: Composition) => c.nodes.find(n => n.members.includes(s));
    const target = holds(current.composition) ? current : maps.find(m => holds(m.composition));
    if (target) open(target.skill.name, holds(target.composition)?.key ?? null);
  };

  return (
    <>
      <h1>Skill Composer</h1>
      <p className="page-subtitle">Your master skills and every skill they call, one column per level. Each skill sits next to the one that calls it, so a skill with several parents shows up more than once. Taller boxes are used more.</p>
      {!current ? <p className="muted">None of your skills call another skill yet.</p> : (
        <>
          <section className="composer-masters" aria-label="Master skills">
            {maps.map(({ skill, composition: c }) => (
              <button key={skill.file.path} type="button" aria-pressed={skill === current.skill} className={skill === current.skill ? 'active' : ''} onClick={() => open(skill.name, skill.file.path)}>
                <strong>/{skill.name}</strong>
                <span className={c.depth > LEVEL_LIMIT || c.loops.length > 0 ? 'bad' : 'muted'}>{c.depth} levels, {usesLabel(usage.get(skill.file.path)?.total ?? 0)}</span>
              </button>
            ))}
          </section>
          <Status composition={current.composition} />
          <ComposerDiagram composition={current.composition} selected={node?.key ?? null} select={selectNode} />
          <p className="muted small">Uses are totals across all your sessions, not only from this master. A skill Claude reads as a file isn't counted.</p>
          {data && node?.skill && (
            <SkillCardProvider infos={infos} overrides={overrides} home={data.home}>
              <SkillDetail skill={node.skill} infos={infos} sources={sources} usage={usage} select={selectSkill} />
            </SkillCardProvider>
          )}
          {node && !node.skill && <SharedDetail node={node} sources={sources} usage={usage} />}
        </>
      )}
    </>
  );
}
