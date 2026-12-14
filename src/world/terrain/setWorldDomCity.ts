/** Runs first in the domcity map's terrain worker: the worker has no page URL, so this tells it which world it builds. */
;(globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__ = 'domcity'
