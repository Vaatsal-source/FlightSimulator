/**
 * Which map this page (or terrain worker) is running: the main island or the Warzone island. The Warzone map is a different
 * world with its own terrain and airports, chosen when the page loads (`?world=war`); the terrain worker is started from its own entry file that sets `__FLYSIM_WORLD__` first.
 * Everything that differs between the two reads this one constant.
 */

const g = globalThis as { __FLYSIM_WORLD__?: string; location?: { search?: string } }

export const IS_WAR_WORLD: boolean =
  g.__FLYSIM_WORLD__ === 'war' ||
  (typeof g.location?.search === 'string' && new URLSearchParams(g.location.search).get('world') === 'war')
