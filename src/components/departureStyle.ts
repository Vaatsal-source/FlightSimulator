import type { CSSProperties } from 'react'

/**
 * The look of the departure's dialogue boxes, buttons and tags. Kept as inline styles (the stylesheet only adds the fade-in), so that the boxes look the
 * same whatever else is loaded: a dark, softly rounded box, a small orange name above bold white text, and key-cap buttons.
 */
const BOX: CSSProperties = {
  boxSizing: 'border-box',
  background: 'rgba(20, 18, 16, 0.84)',
  border: '1px solid rgba(255, 255, 255, 0.08)',
  borderRadius: 14,
  boxShadow: '0 6px 24px rgba(0, 0, 0, 0.35)',
  color: '#fff',
  fontFamily: 'inherit',
  lineHeight: 1.35,
  backdropFilter: 'blur(5px)',
}

export const ROLE_COLOUR = { atc: '#f2a65a', fo: '#9be28f', so: '#f2a65a', me: '#ffd36e', cab: '#e9a8ff' } as const

export const style = {
  card: { ...BOX, position: 'absolute', left: 12, top: 372, width: 'min(380px, calc(100vw - 24px))', padding: '12px 16px 13px', zIndex: 6, pointerEvents: 'auto' } as CSSProperties,
  top: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 2 } as CSSProperties,
  step: { fontSize: '0.8rem', color: '#f2a65a', letterSpacing: '0.02em', whiteSpace: 'nowrap' } as CSSProperties,
  title: { margin: '2px 0 3px', fontSize: '1.25rem', fontWeight: 700, color: '#fff' } as CSSProperties,
  text: { margin: 0, fontSize: '0.95rem', color: 'rgba(255,255,255,0.82)' } as CSSProperties,
  progress: { width: '100%', height: 7, marginTop: 9, accentColor: '#f2a65a' } as CSSProperties,
  notice: { margin: '9px 0 0', padding: '6px 10px', borderRadius: 8, background: 'rgba(120, 200, 120, 0.16)', color: '#c9f2c9', fontSize: '0.85rem' } as CSSProperties,
  noticeBad: { margin: '9px 0 0', padding: '6px 10px', borderRadius: 8, background: 'rgba(230, 90, 70, 0.25)', color: '#ffc2b8', fontSize: '0.85rem' } as CSSProperties,
  actions: { display: 'flex', gap: 8, alignItems: 'center' } as CSSProperties,
  /** A button like the hints bar's: the name, and its key as a key cap. */
  button: { all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.82rem', color: 'rgba(255,255,255,0.78)', padding: '2px 4px', borderRadius: 6 } as CSSProperties,
  buttonOn: { color: '#f2a65a' } as CSSProperties,
  keycap: { font: '600 0.72rem/1.2 ui-monospace, Consolas, monospace', padding: '1px 6px', border: '1px solid rgba(255,255,255,0.35)', borderRadius: 5, background: 'rgba(255,255,255,0.06)', color: '#fff' } as CSSProperties,
  caption: { ...BOX, position: 'fixed', left: 'max(50%, calc(410px + min(310px, (100vw - 430px) / 2)))', bottom: 190, transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'min(620px, calc(100vw - 430px))', padding: '9px 22px 11px', textAlign: 'center', pointerEvents: 'none', zIndex: 25 } as CSSProperties,
  captionWho: { display: 'block', fontSize: '0.8rem', marginBottom: 1 } as CSSProperties,
  captionText: { fontSize: '1.08rem', fontWeight: 600 } as CSSProperties,
  tip: { ...BOX, position: 'fixed', padding: '6px 12px', fontSize: '0.85rem', fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase', pointerEvents: 'none', zIndex: 30, borderColor: 'rgba(242, 166, 90, 0.55)' } as CSSProperties,
  tipEmergency: { borderColor: 'rgba(255, 90, 80, 0.85)' } as CSSProperties,
  toast: { ...BOX, position: 'fixed', left: '50%', bottom: 150, transform: 'translateX(-50%)', padding: '7px 16px', fontSize: '0.92rem', pointerEvents: 'none', zIndex: 30 } as CSSProperties,
  muteButton: { ...BOX, position: 'fixed', right: 14, bottom: 232, padding: '5px 12px', fontSize: '0.8rem', cursor: 'pointer', zIndex: 24, pointerEvents: 'auto', opacity: 0.85 } as CSSProperties,
  /** The crew's buttons (voices, approach): a row of small pills in the column under the airspeed box. */
  controls: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: 'max-content', gap: 6, pointerEvents: 'none' } as CSSProperties,
  pill: { ...BOX, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '5px 14px 5px 6px', borderRadius: 999, fontSize: '0.82rem', fontWeight: 600, letterSpacing: '0.02em', cursor: 'pointer', pointerEvents: 'auto', whiteSpace: 'nowrap' } as CSSProperties,
  pillIcon: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 24, borderRadius: '50%', background: 'rgba(255,255,255,0.12)', fontSize: '0.8rem' } as CSSProperties,
  pillAccent: { borderColor: 'rgba(242, 166, 90, 0.7)', background: 'rgba(60, 38, 14, 0.88)' } as CSSProperties,
  pillOff: { color: 'rgba(255,255,255,0.6)' } as CSSProperties,
  intro: { ...BOX, position: 'fixed', top: 56, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 2, padding: '9px 22px 10px', textAlign: 'center', fontSize: '0.95rem', color: 'rgba(255,255,255,0.8)', zIndex: 6, pointerEvents: 'none', maxWidth: 'min(620px, calc(100vw - 60px))' } as CSSProperties,
  introTitle: { fontSize: '1.05rem', color: '#fff' } as CSSProperties,
  layer: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 20, overflow: 'hidden' } as CSSProperties,
} as const

/** The inline style of a training label's tag. */
export function labelStyle(current: boolean, emergency: boolean): Partial<CSSStyleDeclaration> {
  return {
    position: 'absolute',
    left: '0',
    top: '0',
    padding: current ? '2px 8px' : '1px 7px',
    borderRadius: '6px',
    background: emergency ? 'rgba(40, 8, 6, 0.82)' : 'rgba(20, 18, 16, 0.8)',
    border: `1px solid ${emergency ? 'rgba(255, 90, 80, 0.85)' : current ? '#f2a65a' : 'rgba(255, 255, 255, 0.28)'}`,
    color: emergency ? '#ffd0cb' : current ? '#ffd9a8' : '#fff',
    font: `${current ? 700 : 600} ${current ? '0.78rem' : '0.7rem'}/1.35 inherit`,
    whiteSpace: 'nowrap',
  }
}
