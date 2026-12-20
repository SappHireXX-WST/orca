import { spawn } from 'node:child_process'
import { access, open, readFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

export type CustomWorkbenchAutostartConfig = {
  url: string
  startCommand: string
  args: string[]
  cwd?: string
  logFile?: string
  autoStart: boolean
}

const DEFAULT_URL = 'http://127.0.0.1:8765/'
const PROBE_TIMEOUT_MS = 1500
let launchAttempted = false

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '::1')
    )
  } catch {
    return false
  }
}

export function getCustomWorkbenchConfigPath(): string {
  return path.join(os.homedir(), '.config', 'orca-custom', 'workbench.json')
}

export async function loadCustomWorkbenchConfig(
  configPath = getCustomWorkbenchConfigPath()
): Promise<CustomWorkbenchAutostartConfig | null> {
  const envStartCommand = process.env.ORCA_WORKBENCH_START_CMD?.trim()
  if (envStartCommand) {
    const envUrl = process.env.ORCA_WORKBENCH_URL?.trim() || DEFAULT_URL
    return {
      url: envUrl,
      startCommand: envStartCommand,
      args: [],
      logFile: process.env.ORCA_WORKBENCH_LOG_FILE?.trim() || undefined,
      autoStart: true
    }
  }

  let rawText: string
  try {
    rawText = await readFile(configPath, 'utf8')
  } catch {
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') {
    return null
  }
  const obj = parsed as Record<string, unknown>
  const startCommand = typeof obj.startCommand === 'string' ? obj.startCommand.trim() : ''
  if (!startCommand) {
    return null
  }
  const url = typeof obj.url === 'string' && obj.url.trim() ? obj.url.trim() : DEFAULT_URL
  const args = Array.isArray(obj.args)
    ? obj.args.filter((item): item is string => typeof item === 'string')
    : []
  const cwd = typeof obj.cwd === 'string' && obj.cwd.trim() ? obj.cwd.trim() : undefined
  const logFile =
    typeof obj.logFile === 'string' && obj.logFile.trim() ? obj.logFile.trim() : undefined
  const autoStart = obj.autoStart !== false
  return { url, startCommand, args, cwd, logFile, autoStart }
}

export async function probeLoopbackWorkbench(
  rawUrl: string,
  timeoutMs = PROBE_TIMEOUT_MS
): Promise<boolean> {
  if (!isLoopbackUrl(rawUrl)) {
    return false
  }
  const parsed = new URL(rawUrl)
  return await new Promise<boolean>((resolve) => {
    const req = http.get(
      {
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}` || '/',
        timeout: timeoutMs
      },
      (res) => {
        res.resume()
        resolve(typeof res.statusCode === 'number' && res.statusCode < 500)
      }
    )
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
    req.on('error', () => resolve(false))
  })
}

export async function ensureCustomWorkbenchRunning(options?: {
  configPath?: string
  probe?: (url: string) => Promise<boolean>
  launcher?: (config: CustomWorkbenchAutostartConfig) => Promise<boolean>
  force?: boolean
}): Promise<'skipped' | 'already-running' | 'started' | 'failed'> {
  if (launchAttempted && !options?.force) {
    return 'skipped'
  }
  const config = await loadCustomWorkbenchConfig(options?.configPath)
  if (!config || !config.autoStart || !isLoopbackUrl(config.url)) {
    return 'skipped'
  }
  launchAttempted = true

  const probeFn = options?.probe ?? probeLoopbackWorkbench
  if (await probeFn(config.url)) {
    return 'already-running'
  }

  if (options?.launcher) {
    return (await options.launcher(config)) ? 'started' : 'failed'
  }

  try {
    await access(config.startCommand)
  } catch {
    return 'failed'
  }

  let logHandle: Awaited<ReturnType<typeof open>> | null = null
  try {
    if (config.logFile) {
      logHandle = await open(config.logFile, 'a')
    }
    const stdio: ['ignore', number | 'ignore', number | 'ignore'] = logHandle
      ? ['ignore', logHandle.fd, logHandle.fd]
      : ['ignore', 'ignore', 'ignore']
    const child = spawn(config.startCommand, config.args, {
      cwd: config.cwd ?? path.dirname(config.startCommand),
      detached: true,
      stdio
    })
    child.unref()
    return 'started'
  } catch {
    return 'failed'
  } finally {
    if (logHandle) {
      await logHandle.close().catch(() => {})
    }
  }
}
