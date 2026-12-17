import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from 'react-error-boundary'
import { Analytics } from '@vercel/analytics/react'

import App from './App.tsx'
import { ErrorFallback } from './ErrorFallback.tsx'
import '@fontsource/crimson-pro/400.css'
import '@fontsource/crimson-pro/600.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/700.css'
import './main.css'
import './styles/theme.css'
import './index.css'

const KNOWN_APP_PATHS = new Set(['/', '/garden', '/walk', '/timeline', '/clusters', '/bloom', '/explore'])

function isKnownAppPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  return KNOWN_APP_PATHS.has(normalized)
}

async function bootstrap() {
  const rootEl = document.getElementById('root')
  if (!rootEl) return

  const isPlantStageGrid =
    typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mg:plant-stage-grid') === '1'

  if (isPlantStageGrid) {
    const { PlantStageGridCapture } = await import('./components/capture/PlantStageGridCapture.tsx')
    createRoot(rootEl).render(
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <PlantStageGridCapture />
        <Analytics />
      </ErrorBoundary>,
    )
    return
  }

  const currentPath = window.location.pathname
  const { normalizeLegalPath } = await import('./pages/legal-content.ts')
  if (normalizeLegalPath(currentPath)) {
    const { LegalSitePage } = await import('./pages/LegalSitePage.tsx')
    createRoot(rootEl).render(
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <LegalSitePage path={currentPath} />
      </ErrorBoundary>,
    )
    return
  }

  if (!isKnownAppPath(currentPath)) {
    const { NotFoundPage } = await import('./pages/NotFoundPage.tsx')
    createRoot(rootEl).render(
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <NotFoundPage path={currentPath} />
      </ErrorBoundary>,
    )
    return
  }

  createRoot(rootEl).render(
    <ErrorBoundary FallbackComponent={ErrorFallback}>
      <App />
      <Analytics />
    </ErrorBoundary>,
  )
}

void bootstrap()
