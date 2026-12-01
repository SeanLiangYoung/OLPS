import { describe, expect, it } from 'vitest'
import { PACKAGE_NAME } from '../src/index.js'

describe('@olps/page-scoring scaffold', () => {
  it('exports a stable package identity', () => {
    expect(PACKAGE_NAME).toBe('@olps/page-scoring')
  })
})
