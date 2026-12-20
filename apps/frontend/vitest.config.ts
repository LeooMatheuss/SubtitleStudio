import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Testes de componentes (TEST-003): jsdom + Testing Library, sem servidor nem navegador real.
export default mergeConfig(viteConfig, defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.tsx'],
    setupFiles: ['tests/setup.ts'],
  },
}));
