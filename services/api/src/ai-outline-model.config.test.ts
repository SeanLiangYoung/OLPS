import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function resolveTsxCli(): string {
  const local = path.join(apiRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  if (fs.existsSync(local)) {
    return local
  }
  const workspace = path.join(apiRoot, '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs')
  if (fs.existsSync(workspace)) {
    return workspace
  }
  throw new Error(`找不到 tsx CLI: ${local}`)
}

async function loadAiModelConfigInSubprocess(env: NodeJS.ProcessEnv): Promise<{
  aiModel: string
  aiOutlineModel: string
}> {
  const script = path.join(apiRoot, 'src/test-support/print-config-ai-models.ts')
  const tsxCli = resolveTsxCli()
  const child = spawn(process.execPath, [tsxCli, script], {
    cwd: apiRoot,
    env: {
      ...process.env,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const { stdout, stderr, exitCode } = await new Promise<{
    stdout: string
    stderr: string
    exitCode: number | null
  }>((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('exit', (code) => {
      resolve({ stdout, stderr, exitCode: code })
    })
  })

  if (exitCode !== 0) {
    throw new Error(`加载 config 子进程失败 code=${exitCode}\n${stderr}`)
  }

  return JSON.parse(stdout.trim()) as {
    aiModel: string
    aiOutlineModel: string
  }
}

function baseEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL ?? '',
    AI_MODEL: '',
    AI_OUTLINE_MODEL: '',
    ...overrides,
  }
}

describe('appConfig.aiOutlineModel', () => {
  it('未设置 AI_OUTLINE_MODEL 时回退到 AI_MODEL', async () => {
    const loaded = await loadAiModelConfigInSubprocess(
      baseEnv({
        AI_MODEL: 'custom-base-model',
      }),
    )
    expect(loaded.aiModel).toBe('custom-base-model')
    expect(loaded.aiOutlineModel).toBe('custom-base-model')
  })

  it('未设置 AI_OUTLINE_MODEL 且未设置 AI_MODEL 时回退到默认 deepseek-v4-pro', async () => {
    const loaded = await loadAiModelConfigInSubprocess(baseEnv())
    expect(loaded.aiModel).toBe('deepseek-v4-pro')
    expect(loaded.aiOutlineModel).toBe('deepseek-v4-pro')
  })

  it('设置 AI_OUTLINE_MODEL 时使用该值，不覆盖 aiModel', async () => {
    const loaded = await loadAiModelConfigInSubprocess(
      baseEnv({
        AI_MODEL: 'custom-base-model',
        AI_OUTLINE_MODEL: 'outline-only-model',
      }),
    )
    expect(loaded.aiModel).toBe('custom-base-model')
    expect(loaded.aiOutlineModel).toBe('outline-only-model')
  })
})
