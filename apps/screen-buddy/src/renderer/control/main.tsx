import '@vitejs/plugin-react/preamble' // dev fast refresh without an inline script the CSP would block
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

function App() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', color: '#f1f0f5', padding: 40 }}>
      <h1>Screen Buddy</h1>
      <p>Control window. The output window shows a solid colour.</p>
    </main>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>)
else console.warn('[screen-buddy] control-mount failed code=NO_ROOT')
