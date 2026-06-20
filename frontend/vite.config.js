import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Read the backend URL from environment, fallback to localhost for native running
const backendUrl = process.env.BACKEND_URL || 'http://localhost:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: backendUrl,
        changeOrigin: true,
      }
    }
  }
})

