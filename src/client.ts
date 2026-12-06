/**
 * dsh-bloom-theme —— 浏览器半侧。
 *
 * 功能：
 *   1. 注入 Bloom 4 主题色 CSS（mist / cinnabar / petal / ripple），通过
 *      body[data-bloom-variant="..."] 切换；默认 mist。
 *   2. 注入顶栏切换器（4 个圆形色块按钮），点击切换 variant 并写 localStorage
 *      （DSH 第三方主题选择是进程内扩展，README 明确：远程浏览器无持久化，
 *       loopback 用 localStorage 是官方姿态）。
 *
 * 配色映射（来自 typora-Bloom-theme root-*.css，oklch）：
 *   mist    (240 蓝灰)   accent 50%0.08 → 暗 72%0.12
 *   cinnabar( 25 朱砂)   accent 55%0.18 → 暗 72%0.12
 *   petal   (350 花瓣)   accent 64%0.22 → 暗 75%0.18
 *   ripple  (195 涟漪)   accent 62%0.12 → 暗 75%0.12
 *
 * 设计：mist 完整覆盖（alias 主色 + 灰阶 + 状态 + markdown + specific 组件）;
 *       其它 3 变体覆盖 accent + bg/text/surface + specific 组件（继承 mist 的
 *       灰阶骨架，主色和背景调性变，布局/字号/间距不动）——保持视觉一致性 +
 *       一目了然的主色差异。
 *
 * 变量体系（来自 dsh-client-ui-theme/lib/styles/design-platform.css）：
 *   --dsw-alias-*    语义别名（文字/背景/边框/按钮/状态/markdown/滚动条）
 *   --dsw-specific-* 具体组件（消息气泡/侧栏/输入区/菜单/选择器/tip）
 *   必须两层都接管，否则气泡、侧栏、输入区会回落到 DSH 默认的蓝灰调，
 *   跟 Bloom 色板打架——这正是「换了色还是丑」的根源。
 */


/** package.json 的 immediately 保证 loader 激活；所有页面副作用由 apply 的 effect 持有。 */
import { PLUGIN_ID, PLUGIN_VERSION, REPO_URL, REPO_API_URL } from './meta.js'
import { buildBloomCSS } from './tokens.js'
import { COMPONENT_CSS } from './css/component.js'
import { GLASS_CSS } from './css/glass.js'
import { BACKGROUND_CSS } from './css/background.js'
import { BUTTON_CSS } from './css/button.js'
import { ADAPTIVE_CSS } from './css/adaptive.js'
import { SURFACES_CSS } from './css/surfaces.js'
import { applyMotion, injectCSS, readMotion, readVariant, watchThinkTags } from './dom.js'
import { initAppearanceSync, bindHostTheme, notifyAppearanceChange, type HostThemeService } from './appearance.js'
import { applyThemeTokens, type HostThemeTokenService } from './theme-tokens.js'
import { applyVariant, onVariantChange, SWITCHER_CSS } from './switcher.js'
import { startRotation } from './rotation.js'
import { initAmbience } from './ambience.js'
import { applyComposerTransparency, initGlassMode } from './glass.js'
import { createBloomDecorations, type HostReact } from './ui.js'
import { registerBloomSettings } from './settings.js'
import { initTypingGlow } from './typing.js'
import { checkUpdate, fetchForkVersion, cmpVersion, setVersionUpdatesActive } from './version.js'
import { teardownBloom } from './teardown.js'
import { collectDiagnostics, copyDiagnostics } from './diagnostics.js'
import { bindBloomInspect } from './inspect.js'
import { tr, LANG_CHANGE_EVENT, bindLocale, DICTS, LOCALE_NS } from './lang.js'

/**
 * 鼠标跟随光斑（v0.15 唯一的亮点）。
 *
 * 性能：mousemove 每秒可能触发 60+ 次，每次写两个 CSS var（CPU 几乎为零，
 * GPU 用 background-position 插值，文本不重绘）。
 * 退出时（变体切换到非 aurora/cinnabar / 切走标签页）解绑监听 —— 不留幽灵。
 */
