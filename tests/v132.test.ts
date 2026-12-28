// @ts-ignore node built-in used by vitest
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';

const src = (rel: string) => readFile(new URL('../' + rel, import.meta.url), 'utf8');

describe('1.3.2 condensed title menu', () => {
  it('version 1.3.2 and BUILD 1.3.2 on the title screen and in the game', async () => {
    expect(pkg.version).toBe('1.3.2');
    const hud = await src('src/ui/hud.ts');
    expect(hud.split('Math Matrix // BUILD 1.3.2').length - 1).toBe(2);
    expect(hud).not.toContain('BUILD 1.3.1');
  });

  it('the main menu has exactly 4 buttons: STORY, SANDBOX, SURVIVAL, SETTINGS (no separate NEW buttons)', async () => {
    const hud = await src('src/ui/hud.ts');
    const menu = hud.slice(hud.indexOf('private renderSplashMenu('), hud.indexOf('private renderSplashChoice('));
    const classes = [...menu.matchAll(/<button class="btn (\w+)">/g)].map((m) => m[1]);
    expect(classes).toEqual(['story', 'sandbox', 'survival', 'settings']);
    expect(hud).not.toMatch(/class="btn new(story|sandbox|survival)"/);
  });

  it('a mode with a save opens CONTINUE (small detail line) / NEW GAME / BACK in the same menu box', async () => {
    const hud = await src('src/ui/hud.ts');
    const choice = hud.slice(hud.indexOf('private renderSplashChoice('), hud.indexOf('  hideSplash() {'));
    const classes = [...choice.matchAll(/<button class="btn (\w+)">/g)].map((m) => m[1]);
    expect(classes).toEqual(['cont', 'newgame', 'back']);
    expect(choice).toContain('CONTINUE' + '$' + '{small(`' + '$' + '{saved}`)}');
    expect(choice).toContain("menu.querySelector('.back')!.addEventListener('click', () => this.renderSplashMenu(mode));");
    // the panel is drawn into the existing .menu box, so the logo / menu layout rules are unchanged
    expect(choice).toContain("el?.querySelector<HTMLElement>('.menu')");
  });

  it('the choice panel shows only when that mode has a save; with no save the mode starts a new game straight away', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain('if (saved) this.renderSplashChoice(mode, saved);');
    expect(hud).toContain('else startNew();');
    // no-save actions are the old menu-button actions
    expect(hud).toContain("pick('story', story, () => { this.hideSplash(); this.actions.startStory(false); })");
    expect(hud).toContain("pick('sandbox', sandbox, () => this.showSandbox())");
    expect(hud).toContain("pick('survival', survival, () => { this.hideSplash(); this.actions.startSurvival(false); })");
  });

  it('NEW GAME keeps the existing overwrite confirm for each mode', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain("this.confirm('NEW STORY?', 'Erase your story progress and restart at Stage 1', 'NEW STORY', () => { this.hideSplash(); this.actions.startStory(true); })");
    expect(hud).toContain("this.confirm('NEW SANDBOX?', 'Erase your saved sandbox and start a new one.', 'NEW SANDBOX', () => this.showSandbox())");
    expect(hud).toContain("this.confirm('NEW SURVIVAL?', 'Erase your saved Survival run and start fresh at Wave 1?', 'NEW SURVIVAL', () => { this.hideSplash(); this.actions.startSurvival(true); })");
  });

  it('Escape on the choice panel goes back to the 4-button menu, unless a confirm or Settings is on top', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain("if (e.key !== 'Escape' || this.splashEl !== el || !this.splashChoice || this.overlay) return;");
    expect(hud).toContain("window.addEventListener('keydown', this.splashEsc, true);");
    expect(hud).toContain("window.removeEventListener('keydown', this.splashEsc, true);");
  });

  it('keeps the /numberz/ asset paths and the /privacy link', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain("'/numberz/splash/splash-poster.webp'");
    expect(hud).toContain('<a class="privlink" href="/privacy"');
    expect(await src('vite.config.ts')).toContain("'/numberz/'");
  });
});
