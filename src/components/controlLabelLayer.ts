/**
 * The labels of the cockpit's controls in the training mode: little HTML tags on a layer over the picture, each kept on its control's place on the screen.
 * The 3D side (CockpitModel) projects the controls and hands the positions over each frame; the tags are moved directly (no React render per frame).
 */

import { labelStyle } from './departureStyle'

export interface LabelItem {
  id: string
  text: string
  x: number
  y: number
  /** The control to use now: shown larger, in amber. */
  current: boolean
  emergency: boolean
}

let layer: HTMLElement | null = null
const tags = new Map<string, HTMLDivElement>()

export function registerLabelLayer(el: HTMLElement | null): void {
  layer = el
  tags.clear()
  if (el) el.replaceChildren()
}

/** Show these labels (and take away every other one). Overlapping tags are dropped, the current one first. */
export function setControlLabels(items: readonly LabelItem[]): void {
  if (!layer) return
  const placed: { x: number; y: number }[] = []
  const keep = new Set<string>()
  const ordered = [...items].sort((a, b) => Number(b.current) - Number(a.current))
  for (const it of ordered) {
    if (placed.some((p) => Math.abs(p.x - it.x) < 74 && Math.abs(p.y - it.y) < 20)) continue
    placed.push({ x: it.x, y: it.y })
    keep.add(it.id)
    let tag = tags.get(it.id)
    if (!tag) {
      tag = document.createElement('div')
      tag.className = 'cl'
      layer.appendChild(tag)
      tags.set(it.id, tag)
    }
    if (tag.dataset.text !== it.text || tag.dataset.cur !== String(it.current)) {
      tag.dataset.text = it.text
      tag.dataset.cur = String(it.current)
      tag.textContent = it.current ? `${it.text} · NOW` : it.text
    }
    Object.assign(tag.style, labelStyle(it.current, it.emergency))
    tag.style.transform = `translate(${Math.round(it.x)}px, ${Math.round(it.y)}px) translate(-50%, -150%)`
  }
  for (const [id, tag] of tags) {
    if (!keep.has(id)) {
      tag.remove()
      tags.delete(id)
    }
  }
}
