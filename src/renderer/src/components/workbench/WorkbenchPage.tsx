import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Home,
  LayoutDashboard,
  RefreshCw,
  RotateCcw
} from 'lucide-react'
import { CUSTOM_WORKBENCH_PARTITION } from '../../../../shared/browser/browser-session-partition'
import { ORCA_BROWSER_GUEST_WEB_PREFERENCES_ATTRIBUTE } from '../../../../shared/browser/guest-lifecycle/browser-guest-web-preferences'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useWebviewDragPassthroughActive } from '@/components/browser-pane/host-guest/drag/use-webview-drag-passthrough-active'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import {
  DEFAULT_WORKBENCH_URL,
  normalizeWorkbenchUrl,
  readSavedWorkbenchUrl,
  saveWorkbenchUrl
} from './workbench-url'

type WorkbenchWebviewElement = HTMLElement & {
  src: string
  reload: () => void
  goBack: () => void
  goForward: () => void
  canGoBack: () => boolean
  canGoForward: () => boolean
  getURL: () => string
  loadURL: (url: string) => Promise<void>
}

type DidFailLoadEvent = Event & {
  errorCode?: number
  errorDescription?: string
  validatedURL?: string
  isMainFrame?: boolean
}

export default function WorkbenchPage({ active }: { active: boolean }): React.JSX.Element {
  const [homeUrl, setHomeUrl] = useState<string>(() => readSavedWorkbenchUrl())
  const [urlInput, setUrlInput] = useState<string>(() => readSavedWorkbenchUrl())
  const [loading, setLoading] = useState<boolean>(true)
  const [canGoBack, setCanGoBack] = useState<boolean>(false)
  const [canGoForward, setCanGoForward] = useState<boolean>(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [autoRetryCount, setAutoRetryCount] = useState<number>(0)
  const webviewRef = useRef<WorkbenchWebviewElement | null>(null)
  const dragPassthrough = useWebviewDragPassthroughActive()
  const isWebClient = isWebClientLocation()
  const closeWorkbenchPage = appStoreActions.closeWorkbenchPage

  const syncNavState = useCallback(() => {
    const el = webviewRef.current
    if (!el) {
      return
    }
    try {
      setCanGoBack(typeof el.canGoBack === 'function' ? el.canGoBack() : false)
      setCanGoForward(typeof el.canGoForward === 'function' ? el.canGoForward() : false)
      if (typeof el.getURL === 'function') {
        const current = el.getURL()
        if (current) {
          setUrlInput(current)
        }
      }
    } catch {
      // Guest may not be attached yet.
    }
  }, [])

  useEffect(() => {
    const el = webviewRef.current
    if (!el || isWebClient) {
      return
    }
    const handleStartLoading = (): void => {
      setLoading(true)
      setLoadError(null)
    }
    const handleStopLoading = (): void => {
      setLoading(false)
      setAutoRetryCount(0)
      syncNavState()
    }
    const handleNavigate = (): void => {
      setLoadError(null)
      syncNavState()
    }
    const handleFailLoad = (event: Event): void => {
      const failEvent = event as DidFailLoadEvent
      if (failEvent.isMainFrame === false || failEvent.errorCode === -3) {
        return
      }
      setLoading(false)
      const reason = failEvent.errorDescription || `错误码 ${failEvent.errorCode ?? '未知'}`
      setLoadError(reason)
    }
    el.addEventListener('did-start-loading', handleStartLoading)
    el.addEventListener('did-stop-loading', handleStopLoading)
    el.addEventListener('did-finish-load', handleStopLoading)
    el.addEventListener('dom-ready', handleStopLoading)
    el.addEventListener('did-navigate', handleNavigate)
    el.addEventListener('did-navigate-in-page', handleNavigate)
    el.addEventListener('did-fail-load', handleFailLoad)
    return () => {
      el.removeEventListener('did-start-loading', handleStartLoading)
      el.removeEventListener('did-stop-loading', handleStopLoading)
      el.removeEventListener('did-finish-load', handleStopLoading)
      el.removeEventListener('dom-ready', handleStopLoading)
      el.removeEventListener('did-navigate', handleNavigate)
      el.removeEventListener('did-navigate-in-page', handleNavigate)
      el.removeEventListener('did-fail-load', handleFailLoad)
    }
  }, [isWebClient, syncNavState])

  const handleReload = useCallback(() => {
    setLoadError(null)
    setAutoRetryCount(0)
    const el = webviewRef.current
    if (el && typeof el.reload === 'function') {
      try {
        el.reload()
        return
      } catch {
        // Fall through to resetting src.
      }
    }
    if (el) {
      el.src = homeUrl
    }
  }, [homeUrl])

  useEffect(() => {
    if (!active || !loadError || isWebClient || autoRetryCount >= 5) {
      return
    }
    const timer = window.setTimeout(() => {
      setAutoRetryCount((count) => count + 1)
      const el = webviewRef.current
      if (el && typeof el.loadURL === 'function') {
        void el.loadURL(homeUrl).catch(() => {})
      } else if (el && typeof el.reload === 'function') {
        try {
          el.reload()
        } catch {
          // Ignore transient guest reload errors during cold boot.
        }
      }
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [active, autoRetryCount, homeUrl, isWebClient, loadError])

  const handleGoHome = useCallback(() => {
    setLoadError(null)
    setUrlInput(homeUrl)
    const el = webviewRef.current
    if (el && typeof el.loadURL === 'function') {
      void el.loadURL(homeUrl).catch(() => {})
    }
  }, [homeUrl])

  const handleResetDefaultUrl = useCallback(() => {
    saveWorkbenchUrl(DEFAULT_WORKBENCH_URL)
    setHomeUrl(DEFAULT_WORKBENCH_URL)
    setUrlInput(DEFAULT_WORKBENCH_URL)
    setLoadError(null)
    const el = webviewRef.current
    if (el && typeof el.loadURL === 'function') {
      void el.loadURL(DEFAULT_WORKBENCH_URL).catch(() => {})
    }
  }, [])

  const handleUrlSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const normalized = normalizeWorkbenchUrl(urlInput)
      if (!normalized) {
        return
      }
      saveWorkbenchUrl(normalized)
      setHomeUrl(normalized)
      setUrlInput(normalized)
      setLoadError(null)
      const el = webviewRef.current
      if (el && typeof el.loadURL === 'function') {
        void el.loadURL(normalized).catch(() => {})
      }
    },
    [urlInput]
  )

  const handleOpenExternal = useCallback(() => {
    const target = normalizeWorkbenchUrl(urlInput) ?? homeUrl
    const openUrl = window.api?.shell?.openUrl
    if (typeof openUrl === 'function') {
      void openUrl(target)
    } else {
      window.open(target, '_blank', 'noopener,noreferrer')
    }
  }, [homeUrl, urlInput])

  const handleGoBack = useCallback(() => {
    const el = webviewRef.current
    if (el && typeof el.goBack === 'function' && canGoBack) {
      el.goBack()
    }
  }, [canGoBack])

  const handleGoForward = useCallback(() => {
    const el = webviewRef.current
    if (el && typeof el.goForward === 'function' && canGoForward) {
      el.goForward()
    }
  }, [canGoForward])

  const webviewStyle: React.CSSProperties = {
    display: 'flex',
    flex: 1,
    width: '100%',
    height: '100%',
    border: 'none',
    ...(dragPassthrough ? { pointerEvents: 'none' } : {})
  }

  return (
    <div
      inert={!active}
      aria-hidden={!active}
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-1 flex-col',
        !active && 'pointer-events-none absolute inset-0 invisible -z-10'
      )}
    >
      <RailPage>
        <RailPageHeader
          title={
            <span className="inline-flex items-center gap-2">
              <LayoutDashboard className="size-4 text-muted-foreground" aria-hidden />
              <span>工作台</span>
            </span>
          }
          close={{
            label: '关闭工作台',
            tooltip: '返回上一视图',
            onClose: closeWorkbenchPage
          }}
          actions={
            <div className="flex min-w-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-toolbar"
                    disabled={!canGoBack}
                    onClick={handleGoBack}
                    aria-label="后退"
                  >
                    <ArrowLeft className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  后退
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-toolbar"
                    disabled={!canGoForward}
                    onClick={handleGoForward}
                    aria-label="前进"
                  >
                    <ArrowRight className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  前进
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-toolbar"
                    onClick={handleReload}
                    aria-label="刷新工作台"
                  >
                    <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  刷新工作台
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-toolbar"
                    onClick={handleGoHome}
                    aria-label="回到工作台首页"
                  >
                    <Home className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  回到工作台首页
                </TooltipContent>
              </Tooltip>
              <form onSubmit={handleUrlSubmit} className="mx-1 hidden sm:flex items-center">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(event) => setUrlInput(event.target.value)}
                  aria-label="工作台地址"
                  placeholder={DEFAULT_WORKBENCH_URL}
                  className="h-7 w-56 rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground outline-none transition-colors focus:border-ring focus:bg-background"
                />
              </form>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-toolbar"
                    onClick={handleOpenExternal}
                    aria-label="在浏览器中打开"
                  >
                    <ExternalLink className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  在浏览器中打开
                </TooltipContent>
              </Tooltip>
            </div>
          }
        />
        <RailPageBody className="relative">
          {isWebClient ? (
            <iframe
              src={homeUrl}
              title="个人工作台"
              className="flex min-h-0 w-full flex-1 border-0 bg-background"
            />
          ) : (
            <webview
              ref={(node: HTMLElement | null) => {
                webviewRef.current = node as WorkbenchWebviewElement | null
              }}
              partition={CUSTOM_WORKBENCH_PARTITION}
              webpreferences={ORCA_BROWSER_GUEST_WEB_PREFERENCES_ATTRIBUTE}
              src={homeUrl}
              title="个人工作台"
              className="flex min-h-0 h-full w-full flex-1 border-0 bg-background"
              style={webviewStyle}
            />
          )}
          {loadError ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background/95 p-6 text-center backdrop-blur-xs">
              <LayoutDashboard className="size-8 text-muted-foreground" aria-hidden />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-foreground">
                  {autoRetryCount < 5 ? '正在等待本地工作台服务启动…' : '暂时无法连接到本地工作台'}
                </h2>
                <p className="max-w-md text-xs text-muted-foreground">
                  目标地址：<code className="rounded bg-muted px-1.5 py-0.5">{urlInput}</code>（
                  {loadError}）。
                  {autoRetryCount < 5
                    ? `正在自动重试（第 ${autoRetryCount + 1}/5 次）…`
                    : '请确认本机工作台服务已启动后重试。'}
                </p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Button type="button" size="sm" onClick={handleReload}>
                  <RefreshCw className="mr-1.5 size-3.5" />
                  重新连接
                </Button>
                {homeUrl !== DEFAULT_WORKBENCH_URL ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleResetDefaultUrl}>
                    <RotateCcw className="mr-1.5 size-3.5" />
                    恢复默认地址
                  </Button>
                ) : null}
                <Button type="button" variant="outline" size="sm" onClick={handleOpenExternal}>
                  <ExternalLink className="mr-1.5 size-3.5" />
                  浏览器打开
                </Button>
              </div>
            </div>
          ) : null}
        </RailPageBody>
      </RailPage>
    </div>
  )
}
