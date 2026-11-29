import { defineConfig } from 'vitest/config'

export default defineConfig({
  // allowedHosts: a temporary Cloudflare tunnel, so a phone off this Wi-Fi can open the app for the demo video.
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'] },
  build: { target: 'esnext' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts', 'tools/**/*.test.ts'],
  },
})
