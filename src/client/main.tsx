import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { InventoryProvider } from './hooks/useInventory';
import { SkillUsageProvider } from './hooks/useSkillUsage';
import '@picocss/pico/css/pico.min.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <InventoryProvider>
        <SkillUsageProvider>
          <App />
        </SkillUsageProvider>
      </InventoryProvider>
    </HashRouter>
  </React.StrictMode>
);