function watchCursorGlow() {
  if (window.__dshBloomCursorBound__) return
  window.__dshBloomCursorBound__ = true

  let raf = 0
  const write = (x, y) => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      const root = document.documentElement
      root.style.setProperty('--bloom-cursor-x', `${x * 100}%`)
      root.style.setProperty('--bloom-cursor-y', `${y * 100}%`)
    })
  }

  const onMove = (e) => {
    const v = document.body?.dataset.bloomVariant
    if (v !== 'aurora' && v !== 'cinnabar') return
    write(e.clientX / window.innerWidth, e.clientY / window.innerHeight)
  }
  window.addEventListener('pointermove', onMove, { passive: true })
  window.__dshBloomCursorOff__ = () => {
    window.removeEventListener('pointermove', onMove)
    if (raf) cancelAnimationFrame(raf)
    window.__dshBloomCursorBound__ = false
    window.__dshBloomCursorOff__ = undefined
  }
}

function installSkin(): () => void {
  let disposed = false
  const controller = new AbortController()
  const boot = () => {
    if (disposed) return
    const variant = readVariant()
    injectCSS(buildBloomCSS(), 'bloom.css')
    injectCSS(COMPONENT_CSS, 'components.css')
    injectCSS(GLASS_CSS + BACKGROUND_CSS + BUTTON_CSS, 'glass.css')
    injectCSS(ADAPTIVE_CSS + SURFACES_CSS, 'adaptive.css')
    injectCSS(SWITCHER_CSS, 'switcher.css')
    document.body.dataset.bloomVariant = variant
    startRotation(applyVariant)
    applyMotion(readMotion())
    applyComposerTransparency()
    initAppearanceSync()
    initAmbience()
    window.__dshBloomGlassOff__ ??= initGlassMode()
    setVersionUpdatesActive(true)
    void checkUpdate(controller.signal)
    watchThinkTags()
    watchCursorGlow()
    window.__BLOOM_DEBUG__ = { dump: collectDiagnostics, copy: () => copyDiagnostics() }
  }
  if (document.body) boot()
  else document.addEventListener('DOMContentLoaded', boot, { once: true })
  return () => {
    disposed = true
    controller.abort()
    document.removeEventListener('DOMContentLoaded', boot)
    teardownBloom()
  }
}

/** A failure whose text is one of our own dictionary keys; host diagnostics stay verbatim. */
class UpdateFailure extends Error {
  constructor(readonly key: string, readonly localizable: boolean) { super(key) }
}
type UpdateOutcome = {
  application: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'
  error?: { code: string; diagnostic?: string }
}
type PluginUpdateResult = { to: string; step: 'check' | 'remove' | 'install'; result: UpdateOutcome; restore?: UpdateOutcome }
type RemoteUpdateResult = { ok: true; value: PluginUpdateResult } | { ok: false; error: { message: string } }
let pluginManager: {
  listBundles?: () => Promise<{ ok: true; value: { name: string; update?: string; source?: string }[] } | { ok: false }>
  updateBundle?: (name: string, version: string, options: { spec: string }) => Promise<RemoteUpdateResult>
} | null = null
let canUpdateFromFork = false
let layout: { selectPanel(id: string): void } | null = null
let refreshUpdateCapability: (() => void) | undefined

function bindPluginManager(ctx: any) {
  if (typeof ctx?.inject !== 'function') return
  // ⚠️ 两个名字都要声明：cordis 里 `remote.pluginManager` 不会顺带声明父服务 `remote`，
  //   只写后者时 `scope.remote` 会抛 without inject（宿主自己的插件面板也是两个都列）。
  ctx.inject(['remote', 'remote.pluginManager'], (scope: any) => {
    const service = scope?.remote?.pluginManager
    if (typeof service?.updateBundle !== 'function' || typeof service?.listBundles !== 'function') return
    scope.effect(() => {
      let active = true
      pluginManager = service
      canUpdateFromFork = false
      void (async () => {
        try {
          const bundles = await service.listBundles()
          if (!active || pluginManager !== service || !bundles?.ok) return
          const bloom = bundles.value.find(bundle => bundle.name === PLUGIN_ID)
          const [repository, ref] = bloom?.source?.split('#') ?? []
          const source = repository?.replace(/^git\+/i, '').replace(/^github:/i, 'https://github.com/').replace(/\.git$/i, '')
          canUpdateFromFork = bloom?.update === 'git' && source === REPO_URL && /^[0-9a-f]{40}$/i.test(ref ?? '')
          refreshUpdateCapability?.()
        } catch { /* 旧版或不支持 Git 更新的宿主保留手动安装入口。 */ }
      })()
      return () => {
        active = false
        if (pluginManager === service) {
          pluginManager = null
          canUpdateFromFork = false
          refreshUpdateCapability?.()
        }
      }
    })
  })
}

