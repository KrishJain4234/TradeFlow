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
        ignored: [
          '**/node_modules/**',
          '**/.git/**',
          '**/.venv/**',
          '**/backend/**',
          '**/dist/**',
          '**/__pycache__/**',
          '**/docs/**',
        ],
      },
    },
  }
})
