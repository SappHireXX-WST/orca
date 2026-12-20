import type { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'
import { registerHostFrameNavigationGuard } from './host-frame-navigation-guard'
import { installPrivilegedWindowNavigationPolicy } from './privileged-window-navigation'
import { hardenPluginFrameGuestPreferences } from './plugin-frame-guest-preferences'
import { installNativeChatVisualGuestTheme } from '../../host/native-chat-visual-guest-theme'
import {
  admitPluginFrameAttach,
  attachPluginFrameGuest,
  isPluginFramePartition
} from '../../plugins/panels/guest-isolation/plugin-frame-guest-registry'
import { whenBrowserHubLoaded } from '../../browser/hub/browser-hub-loader'
import { CUSTOM_WORKBENCH_PARTITION } from '../../../shared/browser/browser-session-partition'
import type { BrowserWebviewHostPolicy } from './browser-webview-host-policy'

function isAdmissibleCustomWorkbenchAttach(partition: string, src: string): boolean {
  if (partition !== CUSTOM_WORKBENCH_PARTITION) {
    return false
  }
  try {
    const parsed = new URL(src)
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

export function installMainWindowWebviewSecurity(mainWindow: BrowserWindow): void {
  const host = mainWindow.webContents
  installNativeChatVisualGuestTheme(mainWindow)
  installPrivilegedWindowNavigationPolicy(host)
  // Why: plugin panels are frames of this renderer; same IP-handling fence as doc preview guests.
  host.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // Install containment before any plugin/chat srcdoc frame is created.
  registerHostFrameNavigationGuard(host)

  let browserPolicy: BrowserWebviewHostPolicy | null = null
  const stopWaiting = whenBrowserHubLoaded((hub) => {
    if (!host.isDestroyed()) {
      browserPolicy = hub.installBrowserWebviewHostPolicy(mainWindow)
    }
  })
  host.once('destroyed', stopWaiting)

  const pluginFrameGuestPreload = join(
    resolveMainBundleDir(__dirname),
    'plugin-frame-guest-preload.js'
  )
  let pendingCustomWorkbenchAttaches = 0

  host.on('will-attach-webview', (event, webPreferences, params) => {
    const partition = typeof webPreferences.partition === 'string' ? webPreferences.partition : ''
    const src = typeof params.src === 'string' ? params.src : ''
    if (partition === CUSTOM_WORKBENCH_PARTITION) {
      if (!isAdmissibleCustomWorkbenchAttach(partition, src)) {
        event.preventDefault()
        return
      }
      pendingCustomWorkbenchAttaches += 1
      delete params.preload
      delete (webPreferences as Record<string, unknown>).preload
      delete (webPreferences as Record<string, unknown>).preloadURL
      delete webPreferences.additionalArguments
      webPreferences.nodeIntegration = false
      webPreferences.nodeIntegrationInSubFrames = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
      webPreferences.webSecurity = true
      webPreferences.allowRunningInsecureContent = false
      webPreferences.partition = CUSTOM_WORKBENCH_PARTITION
      return
    }
    // Plugin partitions are their own rule: never a browser guest, never another plugin's origin.
    if (isPluginFramePartition(partition)) {
      if (!admitPluginFrameAttach(partition, src)) {
        event.preventDefault()
        return
      }
      hardenPluginFrameGuestPreferences(webPreferences, pluginFrameGuestPreload, partition)
      delete params.preload
      delete params.allowpopups
      return
    }
    // Browser, document and extension guests attach only after the IPC that minted them loaded the hub.
    if (!browserPolicy) {
      event.preventDefault()
      return
    }
    browserPolicy.willAttach(event, webPreferences, params)
  })

  host.on('did-attach-webview', (_event, guest) => {
    if (pendingCustomWorkbenchAttaches > 0) {
      pendingCustomWorkbenchAttaches -= 1
      guest.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) {
          void import('electron').then(({ shell }) => shell.openExternal(url))
        }
        return { action: 'deny' }
      })
      return
    }
    if (attachPluginFrameGuest(guest, host)) {
      return
    }
    browserPolicy?.didAttach(guest)
  })
}