/** 检查 fork 主分支上的版本，检查失败时不影响主题加载。 */
function installUpdateCheck(host: HTMLElement) {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  let disposed = false
  const controller = new AbortController()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (!disposed) fn()
    }, ms)
    timers.add(timer)
    return timer
  }

  const CHECK_TTL_MS = 24 * 60 * 60 * 1000
  const LS_LAST = 'dsh-bloom-fork-update-check'      // { at, latest } 上次检查
  const LS_DISMISSED = 'dsh-bloom-update-dismissed' // 已关闭的版本号
  let latestCommit: string | null = null
  const updateSpec = () => `git+${REPO_URL}.git#${latestCommit}`
  const updateCmd = () => `dsh plugin --profile your-profile add ${updateSpec()}`
  const changelogUrl = () => `${REPO_URL}/blob/${latestCommit}/CHANGELOG.md`

  const ls = {
    get(k) { try { return window.localStorage.getItem(k) } catch { return null } },
    set(k, v) { try { window.localStorage.setItem(k, v) } catch {} },
  }

  const isDesktopHost = () => typeof (window as any).dshDesktop !== 'undefined'
    || typeof (window as any).dshDesktopBoot !== 'undefined'
    || location.protocol === 'dsh-app:' || /Electron/i.test(navigator.userAgent)
  let bannerVersion: string | null = null
  let outcome: { kind: 'available' | 'installing' | 'installed' | 'failed'; version?: string; restart?: boolean; reason?: string; localizableReason?: boolean } = { kind: 'available' }
  const refreshCapability = () => {
    if (outcome.kind === 'available' && bannerVersion && document.getElementById('dsh-bloom-update-banner')) showBanner(bannerVersion, true)
  }
  refreshUpdateCapability = refreshCapability
  const onLanguageChange = () => {
    if (bannerVersion && document.getElementById('dsh-bloom-update-banner')) showBanner(bannerVersion, true)
  }
  window.addEventListener(LANG_CHANGE_EVENT, onLanguageChange)

  function showBanner(latest, refresh = false) {
    if (disposed || !document.body) return
    const existing = document.getElementById('dsh-bloom-update-banner')
    if (existing && !refresh) return
    const dismissed = ls.get(LS_DISMISSED)
    if (dismissed === latest) return

    const isDesktop = isDesktopHost()
    const canUpdate = canUpdateFromFork && !!pluginManager?.updateBundle
    const canOpenPlugins = typeof layout?.selectPanel === 'function'

    if (bannerVersion !== latest) outcome = { kind: 'available' }
    bannerVersion = latest
    const el = existing || document.createElement('div')
    el.id = 'dsh-bloom-update-banner'
    el.setAttribute('role', 'status')
    el.innerHTML = `
      <style>
        /* ⚠️ 这里的颜色**只准用真实存在的 token**。
           原先写的是 var(--bloom-glass-bg, rgba(255,255,255,0.72)) 和
           var(--bloom-tx, inherit) —— 这两个变量**从来没被定义过**，于是：
             背景 fallback 成 rgba(255,255,255,0.72)（一个「亮色」假设的浅白底）
             文字 fallback 成 inherit（继承 DSH 暗色主题的近白色）
           浅白底 + 近白字，实测标题 1.62:1、命令框 1.93:1、「（当前 x.y.z）」
           叠了 opacity:.65 只剩 1.38:1 —— 不是「有点淡」，是几乎不可读。

           这块样式是内联 <style>，不在 src/css/ 里，所以 CSS 常量白名单和视觉审计
           都没扫到它 —— 它烂了很久没人发现，正因为它躲在闸门外面。
           现在一律走 --dsw-alias-* / --bloom-*（都是 tokens.ts 里真实定义的，
           且已按明暗分档），不再自造变量名。 */
        #dsh-bloom-update-banner{position:fixed;right:20px;bottom:20px;z-index:2147483000;
          max-width:340px;padding:14px 16px;border-radius:14px;
          background:color-mix(in oklch,var(--dsw-alias-bg-layer-1,#fff),transparent 12%);
          backdrop-filter:blur(18px) saturate(1.3);-webkit-backdrop-filter:blur(18px) saturate(1.3);
          border:1px solid var(--bloom-hairline,rgba(146,168,179,0.35));
          box-shadow:var(--bloom-shadow,0 10px 30px rgba(0,0,0,0.18));
          font:12.5px/1.6 system-ui,-apple-system,'PingFang SC','Segoe UI',sans-serif;
          color:var(--dsw-alias-label-primary,#222);animation:bloom-up-in .45s cubic-bezier(.2,.9,.3,1.2)}
        @keyframes bloom-up-in{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}
        #dsh-bloom-update-banner a{color:var(--bloom-accent,#34698c);font-weight:600;text-decoration:none}
        #dsh-bloom-update-banner a:hover{text-decoration:underline}
        #dsh-bloom-update-banner code{font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
          display:block;margin:8px 0;padding:6px 8px;border-radius:8px;word-break:break-all;
          background:var(--bloom-code-bg,rgba(146,168,179,0.13));
          color:var(--dsw-alias-label-primary,#222)}
        #dsh-bloom-update-banner code[hidden]{display:none}
        /* 次要信息用 label-secondary 这个**已按明暗分档且过 AA** 的 token，
           不再用 opacity 硬压 —— opacity 会把对比度再乘一次，1.62 直接掉到 1.38。 */
        #dsh-bloom-update-banner .bloom-upd-cur{color:var(--dsw-alias-label-secondary,#666)}
        #dsh-bloom-update-banner .bloom-upd-actions{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
        #dsh-bloom-update-banner button{font:12px/1 system-ui,sans-serif;padding:7px 12px;border-radius:9px;
          cursor:pointer;border:1px solid var(--bloom-hairline-strong,rgba(146,168,179,0.55));
          background:transparent;color:var(--dsw-alias-label-primary,#222);transition:all .18s}
        #dsh-bloom-update-banner button:hover{border-color:var(--bloom-accent,#34698c);
          color:var(--bloom-accent,#34698c)}
        #dsh-bloom-update-banner button:active{transform:scale(.97)}
        /* 主按钮:accent 底 + label-primary-foreground(即 bg 色)文字。
           PALETTE 的 accent×bg 组合本来就由 ui-craft 守着 ≥4.5,这条路天然达标;
           原先写死 color:#fff,在亮色档的 accent 上只有 2.3:1。 */
        #dsh-bloom-update-banner button[data-primary]{background:var(--bloom-accent,#34698c);
          color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent}
        #dsh-bloom-update-banner button[data-primary]:hover{filter:brightness(1.12)}
        #dsh-bloom-update-banner .bloom-upd-x{position:absolute;top:6px;right:8px;border:none!important;
          background:none!important;padding:4px!important;font-size:14px!important;line-height:1!important}
      </style>
      <div class="bloom-upd-x" title="${tr('关闭（此版本不再提醒）')}">×</div>
      <div class="bloom-upd-body">🌸 <strong>${tr('Bloom 主题有新版本')}</strong>
        ${latest} ${tr('可用')}<span class="bloom-upd-cur">（${tr('当前')} ${PLUGIN_VERSION}）</span></div>
      ${canUpdate
        ? `<div class="bloom-upd-hint" style="font-size:11px;line-height:1.4;margin:6px 0 2px;color:var(--dsw-alias-label-secondary,#666);padding:4px 8px;border-radius:6px;background:var(--bloom-code-bg,rgba(146,168,179,0.13))">${tr('在应用内点「立即更新」即可，无需终端命令')}</div>`
        : isDesktop
          ? `<div class="bloom-upd-hint" style="font-size:11px;line-height:1.4;margin:6px 0 2px;color:var(--dsw-alias-label-secondary,#666);padding:4px 8px;border-radius:6px;background:var(--bloom-code-bg,rgba(146,168,179,0.13))">${tr('请在侧栏「插件」中通过本 fork 的 GitHub 地址安装更新')}</div>`
          : ''}
      <code${canUpdate || isDesktop ? ' hidden' : ''}></code>
      <div class="bloom-upd-actions">
        ${canUpdate
          ? `<button data-primary data-act="install">${tr('立即更新')}</button>
             <button data-act="open">${tr('更新日志')}</button>`
          : isDesktop
            ? `${canOpenPlugins ? `<button data-primary data-act="plugins">${tr('打开插件管理')}</button>` : ''}
               <button data-act="open">${tr('更新日志')}</button>`
            : `<button data-primary data-act="copy">${tr('复制更新命令')}</button>
               <button data-act="open">${tr('更新日志')}</button>`}
      </div>`
    el.querySelector('code').textContent = updateCmd()
    el.querySelector<HTMLElement>('.bloom-upd-x').addEventListener('click', () => {
      ls.set(LS_DISMISSED, latest)
      el.remove()
    })
    el.querySelector<HTMLElement>('[data-act="plugins"]')?.addEventListener('click', () => {
      layout?.selectPanel('plugins')
    })
    el.querySelector<HTMLElement>('[data-act="copy"]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLElement
      navigator.clipboard?.writeText(updateCmd()).then(() => {
        if (disposed) return
        btn.textContent = tr('✓ 已复制')
        later(() => (btn.textContent = tr('复制更新命令')), 1600)
      }).catch(() => {})
    })
    el.querySelector<HTMLElement>('[data-act="install"]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement
      if (btn.disabled || !canUpdateFromFork || outcome.kind === 'installing') return
      outcome = { kind: 'installing' }
      btn.disabled = true
      btn.textContent = tr('更新中…')
      try {
        const response = await pluginManager?.updateBundle?.(PLUGIN_ID, latest, { spec: updateSpec() })
        if (disposed) return
        // Remote calls wrap PluginUpdateResult in { ok, value }; the manager reports
        // its own ChangeResult inside `result`, and a settled Promise alone proves nothing.
        if (response?.ok === false) throw new UpdateFailure(response.error.message, false)
        if (!response || response.ok !== true) throw new UpdateFailure('宿主未返回有效的更新结果', true)
        const update = response.value
        if (!update?.result) throw new UpdateFailure('宿主未返回有效的更新结果', true)
        const result = update.result
        if (result.error) throw new UpdateFailure(result.error.code + (result.error.diagnostic ? '：' + result.error.diagnostic : ''), false)
        if (result.application === 'cancelled') throw new UpdateFailure('更新已取消，当前版本保持不变', true)
        if (result.application === 'overridden') throw new UpdateFailure('安装配置被覆盖，请在「插件」管理中检查', true)
        if (result.application !== 'applied' && result.application !== 'restart-required') throw new UpdateFailure('宿主未确认更新成功', true)
        if (update.step !== 'install' || update.to !== latest || update.restore) throw new UpdateFailure('宿主未确认更新成功', true)
        const needRestart = result.application === 'restart-required'
        outcome = { kind: 'installed', version: latest, restart: needRestart }
        const current = document.getElementById('dsh-bloom-update-banner')
        if (current) showInstalled(current, latest, needRestart)
      } catch (error) {
        if (disposed) return
        const failure = error instanceof UpdateFailure
          ? error : new UpdateFailure(error instanceof Error ? error.message : String(error), false)
        outcome = { kind: 'failed', reason: failure.key, localizableReason: failure.localizable }
        const current = document.getElementById('dsh-bloom-update-banner')
        if (current) showInstallFailed(current, latest, failure.key, failure.localizable)
      }
    })
    el.querySelector<HTMLElement>('[data-act="open"]').addEventListener('click', () => {
      window.open(changelogUrl(), '_blank', 'noopener')
    })
    host.appendChild(el)
    if (outcome.kind === 'installing') {
      const button = el.querySelector<HTMLButtonElement>('[data-act="install"]')
      if (button) { button.disabled = true; button.textContent = tr('更新中…') }
    } else if (outcome.kind === 'installed') showInstalled(el, outcome.version || latest, !!outcome.restart)
    else if (outcome.kind === 'failed') showInstallFailed(el, latest, outcome.reason || '', !!outcome.localizableReason)
  }

  /** Reflect the manager's activation result without claiming that page reload loads host modules. */
  function showInstalled(el: HTMLElement, version: string, needRestart: boolean) {
    const body = el.querySelector<HTMLElement>('.bloom-upd-body')
    const actions = el.querySelector<HTMLElement>('.bloom-upd-actions')
    if (!body || !actions) return
    el.querySelector('.bloom-upd-hint')?.remove()
    body.textContent = needRestart
      ? tr`已更新到 v${version}，需要重启 DSH 才生效`
      : tr`已更新到 v${version}`
    actions.innerHTML = `<button data-act="dismiss">${tr('稍后')}</button>`
    actions.querySelector<HTMLElement>('[data-act="dismiss"]')?.addEventListener('click', () => el.remove())
  }

  /** Report the host result honestly; desktop users must not get a CLI command that their profile rejects. */
  function showInstallFailed(el: HTMLElement, version: string, reason: string, localizable: boolean) {
    const body = el.querySelector<HTMLElement>('.bloom-upd-body')
    const actions = el.querySelector<HTMLElement>('.bloom-upd-actions')
    if (!body || !actions) return
    el.querySelector('.bloom-upd-hint')?.remove()
    body.style.whiteSpace = 'pre-line'
    const detail = localizable ? tr(reason) : reason
    body.textContent = tr`应用内更新失败：${detail}`
      + (isDesktopHost() ? '\n' + tr('请在侧栏「插件」管理中检查更新；桌面端无需执行终端命令') : '')
    actions.innerHTML = `<button data-act="retry">${tr('重试')}</button>`
      + (isDesktopHost() ? '' : `<button data-act="copy">${tr('复制更新命令')}</button>`)
      + `<button data-act="open">${tr('更新日志')}</button>`
    actions.querySelector<HTMLElement>('[data-act="retry"]')?.addEventListener('click', () => {
      outcome = { kind: 'available' }
      el.remove()
      showBanner(version)
    })
    actions.querySelector<HTMLElement>('[data-act="copy"]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLElement
      navigator.clipboard?.writeText(updateCmd()).then(() => {
        if (disposed) return
        btn.textContent = tr('✓ 已复制')
        later(() => (btn.textContent = tr('复制更新命令')), 1600)
      }).catch(() => {})
    })
    actions.querySelector<HTMLElement>('[data-act="open"]')?.addEventListener('click', () => {
      window.open(changelogUrl(), '_blank', 'noopener')
    })
  }

  function check() {
    // 24h 节流：上次查过且结论是「已是最新」，直接跳过网络请求
    try {
      const last = JSON.parse(ls.get(LS_LAST) || 'null')
      if (last && Date.now() - last.at < CHECK_TTL_MS && last.latest === PLUGIN_VERSION) return
    } catch {}

    if (disposed) return
    const timer = later(() => controller.abort(), 5000)

    fetch(`${REPO_API_URL}/commits/main`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const { sha } = await response.json()
        if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return
        const latest = await fetchForkVersion(sha, controller.signal)
        if (!latest || disposed) return
        ls.set(LS_LAST, JSON.stringify({ at: Date.now(), latest }))
        latestCommit = sha
        if (cmpVersion(latest, PLUGIN_VERSION) > 0) showBanner(latest)
      })
      .catch(() => {}) // 断网 / 超时 / 被拦 —— 静默，绝不影响主题
      .finally(() => { clearTimeout(timer); timers.delete(timer) })
  }

  // 不抢首屏：等 DSH 壳渲染完再查
  later(check, 4000)
  return () => {
    disposed = true
    controller.abort()
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    window.removeEventListener(LANG_CHANGE_EVENT, onLanguageChange)
    if (refreshUpdateCapability === refreshCapability) refreshUpdateCapability = undefined
    document.getElementById('dsh-bloom-update-banner')?.remove()
  }
}

