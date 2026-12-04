/**
 * Dynamic Expo config: everything lives in app.json; this only adds build-time options.
 *
 * FORGE_BASE_URL (e.g. "/forge") sets experiments.baseUrl for the GitHub Pages web export
 * (scripts/build-pwa.mjs), so asset URLs, router links and deep links are served under
 * https://<user>.github.io/forge/. Without it (`expo start --web`, native builds, tests) the app
 * is served from "/" exactly as before.
 */
module.exports = ({ config }) => {
  const base = (process.env.FORGE_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!base) return config;
  return { ...config, experiments: { ...config.experiments, baseUrl: base.startsWith('/') ? base : `/${base}` } };
};
