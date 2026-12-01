import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from "react-error-boundary";
import { Analytics } from '@vercel/analytics/react';

import App from './App.tsx'
import { ErrorFallback } from './ErrorFallback.tsx'
import '@fontsource/crimson-pro/400.css'
import '@fontsource/crimson-pro/600.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/700.css'
import "./main.css"
import "./styles/theme.css"
import "./index.css"

async function bootstrap() {
  const isPlantStageGrid =
    typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mg:plant-stage-grid') === '1'

  if (isPlantStageGrid) {
    const { PlantStageGridCapture } = await import('./components/capture/PlantStageGridCapture.tsx')
    createRoot(document.getElementById('root')!).render(
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <PlantStageGridCapture />
        <Analytics />
      </ErrorBoundary>,
    )
    return
  }

  const legalPath = window.location.pathname
  const { normalizeLegalPath } = await import('./pages/legal-content.ts')
  if (normalizeLegalPath(legalPath)) {
    const { LegalSitePage } = await import('./pages/LegalSitePage.tsx')
    createRoot(document.getElementById('root')!).render(
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <LegalSitePage path={legalPath} />
      </ErrorBoundary>,
    )
    return
  }

  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary FallbackComponent={ErrorFallback}>
      <App />
      <Analytics />
    </ErrorBoundary>,
  )
}

void bootstrap()
