import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ensureCustomWorkbenchRunning,
  loadCustomWorkbenchConfig
} from './custom-workbench-autostart'

describe('custom-workbench-autostart', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    delete process.env.ORCA_WORKBENCH_START_CMD
    delete process.env.ORCA_WORKBENCH_URL
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
  })

  it('skips when no local config exists', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-wb-missing-'))
    tempDirs.push(dir)
    const missing = path.join(dir, 'workbench.json')
    expect(await loadCustomWorkbenchConfig(missing)).toBeNull()
    expect(await ensureCustomWorkbenchRunning({ configPath: missing, force: true })).toBe('skipped')
  })

  it('does not relaunch when loopback workbench is already running', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-wb-running-'))
    tempDirs.push(dir)
    const configPath = path.join(dir, 'workbench.json')
    await writeFile(
      configPath,
      JSON.stringify({
        url: 'http://127.0.0.1:8765/',
        startCommand: '/tmp/start-workbench.sh',
        autoStart: true
      }),
      'utf8'
    )
    const launcher = vi.fn(async () => true)
    const result = await ensureCustomWorkbenchRunning({
      configPath,
      probe: async () => true,
      launcher,
      force: true
    })
    expect(result).toBe('already-running')
    expect(launcher).not.toHaveBeenCalled()
  })

  it('launches workbench when offline and configured for loopback url', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-wb-offline-'))
    tempDirs.push(dir)
    const configPath = path.join(dir, 'workbench.json')
    await writeFile(
      configPath,
      JSON.stringify({
        url: 'http://127.0.0.1:8765/',
        startCommand: '/tmp/start-workbench.sh',
        logFile: '/tmp/personal-workbench.log',
        autoStart: true
      }),
      'utf8'
    )
    const launcher = vi.fn(async () => true)
    const result = await ensureCustomWorkbenchRunning({
      configPath,
      probe: async () => false,
      launcher,
      force: true
    })
    expect(result).toBe('started')
    expect(launcher).toHaveBeenCalledTimes(1)
  })

  it('refuses non-loopback url for safety', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-wb-remote-'))
    tempDirs.push(dir)
    const configPath = path.join(dir, 'workbench.json')
    await writeFile(
      configPath,
      JSON.stringify({
        url: 'https://example.com/',
        startCommand: '/tmp/start-workbench.sh',
        autoStart: true
      }),
      'utf8'
    )
    const launcher = vi.fn(async () => true)
    const result = await ensureCustomWorkbenchRunning({
      configPath,
      probe: async () => false,
      launcher,
      force: true
    })
    expect(result).toBe('skipped')
    expect(launcher).not.toHaveBeenCalled()
  })
})
