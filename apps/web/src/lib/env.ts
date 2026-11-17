/**
 * ONE switch decides which build this is: VITE_APP_ENV = "dev" | "production".
 *   dev         -> staging/beta: Beta Guide + feedback, environment banner, demo-login hints, diagnostics.
 *   production  -> clean, professional: none of the above.
 * Anything that is not exactly "dev" (case-sensitive) is treated as production, so a missing or mistyped value can
 * never leak beta UI into the live app.
 * Build with:  npm run build:dev   (mode "dev")    |    npm run build   (mode "production")
 */
export type AppEnv = 'dev' | 'production';
// Exact match on purpose ('dev' only). The literal comparison also lets the bundler delete dev-only code from production builds.
export const IS_DEV_ENV: boolean = import.meta.env.VITE_APP_ENV === 'dev';
export const APP_ENV: AppEnv = IS_DEV_ENV ? 'dev' : 'production';

export const APP_NAME = 'FMID Digital Register';
export const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '';

/** Every environment-specific behaviour lives here; components read these flags, never APP_ENV directly. */
export const features = {
  betaGuide: IS_DEV_ENV,          // /beta page + nav link + feedback form
  envBanner: IS_DEV_ENV,          // amber "DEV environment" strip
  demoLoginHint: IS_DEV_ENV,      // demo account list on the login page
  rawAuthErrors: IS_DEV_ENV,      // show the technical sign-in error next to the friendly one
} as const;
