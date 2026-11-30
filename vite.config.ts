import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')

  return {
    plugins: [react()],
    server: {
      watch: {
        usePolling: env.VITE_USE_POLLING === 'true',
        interval: 1500,
        // Only watch frontend source files — avoids polling backend/,
        // .git/, .venv/, dist/ over the slow Docker Desktop bind mount.
        ignored: [
          '**/node_modules/**',
          '**/.git/**',
          '**/.venv/**',
          '**/venv/**',
          '**/backend/**',
          '**/dist/**',
          '**/__pycache__/**',
          '**/docs/**',
        ],
      },
    },
  }
})
