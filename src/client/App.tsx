import { useEffect } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { allFiles, useInventory } from './hooks/useInventory';
import { needsAttention } from './lib/format';
import Overview from './pages/Overview';
import ToolView from './pages/ToolView';
import Editor from './pages/Editor';
import MemoryBrowser from './pages/MemoryBrowser';
import HelpPage from './pages/HelpPage';
import SearchPage from './pages/SearchPage';
import GuidesPage from './pages/GuidesPage';
import ConceptsPage from './pages/ConceptsPage';
import PortablePage from './pages/PortablePage';
import OntologyPage from './pages/OntologyPage';
import hippoLogo from './hippo-logo.svg';
import MapPage from './pages/MapPage';
import ComposerPage from './pages/ComposerPage';
import SimulatorPage from './pages/SimulatorPage';
import ClaudeChainPage from './pages/ClaudeChainPage';
import { WelcomeTour } from './components/WelcomeTour';

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : '');

export default function App() {
  const { data } = useInventory();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const flagged = data ? allFiles(data).filter(needsAttention).length : 0;

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src={hippoLogo} alt="" className="sidebar-logo" />
          <h2>Hippo</h2>
        </div>
        <p className="subtitle">Claude Code config</p>
        <nav>
          <NavLink to="/" end className={navClass}>
            Overview {flagged > 0 && <span className="nav-count">{flagged}</span>}
          </NavLink>
          <NavLink to="/claude" className={navClass}>Claude</NavLink>
          <NavLink to="/map" className={navClass}>Map</NavLink>
          <NavLink to="/composer" className={navClass}>Skill Composer</NavLink>
          <NavLink to="/simulator" className={navClass}>Session Simulator</NavLink>
          <NavLink to="/chain" className={navClass}>Claude Chain</NavLink>
          <NavLink to="/search" className={navClass}>Search</NavLink>
          <div className="section-label">Help</div>
          <NavLink to="/concepts" className={navClass}>Concepts</NavLink>
          <NavLink to="/portable" className={navClass}>Take it elsewhere</NavLink>
          <NavLink to="/ontology" className={navClass}>Ontology</NavLink>
          <NavLink to="/guides" className={navClass}>Guides</NavLink>
          <NavLink to="/help" className={navClass}>How it works</NavLink>
        </nav>
      </aside>

      <WelcomeTour />
      <main className="main-content">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/claude" element={<ToolView />} />
          <Route path="/skills" element={<Navigate to="/map?select=skills" replace />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/composer" element={<ComposerPage />} />
          <Route path="/simulator" element={<SimulatorPage />} />
          <Route path="/chain" element={<ClaudeChainPage />} />
          <Route path="/edit" element={<Editor />} />
          <Route path="/memories/:slug" element={<MemoryBrowser />} />
          <Route path="/concepts" element={<ConceptsPage />} />
          <Route path="/portable" element={<PortablePage />} />
          <Route path="/ontology" element={<OntologyPage />} />
          <Route path="/guides" element={<GuidesPage />} />
          <Route path="/help" element={<HelpPage />} />
        </Routes>
      </main>
    </div>
  );
}
