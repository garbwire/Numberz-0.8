import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * v1.1: the privacy page is a plain file (public/privacy.html → dist/privacy.html). This little plugin makes the short
 * address /privacy (or /numberz/privacy, since the base is /numberz/) open it in `npm run dev` and `npm run preview` too. In production, `serve` reads dist/serve.json
 * (from public/serve.json), which sends /privacy to privacy.html before the "everything else → the game" fallback.
 */
const privacyRoute = (): Plugin => {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    const path = (req.url ?? '').split('?')[0];
    if (/^\/(?:numberz\/)?privacy\/?$/.test(path)) req.url = '/numberz/privacy.html';
    next();
  };
  return {
    name: 'numberz-privacy-route',
    configureServer(server) { server.middlewares.use(rewrite); },
    configurePreviewServer(server) { server.middlewares.use(rewrite); },
  };
};

export default defineConfig({ base: '/numberz/', plugins: [privacyRoute()] });
