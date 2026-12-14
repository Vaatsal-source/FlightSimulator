import { Component, type ReactNode } from 'react'

/** If the 3D background fails (no WebGL, a driver error), the menu keeps its photograph and carries on: nothing is shown to the player. */
export class SilentBoundary extends Component<{ children: ReactNode; onError?(): void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error): void {
    console.warn('Menu background unavailable, using the photograph:', error.message)
    this.props.onError?.()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