/**
 * 把本插件的语言接到 DSH 的 locale 服务上。
 *
 * 这是「体系配置走 DSH」的落地点，做两件事（只读，不改 DSH 的语言目录）：
 *
 *  1. 注册词条 `{zh, en}`（key 是中文原文）。zh 必须是全量恒等表 ——
 *     DSH 的回落链是「当前语言 → 声明 fallback → en」，zh 缺一条就会在中文
 *     界面里漏出英文。
 *  2. `bindLocale` 绑定 + 订阅变化：在 DSH 设置里换语言，面板立刻跟着换。
 *
 * 宿主没提供 locale 服务时（旧版 DSH / 单测 / 独立运行）安静跳过，
 * 退回 lang.ts 里那套本地判断 —— 面板不能因为拿不到服务就整块消失。
 *
 * ⚠️ 契约（2026-10-30 事故，别再改回 `ctx.locale`）：
 * cordis 的 ctx 是 Proxy，**读一个没在 inject 里声明的服务会直接抛**
 * `cannot get property "locale" without inject` —— 连 `ctx?.locale` 都会抛，
 * 可选链和 try/catch 包后面的调用都救不了（抛在取值这一步）。
 * apply 一抛，web boot 报 `dsh-bloom-theme: failed`，整个桌面端起不来。
 *
 * 两种合法写法：
 *   A. 顶层 `exports.inject = ['locale']` —— 硬依赖，locale 不在时整个插件挂起，
 *      皮肤也不会注入。皮肤插件不该这样。
 *   B. `ctx.inject(['locale'], scope => …)` —— 可选依赖（本实现）。皮肤照常注入，
 *      locale 就绪时才绑定；locale 卸载时 scope 内的 effect 自动回收。
 * 门禁：`node ../scripts/dsh-dev.mjs check` 用真 cordis 内核跑 apply，会拦住 A/B 以外的写法。
 */
