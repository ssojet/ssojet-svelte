import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    restoreMocks: true,
    projects: [
      {
        // The browser: components and state, in jsdom, compiled for the client.
        plugins: [svelte(), svelteTesting()],
        test: {
          name: 'client',
          environment: 'jsdom',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.ssr.test.ts'],
          restoreMocks: true,
          setupFiles: ['test/setup.ts'],
        },
      },
      {
        // The server: everything compiled for SSR and rendered with svelte/server, no DOM.
        plugins: [svelte()],
        test: {
          name: 'ssr',
          environment: 'node',
          include: ['test/**/*.ssr.test.ts'],
          restoreMocks: true,
        },
      },
    ],
  },
})
