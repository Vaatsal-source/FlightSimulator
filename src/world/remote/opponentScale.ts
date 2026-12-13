import { MathUtils } from 'three'

/** Ease in the close-pass visual boost, keeping ground contact and distant silhouettes unchanged. */
export function opponentScale(distance: number, height: number) {
  const near = 1 - MathUtils.smoothstep(distance, 60, 650)
  return 1 + 0.35 * near * MathUtils.smoothstep(height, 5, 45)
}

export function opponentTagScale(distance: number) {
  return 1.12 - 0.44 * MathUtils.smoothstep(distance, 100, 1800)
}
