import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInventory } from '../hooks/useInventory';
import { FileList } from '../components/FileList';
import { SessionMeter } from '../components/SessionMeter';
import { NewFileButtons } from '../components/NewFileForm';
import type { NewFileKind, Project } from '../lib/types';
import { needsAttention } from '../lib/format';

const TITLE = 'Claude';
const SUBTITLE = 'Claude Code reads these: CLAUDE.md, rules, skills, settings and memory. AGENTS.md only when no CLAUDE.md applies.';
const KINDS: NewFileKind[] = ['claudeRule', 'claudeSkill'];

function ProjectSection({ project, contextWindow, startOpen }: { project: Project; contextWindow: number; startOpen: boolean }) {
  const files = project.files;
  const flagged = files.filter(needsAttention).length;
  const session = project.claudeSession;

  return (
    <details className="project-section" open={startOpen}>
      <summary>
        <span className="project-name">{project.name}</span>
        <span className="muted small"> {files.length} file{files.length === 1 ? '' : 's'}</span>
        {flagged > 0 && <span className="badge badge-warn-count">{flagged} to review</span>}
      </summary>
      {!project.exists && (
        <p className="muted small">This folder no longer exists, but Claude still has memory saved for it. Review or delete those memories.</p>
      )}
      <SessionMeter tool={TITLE} session={session} contextWindow={contextWindow} />
      <FileList files={files} />
      <div className="section-actions">
        {project.exists && <NewFileButtons root={project.root} kinds={KINDS} />}
        {project.memorySlug && (
          <Link className="btn btn-ghost btn-small" to={`/memories/${encodeURIComponent(project.memorySlug)}`}>Manage memories</Link>
        )}
      </div>
    </details>
  );
}

export default function ToolView() {
  const { data, loading, error } = useInventory();
  const [filter, setFilter] = useState('');

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data) return null;

  const projects = data.projects
    .filter(p => p.files.length > 0)
    .filter(p => p.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <>
      <h1>{TITLE}</h1>
      <p className="page-subtitle">{SUBTITLE}</p>

      <section className="tool-section">
        <h2>Global <span className="muted small">applies to every project</span></h2>
        <FileList files={data.claudeGlobal} />
        <div className="section-actions"><NewFileButtons root={data.home} kinds={KINDS} /></div>
      </section>

      <section className="tool-section">
        <div className="section-head">
          <h2>Projects <span className="muted small">{projects.length}</span></h2>
          <input className="filter-input" placeholder="Filter projects" value={filter} onChange={e => setFilter(e.target.value)} />
        </div>
        {projects.length === 0 && <p className="empty-note">No projects with {TITLE} files{filter ? ' match that filter' : ''}.</p>}
        {projects.map(p => (
          <ProjectSection key={p.root} project={p} contextWindow={data.contextWindow} startOpen={filter.trim() !== '' && projects.length <= 3} />
        ))}
      </section>
    </>
  );
}
