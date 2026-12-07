import { defineConfig } from 'vite';

export default defineConfig({
  // schemat operacji, polecenie systemowe i zestaw testowy leżą poza folderem app (wspólne z testami)
  server: { fs: { allow: ['..'] } },
});
