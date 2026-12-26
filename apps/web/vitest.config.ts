import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    // Opt-in clock shift (CLOCK_SHIFT_DAYS) to check for tests tied to today's real date.
    setupFiles: ['./src/test/clockShift.ts', './src/test/queryClient.tsx'],
    env: {
      VITE_API_BASE_URL: '',
      VITE_SOCKET_URL: '',
    },
  },
});
