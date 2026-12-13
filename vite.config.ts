import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built game also works from a plain folder / USB stick
// at an event booth with no server and no network.
export default defineConfig({
  plugins: [react()],
  base: './',
});
