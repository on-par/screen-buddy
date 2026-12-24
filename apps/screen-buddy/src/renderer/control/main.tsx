import '@vitejs/plugin-react/preamble' // dev fast refresh without an inline script the CSP would block
import '@fontsource-variable/geist'
import '@fontsource-variable/inter'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/bricolage-grotesque'
import './tokens.css'
import './styles.css'
import './build.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
else console.warn('[screen-buddy] control-mount failed code=NO_ROOT')
