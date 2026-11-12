import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    globals: true,
    // The first render of a page pulls in the whole navigation and icon set; with many files running in
    // parallel (and on small CI runners) that can pass vitest's 5 second default without anything being wrong.
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
