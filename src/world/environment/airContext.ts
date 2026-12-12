import { createContext, useContext } from 'react'
import type { AirMass } from '../../simulation/airMass'

export const AirContext = createContext<AirMass | null>(null)

export function useAir(): AirMass {
  const air = useContext(AirContext)
  if (!air) throw new Error('Flight atmosphere is missing')
  return air
}