function bindLocaleToHost(ctx) {
  if (typeof ctx?.inject !== 'function') return
  ctx.inject(['locale'], (scope) => attachLocale(scope))
}

/** 在已声明 locale 的 scope 里接线 —— 这里读 `scope.locale` 是合法的。 */
function attachLocale(ctx) {
  const locale = ctx.locale
  if (!locale || typeof locale.bind !== 'function') return
  ctx.effect?.(() => {
    try {
      return locale.register(LOCALE_NS, DICTS) ?? (() => {})
    } catch {
      // 宿主的 locale 服务与预期不一致（旧版 DSH 的 register 签名不同、
      // 或词条已被注册）。皮肤插件没有资格让宿主起不来：注册不了就注册不了，
      // 面板退回本地语言判断。
      // （注：2026-10-30 那次启动失败**不是**这里抛的，是读 ctx.locale 时没声明 inject，
      //   见 bindLocaleToHost 上方的契约说明。）
      return () => {}
    }
  }, 'dsh-bloom-theme: dictionaries')
  let unbindLocale: (() => void) | undefined
  try {
    unbindLocale = bindLocale(locale)
  } catch {
    // register 没成时 bind 一个未注册的 ns 是下一个会抛的点；
    // translate 留空，tr() 退回 key（中文原文）。
  }
  if (unbindLocale) {
    ctx.effect?.(() => unbindLocale, 'dsh-bloom-theme: bind locale')
  }
  ctx.effect?.(
    () => {
      try {
        return locale.subscribe?.(() => {
          try {
            window.dispatchEvent(new Event(LANG_CHANGE_EVENT))
          } catch {}
        }) ?? (() => {})
      } catch {
        return () => {}
      }
    },
    'dsh-bloom-theme: follow locale',
  )
}

