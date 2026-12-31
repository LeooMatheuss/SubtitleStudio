import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { AuthGate } from './components/AuthGate';
import { DashboardPage } from './pages/DashboardPage';
import { ImportPage } from './pages/ImportPage';
import { QueuePage } from './pages/QueuePage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { VideosPage } from './pages/VideosPage';
import { ModelsPage } from './pages/ModelsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <AuthGate>
      <div className="flex h-full">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-6xl px-4 py-6 md:px-8">
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/novo" element={<ImportPage />} />
              <Route path="/fila" element={<QueuePage />} />
              <Route path="/legendados" element={<VideosPage />} />
              <Route path="/projetos" element={<ProjectsPage />} />
              <Route path="/projetos/:id" element={<ProjectDetailPage />} />
              <Route path="/modelos" element={<ModelsPage />} />
              <Route path="/configuracoes" element={<SettingsPage />} />
            </Routes>
          </div>
        </main>
      </div>
      </AuthGate>
    </BrowserRouter>
  );
}
