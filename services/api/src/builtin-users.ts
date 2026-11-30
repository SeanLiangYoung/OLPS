import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { hashPassword } from './password.js'

export const BUILTIN_USERS = [
  { account: 'admin', password: '123456', name: 'Admin' },
  { account: 'dev', password: '123456', name: 'Dev' },
  { account: 'test', password: '123456', name: 'Test' },
] as const

/** 确保内置开发账号存在；已存在的同名账号不改动密码 */
export async function ensureBuiltinUsers(
  database: Pick<pg.Pool, 'query'>,
): Promise<void> {
  for (const user of BUILTIN_USERS) {
    const existing = await database.query(
      'SELECT 1 FROM users WHERE account=$1',
      [user.account],
    )
    if (existing.rowCount) continue
    const now = new Date().toISOString()
    await database.query(
      `INSERT INTO users(user_id, account, password_hash, name, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        randomUUID(),
        user.account,
        hashPassword(user.password),
        user.name,
        now,
        now,
      ],
    )
  }
}