/**
 * 接上宿主的 theme 服务 —— 深浅状态归它持有。
 *
 * 宿主 `dsh-client-ui-theme` 提供 `ctx.theme`（ThemeRuntime）：
 *   · `getTheme()` → 不可变快照
 *   · `setTheme('light'|'dark'|'system')` → 唯一的偏好写入口，宿主自己持久化
 *   · `register()` / `overrideTokens()` → 主题与 token 覆盖层
 *
 * 有了它，面板的深浅行就不再自己改 body 属性（v0.23.0 之前那样做等于造第二个
 * 真源：宿主下一次 theme/change 会无声覆盖插件写的值）。
 *
 * ⚠️ `ctx.theme` 是**可选**依赖：
 *   - 顶层 `exports.inject = ['theme']` 会让整个插件在老宿主上挂起 —— 皮肤不该这样。
 *   - 走 `ctx.inject(['theme'], cb)`：theme 就绪时接上，不可用时退回旧路径
 *     （appearance.ts 里自己写 body 属性），深浅切换仍然可用。
 *
 * 契约参考同仓 client.ts 里 locale 的处理，理由与风险见那里的注释。
 */
function bindThemeToHost(ctx) {
  if (typeof ctx?.inject !== 'function') return
  // 订阅宿主 theme/change（官方姿势：dsh-client-ui-settings-account 同款
  // `ctx.on('theme/change', …)` —— 事件总线挂在根 ctx 上，不在 inject 的
  // scope 上；scope 是各服务自己的局部作用域，没有事件能力）。
  //
  // 宿主在两种情况下广播这个事件：
  //   1. 用户切换了偏好（light / dark / system）
  //   2. **偏好是 system 时，操作系统切换了深浅**（prefers-color-scheme 变化）
  //
  // 2026-11-21 · owner：「深色浅色跟随系统，这太垃圾了」——之前插件只写
  // 不读：面板里的选中态、氛围层的深浅分支都停在旧值，「跟随系统」看起来
  // 完全没在工作。订阅之后，系统一切换，插件每一层都跟着走。
  if (typeof ctx.on === 'function') {
    if (typeof ctx.effect === 'function') {
      ctx.effect(
        () => ctx.on('theme/change', () => notifyAppearanceChange()),
        'dsh-bloom-theme: theme change',
      )
    } else {
      // 老宿主没有 effect 就裸订阅（disposer 交由宿主随 ctx 销毁回收）。
      ctx.on('theme/change', () => notifyAppearanceChange())
    }
  }
  ctx.inject(['theme'], (scope) => {
    const service = scope?.theme
    if (!service || typeof service.setTheme !== 'function') return
    scope.effect?.(() => {
      const release = bindHostTheme(service as HostThemeService)
      // theme 服务晚到时，重新对齐一次深浅（首屏不闪）。
      initAppearanceSync()
      return release
    }, 'dsh-bloom-theme: host theme')
  })
}

