import { Routes, Route } from 'react-router-dom'
import TopBar from './components/layout/TopBar'
import Dashboard from './components/dashboard/Dashboard'
import InvestigationWorkspace from './components/investigation/InvestigationWorkspace'

export default function App() {
  return (
    <div className="app">
      <TopBar />
      <main style={{ paddingTop: 'var(--topbar-height)' }}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/investigation/:id" element={<InvestigationWorkspace />} />
        </Routes>
      </main>
    </div>
  )
}
