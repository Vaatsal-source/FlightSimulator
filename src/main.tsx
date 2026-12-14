import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource/rajdhani/500.css'
import '@fontsource/rajdhani/600.css'
import '@fontsource/rajdhani/700.css'
import './styles/global.css'
import App from './App'
import { applyPendingDestination } from './state/pendingDestination'
import { initRouter } from './state/router'

// Before the first paint: a page opened by a world switch starts on the screen it was switching to, not on the main menu.
applyPendingDestination()
// Every page has its own address: reopen the one in the address bar, and keep the bar in step with the screen.
initRouter()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
