import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  resolve: {
    alias: {
      '@/api/client': fileURLToPath(new URL('./src/liveApi.ts', import.meta.url)),
      '@/hermes': fileURLToPath(new URL('./src/liveApi.ts', import.meta.url)),
      '@/store/voice-prefs': fileURLToPath(new URL('./src/liveApi.ts', import.meta.url)),
      '@/lib': fileURLToPath(new URL('../hermes-agent-main/apps/desktop/src/lib', import.meta.url)),
    },
  },
  base: './',
  plugins: [
    {
      name: 'hermes-bot-microphone',
      enforce: 'pre',
      transform(code, id) {
        // The bundled transports open the microphone themselves. Share our device preference without changing upstream.
        if (
          !id.replaceAll('\\', '/').includes('/apps/desktop/src/lib/') ||
          !code.includes('navigator.mediaDevices.getUserMedia(')
        )
          return
        return (
          "import {microphone as botMicrophone} from '/src/desktopPrefs'\n" +
          code.replaceAll('navigator.mediaDevices.getUserMedia(', 'botMicrophone(')
        )
      },
    },
    react({ babel: { plugins: [['@stylexjs/babel-plugin', { runtimeInjection: true, dev: false }]] } }),
  ],
  build: { chunkSizeWarningLimit: 1800 },
})
