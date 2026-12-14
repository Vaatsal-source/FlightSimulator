/** What the visitor has asked the inspect camera to do since the last frame (the menu writes it, the scene reads and clears it). */
export const orbitInput = { dyaw: 0, dpitch: 0, dzoom: 0 }

export function clearOrbitInput(): void {
  orbitInput.dyaw = 0
  orbitInput.dpitch = 0
  orbitInput.dzoom = 0
}
