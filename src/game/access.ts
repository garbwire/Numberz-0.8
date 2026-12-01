/**
 * The title-screen password (v0.7, Chris's request): the game asks for it once per browser, then remembers it.
 * This only keeps casual visitors out. It is client-side: anyone who reads the page's code can get past it.
 */
export const PASSWORD = 'Sunday';
export const ACCESS_KEY = 'numberz.access.v1';

/** Exact match, ignoring spaces at either end ("Sunday", " Sunday " pass; "sunday" does not). */
export function checkPassword(typed: string): boolean {
  return typed.trim() === PASSWORD;
}
export function hasAccess(store: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): boolean {
  try { return store?.getItem(ACCESS_KEY) === 'ok'; } catch { return false; }
}
export function grantAccess(store: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
  try { store?.setItem(ACCESS_KEY, 'ok'); } catch { /* storage blocked: asked again next visit */ }
}
