import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * v1.1: the privacy page is a plain file (public/privacy.html → dist/privacy.html). This little plugin makes the short
 * address /privacy open it in `npm run dev` and `npm run preview` too. In production, `serve` reads dist/serve.json
 * (from public/serve.json), which sends /privacy to privacy.html before the "everything else → the game" fallback.
 */
const privacyRoute = (): Plugin => {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    if (req.url && /^\/privacy\/?(\?.*)?$/.test(req.url)) req.url = '/privacy.html';
    next();
  };
  return {
    name: 'numberz-privacy-route',
    configureServer(server) { server.middlewares.use(rewrite); },
    configurePreviewServer(server) { server.middlewares.use(rewrite); },
  };
};

export default defineConfig({ plugins: [privacyRoute()] });
