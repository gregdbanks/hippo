import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TourViewer } from '../components/TourViewer';
import { loadTours } from '../tours';

const LIMITS = [
  { file: 'CLAUDE.md (global, project, CLAUDE.local.md) and AGENTS.md', limit: 'Under 200 lines', why: 'Loads every session. Longer files use more context and get followed less reliably.', source: 'https://code.claude.com/docs/en/memory' },
  { file: '.claude/rules/*.md without paths:', limit: 'Under 200 lines', why: 'Loads every session, same as CLAUDE.md. Add paths: to load it only for matching files.', source: 'https://code.claude.com/docs/en/memory' },
  { file: 'Memory index (MEMORY.md)', limit: '200 lines or 25KB', why: 'Hard cutoff. Anything past it is never loaded.', source: 'https://code.claude.com/docs/en/memory' },
  { file: 'SKILL.md', limit: 'Under 500 lines', why: 'Move reference material into separate files.', source: 'https://code.claude.com/docs/en/skills' },
  { file: 'Skill description + when_to_use', limit: '1,536 characters', why: 'Cut off in the skill list Claude sees. Put the key use case first.', source: 'https://code.claude.com/docs/en/skills' },
];

export default function HelpPage() {
  const tours = useMemo(() => loadTours(), []);
  const [params, setParams] = useSearchParams();
  const active = tours.find(t => t.id === params.get('tour')) ?? null;
  const close = () => setParams({});

  return (
    <>
      <h1>How it works</h1>
      <p className="page-subtitle">Short walkthroughs of the things you'll actually do in Hippo. Each step shows the real screen with the controls numbered.</p>
      <p className="muted small">Why Hippo: it's short for hippocampus, the part of the brain that stores memories. Claude starts every session with no memory of the last one, except what its config files tell it. Hippo is the one place to see and fix all of it.</p>

      {active ? <TourViewer key={active.id} tour={active} onClose={close} /> : (
        <div className="tour-cards">
          {tours.map(t => (
            <button key={t.id} className="tour-card" onClick={() => setParams({ tour: t.id })}>
              <img src={t.steps[0].image} alt="" />
              <strong>{t.title}</strong>
              <span className="muted small">{t.summary}</span>
              <span className="muted small">{t.steps.length} steps</span>
            </button>
          ))}
        </div>
      )}

      <h2>Reference</h2>

      <h2>The Map's four views</h2>
      <ul className="help-list">
        <li><strong><Link to="/map?view=tree">Tree</Link>:</strong> every file folder by folder, then skills by category, then the scripts and data files skills run. Pick anything for the detail panel: what it is, when it loads, its size, what it calls and what points to it.</li>
        <li><strong><Link to="/map?view=radial">Radial</Link>:</strong> the same files as a wheel. The Skills wheel draws an arc from each skill to the skills and tools it calls.</li>
        <li><strong><Link to="/map?view=layers">Layers</Link>:</strong> files sorted by when they load (always, per project, on demand, on events, never) for the folder you start in, with a meter for what's in context before you type.</li>
        <li><strong><Link to="/map?view=constellation">Constellation</Link>:</strong> a graph of skills, tools and instruction files. Bigger stars have more links; Orphans lights up files nothing points to.</li>
        <li><strong>Source</strong> badges say who added a skill or rule (from git) or a label you set. Folder icons, skill categories and labels are saved on this Mac only, never in the repo.</li>
      </ul>

      <h2>Where files come from</h2>
      <ul className="help-list">
        <li><strong>Global:</strong> <code>~/.claude</code> (CLAUDE.md, settings, rules, skills).</li>
        <li><strong>Projects:</strong> any folder up to three levels inside your home folder with a CLAUDE.md, AGENTS.md or <code>.claude</code> folder, plus every project Claude has saved memory for.</li>
        <li><strong>Skipped:</strong> node_modules, build folders, git worktrees, and Desktop, Documents, Downloads and Library.</li>
        <li><strong>AGENTS.md</strong> is the portable instructions file, read by Claude Code and other agents. Claude reads it only when no CLAUDE.md applies to that folder.</li>
      </ul>

      <h2>Size limits</h2>
      <p className="muted small">Gauges turn yellow at 80% of a limit and red past it. Each limit comes from the tool's own documentation.</p>
      <table className="data-table">
        <thead><tr><th>File</th><th>Limit</th><th>Why</th></tr></thead>
        <tbody>
          {LIMITS.map(l => (
            <tr key={l.file}>
              <td>{l.file}</td>
              <td>{l.limit}</td>
              <td>{l.why}<div className="gauge-source">{l.source}</div></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>File types</h2>
      <p className="muted small">What each kind of file is, when it loads and who decides: see <Link to="/concepts">Concepts</Link>.</p>

      <h2>Alerts</h2>
      <p className="muted small">Hippo checks every 5 minutes while it runs. You get a notification when a file gets worse (close to a limit, over it, or a new problem), and at most one daily summary after 9am while something still needs attention.</p>

      <h2>Saving</h2>
      <ul className="help-list">
        <li>Hippo only saves Claude config files inside your home folder.</li>
        <li>If a file changed on disk since you opened it, Hippo stops and asks before overwriting.</li>
        <li>Settings files must be valid JSON before they can be saved.</li>
        <li>Unsaved edits are kept while Hippo is open, even if you switch pages.</li>
      </ul>
    </>
  );
}
