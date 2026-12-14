import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The build MODE decides the environment, so a forgotten .env value can never mix them up:
  //   vite --mode dev / vite build --mode dev   -> VITE_APP_ENV=dev        (Beta Guide, DEV banner, demo hints)
  //   vite build (mode production)               -> VITE_APP_ENV=production (clean build)
  //   any other mode                             -> production (fail safe)
  process.env.VITE_APP_ENV = mode === 'dev' ? 'dev' : 'production'
  return { plugins: [react()] }
})
