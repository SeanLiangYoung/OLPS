import { describe, expect, it } from 'vitest'
import { normalizeText } from '../src/index.js'

describe('normalizeText', () => {
  it('lowercases, strips tags, and collapses punctuation to spaces', () => {
    expect(normalizeText('<b>Mini-Excavator</b> &amp; Parts')).toBe('mini excavator parts')
  })

  it('decodes common HTML entities before normalizing', () => {
    expect(normalizeText('A&#39;s &quot;quote&quot;')).toBe('a s quote')
  })
})
