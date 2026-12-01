import { describe, expect, it } from 'vitest'
import { resolvePhase1Urgency } from '../src/index.js'

describe('resolvePhase1Urgency', () => {
  it('maps score boundaries to urgency levels', () => {
    expect(resolvePhase1Urgency(49).level).toBe('critical')
    expect(resolvePhase1Urgency(64).level).toBe('high')
    expect(resolvePhase1Urgency(79).level).toBe('medium')
    expect(resolvePhase1Urgency(80).level).toBe('low')
  })
})