/**
 * 把 Bloom 的配色压进宿主的 token 层 —— 让侧栏/顶栏/主区一起跟着主题色走。
 *
 * 为什么是这条而不是 CSS 补丁：宿主的面材质有多层同优先级规则，
 * 在 CSS 层叠色会被「后注入者赢」静默吞掉（实测改了变量 computed 不动），
 * 那属于补丁层、不是根因。宿主 `ctx.theme.overrideTokens()` 是官方入口：
 * 覆盖层叠在当前主题上，宿主 ThemePresenter 把结果写回 body 的行内 CSS 变量，
 * 所有消费该 token 的宿主元素一起变色 —— 插件不碰任何宿主选择器。
 *
 * 换配色时重新压一次（同 source 会整体替换该层并叠到最上层）。
 */
function bindThemeTokens(ctx) {
  if (typeof ctx?.inject !== 'function') return
  ctx.inject(['theme'], (scope) => {
    const service = scope?.theme as HostThemeTokenService | undefined
    if (!service || typeof service.overrideTokens !== 'function') return
    scope.effect?.(() => {
      let dispose = applyThemeTokens(service, readVariant())
      const unwatch = onVariantChange(() => {
        dispose()
        dispose = applyThemeTokens(service, readVariant())
      })
      return () => {
        unwatch()
        dispose()
      }
    }, 'dsh-bloom-theme: theme tokens')
  })
}

