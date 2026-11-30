import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BUILTIN_USERS, ensureBuiltinUsers } from './builtin-users.js'
import { migrateWithClient } from './db-schema.js'
import { hashPassword, verifyPassword } from './password.js'

describe('ensureBuiltinUsers', () => {
  const url = process.env.TEST_DATABASE_URL!
  if (!url || !new URL(url).pathname.includes('_test_')) {
    throw new Error('只允许专用测试数据库')
  }
  const schema = `builtin_${randomUUID().replaceAll('-', '')}`
  const admin = new pg.Client({ connectionString: url })
  const database = new pg.Pool({
    connectionString: url,
    options: `-c search_path=${schema}`,
  })

  beforeAll(async () => {
    await admin.connect()
    await admin.query(`CREATE SCHEMA ${schema}`)
    const client = await database.connect()
    try {
      await migrateWithClient(client)
    } finally {
      client.release()
    }
  })

  afterAll(async () => {
    await database.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  })

  it('创建三个内置账号，重复执行不覆盖已有密码', async () => {
    await ensureBuiltinUsers(database)
    const rows = (
      await database.query(
        'SELECT account, password_hash, name FROM users ORDER BY account',
      )
    ).rows
    expect(rows.map(row => row.account)).toEqual(['admin', 'dev', 'test'])
    for (const user of BUILTIN_USERS) {
      const row = rows.find(item => item.account === user.account)!
      expect(row.name).toBe(user.name)
      expect(verifyPassword(user.password, row.password_hash)).toBe(true)
    }

    const customHash = hashPassword('other-pass')
    await database.query(
      "UPDATE users SET password_hash=$1 WHERE account='admin'",
      [customHash],
    )
    await ensureBuiltinUsers(database)
    const adminRow = (
      await database.query(
        "SELECT password_hash FROM users WHERE account='admin'",
      )
    ).rows[0]
    expect(adminRow.password_hash).toBe(customHash)
    expect(verifyPassword('other-pass', adminRow.password_hash)).toBe(true)
    expect(
      (await database.query('SELECT account FROM users')).rowCount,
    ).toBe(3)
  })
})
