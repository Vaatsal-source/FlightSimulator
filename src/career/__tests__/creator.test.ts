import { describe, expect, it } from 'vitest'
import { withCreatorLicences } from '../creator'
import { emptyProgress } from '../types'

describe('creator licences', () => {
  it('gives the creator the commercial and airline licences, and nobody else', () => {
    const mine = withCreatorLicences(emptyProgress(), 'Maverick')
    for (const id of ['ppl', 'ir', 'cpl', 'atpl']) expect(id in mine.certifications).toBe(true)
    expect(mine.xp).toBe(0)
    expect(Object.keys(withCreatorLicences(emptyProgress(), 'Someone').certifications)).toEqual([])
  })
})