/**
 * 向 DSH 的 client loader 注册。
 *
 * ⚠️ 契约（踩过坑，别再改错地方）：factory 的返回值会被 cordis 当插件 apply，
 * 必须是「函数」或「带 apply 方法的对象」。返回裸 `{}` 会让整个 DSH 启动失败：
 *     invalid plugin, expect function or object with an "apply" method, received object
 * 这个报错跟 lib/index.js 的 ESM 导出格式无关 —— 它发生在浏览器端。
 * 参照实现见 @oil-oil/dsh-vision/lib/client.js 末尾（exports.apply = apply）。
 */
window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory: (require: (name: string) => unknown) => {
    const React = require('react') as HostReact
    const Decorations = createBloomDecorations(React, installUpdateCheck)
    const exports: Record<string, unknown> = {}
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    exports.inject = ['slots']
    exports.apply = function apply(ctx) {
      if (typeof document === 'undefined') return
      // 语言是体系配置，走 DSH 的 locale 服务 —— 必须在任何 tr() 渲染之前接上。
      bindLocaleToHost(ctx)
      // 深浅状态交给 DSH 的 theme 服务持有，面板只做入口。
      bindThemeToHost(ctx)
      // 配色压进宿主 token 层：侧栏/顶栏/主区一起跟着主题色走。
      bindThemeTokens(ctx)
      // 接上宿主的插件管理服务：横幅据此提供「应用内一键更新」。
      bindPluginManager(ctx)
      ctx.inject(['layout'], (scope) => {
        scope.effect(() => {
          const service = scope.layout
          layout = service
          refreshUpdateCapability?.()
          return () => {
            if (layout === service) {
              layout = null
              refreshUpdateCapability?.()
            }
          }
        }, 'dsh-bloom-theme: plugin navigation')
      })
      ctx.effect(() => installSkin(), 'dsh-bloom-theme: skin')
      bindBloomInspect(ctx)
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'dsh-bloom-theme.decorations', order: -100,
      }, Decorations))
      registerBloomSettings(ctx as never, LOCALE_NS, React)
      ctx.effect?.(() => initTypingGlow(), 'dsh-bloom-theme: typing glow')
    }

    return exports
  },
})
