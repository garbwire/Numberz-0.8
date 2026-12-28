/**
 * v1.1.1: looping cat / matrix-rain background video on the title screen only (public/splash/), a light poster,
 * no metadata in the art, and the /privacy route still working next to the new files.
 */
import { describe, expect, it } from 'vitest';
import { SPLASH_MP4, SPLASH_POSTER, SPLASH_WEBM } from '../src/ui/hud';
import pkg from '../package.json';

// node built-ins without @types/node (same trick as v11.test.ts)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);

describe('1.1.1 title-screen background', () => {
  it('version (now 1.2.2) and the subtitle "Math Matrix // BUILD 1.3" on the title screen and in the game', async () => {
    const { readFileSync } = await node('node:fs');
    expect(pkg.version).toBe('1.3.1');
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    expect(hud.match(/Math Matrix \/\/ BUILD 1\.3\.1['<]/g)?.length).toBe(2);
    expect(hud).not.toMatch(/Math Matrix \/\/ BUILD 1\.1/);
  });

  it('the three art files are in public/splash, small enough, and carry no encoder / personal metadata', async () => {
    const { readFileSync, statSync } = await node('node:fs');
    expect([SPLASH_WEBM, SPLASH_MP4, SPLASH_POSTER]).toEqual(['/numberz/splash/splash.webm', '/numberz/splash/splash.mp4', '/numberz/splash/splash-poster.webp']);
    for (const f of ['splash.webm', 'splash.mp4', 'splash-poster.webp']) {
      const p = `public/splash/${f}`;
      const size = statSync(p).size;
      expect(size).toBeLessThan(f.endsWith('.webp') ? 300 * 1024 : 2 * 1024 * 1024);
      const bytes: string = readFileSync(p).toString('latin1');
      expect(bytes).not.toMatch(/lavf|lavc|x264|libvpx|c[h]ris|g[a]rber/i);
    }
  });

  it('the title screen builds a muted, looping, inline <video> with WebM then MP4 and the poster; reduced motion = poster only', async () => {
    const { readFileSync } = await node('node:fs');
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    const attach = hud.slice(hud.indexOf('private attachSplashVideo'), hud.indexOf('private attachSplashVideo') + 3000);
    expect(attach).toContain("document.createElement('video')");
    expect(attach).toMatch(/v\.muted = true/);
    expect(attach).toMatch(/v\.loop = true/);
    expect(attach).toMatch(/v\.playsInline = true/);
    expect(attach).toContain('v.poster = SPLASH_POSTER');
    expect(attach.indexOf('[SPLASH_WEBM')).toBeLessThan(attach.indexOf('[SPLASH_MP4'));
    expect(attach).toContain("matchMedia?.('(prefers-reduced-motion: reduce)')");
    // the old title-screen rain canvas is gone (the video has the rain)
    expect(hud).not.toContain('splashrain');
  });

  it('leaving the title screen pauses the video and unloads its sources', async () => {
    const { readFileSync } = await node('node:fs');
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    const hide = hud.slice(hud.indexOf('  hideSplash() {'), hud.indexOf('  hideSplash() {') + 500);
    expect(hide).toContain('v.pause()');
    expect(hide).toContain("v.removeAttribute('src')");
  });

  it('the production server serves the splash files as themselves and /privacy still opens the privacy page', async () => {
    const fs = await node('node:fs');
    const os = await node('node:os');
    const pathM = await node('node:path');
    const http = await node('node:http');
    const handler = (await node('serve-handler')).default;
    const dir = fs.mkdtempSync(pathM.join(os.tmpdir(), 'numberz-dist111-'));
    fs.writeFileSync(pathM.join(dir, 'index.html'), '<title>GAME</title>');
    fs.copyFileSync('public/privacy.html', pathM.join(dir, 'privacy.html'));
    fs.mkdirSync(pathM.join(dir, 'splash'));
    for (const f of ['splash.webm', 'splash.mp4', 'splash-poster.webp']) fs.copyFileSync(`public/splash/${f}`, pathM.join(dir, 'splash', f));
    const conf = JSON.parse(fs.readFileSync('public/serve.json', 'utf8'));
    const server = http.createServer((req: unknown, res: unknown) => handler(req, res, { public: dir, ...conf }));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    try {
      for (const [p, type] of [['splash.webm', 'video/webm'], ['splash.mp4', 'video/mp4'], ['splash-poster.webp', 'image/webp']]) {
        const r = await fetch(`http://127.0.0.1:${port}/splash/${p}`);
        expect(r.status).toBe(200);
        expect(r.headers.get('content-type')).toContain(type);
        expect((await r.arrayBuffer()).byteLength).toBe(fs.statSync(`public/splash/${p}`).size);
      }
      const priv = await fetch(`http://127.0.0.1:${port}/privacy`);
      expect(await priv.text()).toContain('Privacy Statement');
    } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
