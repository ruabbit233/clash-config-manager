import { createDefaultSubscriptionConfig, generateId } from '@shared/schema'
import { getNodeDuplicateKey, serializeNodesToUriText, serializeProxyUri } from '@shared/uri'
import type { ProxyNode, ProxyProtocol, SubscriptionConfig } from '@shared/types'
import { ApiClient, ApiError } from './api'
import { getElementById } from './dom'
import { t } from './i18n'
import { createLoadErrorCard, renderLoadingBar, renderNodeSkeletons } from './loading'
import {
  iconArrowDown,
  iconArrowUp,
  iconCopy,
  iconCpu,
  iconDuplicate,
  iconEdit,
  iconEye,
  iconLayers,
  iconPlus,
  iconQr,
  iconRefresh,
  iconSave,
  iconSearch,
  iconShield,
  iconTrash,
  iconUpload,
} from './icons'
import { showImportModal } from './importModal'
import { showConfirm, showPrompt } from './modal'
import { showNodeFormModal } from './nodeFormModal'
import type { Page } from './page'
import { showPreviewModal } from './previewModal'
import { showToast } from './toast'

type StatusFilter = 'all' | 'enabled' | 'disabled'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const PROTOCOL_LABELS: Record<ProxyProtocol, string> = {
  vless: 'VLESS',
  ss: 'SS',
  trojan: 'Trojan',
  vmess: 'VMess',
  hysteria2: 'Hysteria2',
  tuic: 'TUIC',
  anytls: 'AnyTLS',
  wireguard: 'WireGuard',
  socks5: 'SOCKS5',
  http: 'HTTP',
}

const makeUniqueNodeName = (baseName: string, nodes: readonly ProxyNode[]): string => {
  const cleanBase = baseName.replace(/\s*\(\d+\)$/, '').trim() || baseName
  const existing = new Set(nodes.map((n) => n.name))
  let i = 2
  while (existing.has(`${cleanBase} (${i})`)) i += 1
  return `${cleanBase} (${i})`
}

const getNodeBadges = (node: ProxyNode): string[] => {
  const badges: string[] = []
  if (node.type === 'vless') {
    badges.push(node.network.toUpperCase())
    if (node.network === 'xhttp' && node.xhttpMode) badges.push(node.xhttpMode)
    if (node.realityPublicKey) {
      badges.push('Reality')
      if (node.supportX25519Mlkem768) badges.push('MLKEM768')
    } else if (node.tls) {
      badges.push('TLS')
    }
    if (node.encryption && node.encryption.toLowerCase() !== 'none') badges.push('PQ-Enc')
    if (node.flow) badges.push(node.flow.replace(/^xtls-rprx-/, ''))
  } else if (node.type === 'trojan') {
    badges.push(node.network.toUpperCase())
    if (node.network === 'xhttp' && node.xhttpMode) badges.push(node.xhttpMode)
    badges.push('TLS')
  } else if (node.type === 'vmess') {
    badges.push(node.network.toUpperCase())
    if (node.network === 'xhttp' && node.xhttpMode) badges.push(node.xhttpMode)
    if (node.tls) badges.push('TLS')
    if (node.cipher && node.cipher !== 'auto') badges.push(node.cipher)
  } else if (node.type === 'ss') {
    badges.push(node.cipher)
    if (node.plugin) badges.push(node.plugin)
  } else if (node.type === 'hysteria2') {
    if (node.obfs) badges.push(`OBFS:${node.obfs}`)
    if (node.ports) badges.push('跳端口')
  } else if (node.type === 'tuic') {
    if (node.congestionController) badges.push(node.congestionController)
    if (node.udpRelayMode) badges.push(node.udpRelayMode)
  } else if (node.type === 'anytls') {
    badges.push('TLS')
    if (node.clientFingerprint) badges.push(node.clientFingerprint)
  } else if (node.type === 'wireguard') {
    badges.push('WG')
    if (node.mtu) badges.push(`MTU:${node.mtu}`)
  } else if (node.type === 'socks5' || node.type === 'http') {
    if (node.tls) badges.push('TLS')
    if (node.username) badges.push('Auth')
  }
  if ('fingerprint' in node && node.fingerprint) badges.push('Pin')
  if ('skipCertVerify' in node && node.skipCertVerify === true) badges.push('跳过校验')
  return badges
}

const getNodeSearchText = (node: ProxyNode): string => {
  const parts: string[] = [
    node.name,
    node.server,
    String(node.port),
    node.type,
    PROTOCOL_LABELS[node.type],
    ...getNodeBadges(node),
  ]
  if ('network' in node) parts.push(node.network)
  if ('servername' in node && node.servername) parts.push(node.servername)
  if ('sni' in node && node.sni) parts.push(node.sni)
  return parts.join(' ').toLowerCase()
}

export function createNodesPage(): Page {
  let dirty = false
  let unmounted = false
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  return {
    mount(container: HTMLElement, api: ApiClient): void {
      dirty = false
      unmounted = false
      let loadSeq = 0
      let isLoading = true
      let currentConfig: SubscriptionConfig | null = null
      let searchText = ''
      let protocolFilter = ''
      let statusFilter: StatusFilter = 'all'

      container.innerHTML = `
        <div class="nodes-page">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <button id="nodes-import" class="btn btn-secondary">${iconUpload} ${t.nodes.importBtn}</button>
              <button id="nodes-add" class="btn btn-secondary">${iconPlus} ${t.nodes.addBtn}</button>
              <button id="nodes-preview-clash" class="btn btn-ghost">${iconEye} ${t.nodes.previewClashBtn}</button>
              <button id="nodes-preview-sb" class="btn btn-ghost">${iconEye} ${t.nodes.previewSingboxBtn}</button>
            </div>
            <div class="page-toolbar-group">
              <span id="nodes-dirty-badge" class="dirty-badge" hidden>${t.nodes.unsavedHint}</span>
              <button id="nodes-reset" class="btn btn-secondary">${iconRefresh} ${t.nodes.reset}</button>
              <button id="nodes-save" class="btn btn-primary">${iconSave} ${t.nodes.save}</button>
            </div>
          </div>

          <div id="nodes-loading"></div>
          <div id="nodes-body" class="nodes-body" hidden>
            <section id="nodes-overview" class="nodes-overview-grid" aria-label="节点统计概览">
              <div class="rules-stat-card card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.nodes.overviewTotalLabel}</span>
                  <span class="rules-stat-icon">${iconLayers}</span>
                </div>
                <div id="nodes-stat-enabled" class="rules-stat-value">0 / 0</div>
                <div class="rules-stat-bar">
                  <div id="nodes-stat-bar" class="rules-stat-bar-fill" style="width: 0%"></div>
                </div>
              </div>

              <div class="rules-stat-card card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.nodes.overviewProtocolsLabel}</span>
                  <span class="rules-stat-icon">${iconCpu}</span>
                </div>
                <div id="nodes-stat-protos" class="nodes-proto-chips"></div>
              </div>

              <div class="rules-stat-card card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.nodes.overviewFeaturesLabel}</span>
                  <span class="rules-stat-icon">${iconShield}</span>
                </div>
                <div id="nodes-stat-features" class="nodes-stat-features">-</div>
              </div>
            </section>

            <div class="nodes-filter-bar card">
              <div class="versions-search">
                <span class="versions-search-icon">${iconSearch}</span>
                <input id="nodes-search" class="versions-search-input" type="search" placeholder="${t.nodes.searchPlaceholder}" />
              </div>
              <select id="nodes-protocol-filter" class="nodes-protocol-select">
                <option value="">${t.nodes.allProtocols}</option>
                ${(Object.entries(PROTOCOL_LABELS) as Array<[ProxyProtocol, string]>)
                  .map(([val, label]) => `<option value="${val}">${label}</option>`)
                  .join('')}
              </select>
              <select id="nodes-status-filter" class="nodes-protocol-select">
                <option value="all">${t.nodes.statusFilterAll}</option>
                <option value="enabled">${t.nodes.statusFilterEnabled}</option>
                <option value="disabled">${t.nodes.statusFilterDisabled}</option>
              </select>
              <div class="nodes-batch-actions">
                <button id="nodes-enable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.enableAll}</button>
                <button id="nodes-disable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.disableAll}</button>
                <button id="nodes-dedupe" type="button" class="btn btn-ghost btn-sm">${t.nodes.dedupeBtn}</button>
                <button id="nodes-clean-disabled" type="button" class="btn btn-ghost btn-sm">${t.nodes.cleanDisabledBtn}</button>
                <button id="nodes-copy-all" type="button" class="btn btn-ghost btn-sm">${iconCopy} ${t.nodes.copyAllUri}</button>
              </div>
              <span id="nodes-summary" class="nodes-summary"></span>
            </div>

            <div id="nodes-filter-notice" class="nodes-filter-notice" hidden>
              <span>${t.nodes.filterReorderHint}</span>
              <button id="nodes-clear-filters" type="button" class="btn btn-secondary btn-sm">${t.nodes.clearFilters}</button>
            </div>

            <div id="nodes-list" class="nodes-list"></div>
          </div>
        </div>
      `

      const loadingEl = getElementById<HTMLDivElement>('nodes-loading')
      const bodyEl = getElementById<HTMLDivElement>('nodes-body')
      const listEl = getElementById<HTMLDivElement>('nodes-list')
      const summaryEl = getElementById<HTMLSpanElement>('nodes-summary')
      const statEnabledEl = getElementById<HTMLDivElement>('nodes-stat-enabled')
      const statBarEl = getElementById<HTMLDivElement>('nodes-stat-bar')
      const statProtosEl = getElementById<HTMLDivElement>('nodes-stat-protos')
      const statFeaturesEl = getElementById<HTMLDivElement>('nodes-stat-features')
      const filterNotice = getElementById<HTMLDivElement>('nodes-filter-notice')
      const clearFiltersBtn = getElementById<HTMLButtonElement>('nodes-clear-filters')

      const dirtyBadge = getElementById<HTMLSpanElement>('nodes-dirty-badge')
      const searchInput = getElementById<HTMLInputElement>('nodes-search')
      const protocolSelect = getElementById<HTMLSelectElement>('nodes-protocol-filter')
      const statusSelect = getElementById<HTMLSelectElement>('nodes-status-filter')
      const enableAllBtn = getElementById<HTMLButtonElement>('nodes-enable-all')
      const disableAllBtn = getElementById<HTMLButtonElement>('nodes-disable-all')
      const dedupeBtn = getElementById<HTMLButtonElement>('nodes-dedupe')
      const cleanDisabledBtn = getElementById<HTMLButtonElement>('nodes-clean-disabled')
      const copyAllBtn = getElementById<HTMLButtonElement>('nodes-copy-all')
      const importBtn = getElementById<HTMLButtonElement>('nodes-import')
      const addBtn = getElementById<HTMLButtonElement>('nodes-add')
      const previewClashBtn = getElementById<HTMLButtonElement>('nodes-preview-clash')
      const previewSbBtn = getElementById<HTMLButtonElement>('nodes-preview-sb')
      const resetBtn = getElementById<HTMLButtonElement>('nodes-reset')
      const saveBtn = getElementById<HTMLButtonElement>('nodes-save')

      const setDirty = (value: boolean) => {
        dirty = value
        dirtyBadge.hidden = !value
      }

      const isFiltered = () =>
        Boolean(searchText.trim()) || Boolean(protocolFilter) || statusFilter !== 'all'

      const getFilteredEntries = () => {
        if (!currentConfig) return []
        const q = searchText.trim().toLowerCase()
        return currentConfig.nodes
          .map((node, index) => ({ node, index }))
          .filter(({ node }) => {
            if (protocolFilter && node.type !== protocolFilter) return false
            if (statusFilter === 'enabled' && node.enabled === false) return false
            if (statusFilter === 'disabled' && node.enabled !== false) return false
            if (!q) return true
            return getNodeSearchText(node).includes(q)
          })
      }

      const getDuplicateEnabledNames = (nodes: readonly ProxyNode[]): Set<string> => {
        const counts = new Map<string, number>()
        for (const n of nodes) {
          if (n.enabled === false) continue
          counts.set(n.name, (counts.get(n.name) ?? 0) + 1)
        }
        const dupes = new Set<string>()
        for (const [name, cnt] of counts.entries()) {
          if (cnt > 1) dupes.add(name)
        }
        return dupes
      }

      const updateOverview = () => {
        if (!currentConfig) return
        const nodes = currentConfig.nodes
        const total = nodes.length
        const enabled = nodes.filter((n) => n.enabled !== false).length
        const disabled = total - enabled

        summaryEl.textContent = t.nodes.summary({ enabled, total })
        statEnabledEl.textContent = `${enabled} / ${total}`
        statBarEl.style.width = total > 0 ? `${Math.round((enabled / total) * 100)}%` : '0%'

        const protoCounts = new Map<ProxyProtocol, number>()
        let realityCount = 0
        let xhttpCount = 0
        let tlsCount = 0
        for (const n of nodes) {
          protoCounts.set(n.type, (protoCounts.get(n.type) ?? 0) + 1)
          if (n.type === 'vless' && n.realityPublicKey) realityCount += 1
          if ('network' in n && n.network === 'xhttp') xhttpCount += 1
          if (
            ('tls' in n && n.tls) ||
            n.type === 'trojan' ||
            n.type === 'anytls' ||
            n.type === 'hysteria2' ||
            n.type === 'tuic'
          ) {
            tlsCount += 1
          }
        }

        statProtosEl.innerHTML = ''
        if (protoCounts.size === 0) {
          const empty = document.createElement('span')
          empty.className = 'nodes-stat-empty'
          empty.textContent = '暂无节点'
          statProtosEl.append(empty)
        } else {
          for (const [proto, count] of protoCounts.entries()) {
            const chip = document.createElement('button')
            chip.type = 'button'
            chip.className = `proto-stat-chip${protocolFilter === proto ? ' is-active' : ''}`
            chip.textContent = `${PROTOCOL_LABELS[proto]} ${count}`
            chip.addEventListener('click', () => {
              protocolFilter = protocolFilter === proto ? '' : proto
              protocolSelect.value = protocolFilter
              render()
            })
            statProtosEl.append(chip)
          }
        }

        statFeaturesEl.textContent = `Reality ${realityCount} · XHTTP ${xhttpCount} · TLS ${tlsCount} · 停用 ${disabled}`

        const filtered = isFiltered()
        enableAllBtn.textContent = filtered ? t.nodes.enableVisible : t.nodes.enableAll
        disableAllBtn.textContent = filtered ? t.nodes.disableVisible : t.nodes.disableAll
        cleanDisabledBtn.disabled = disabled === 0
      }

      const resetFilters = () => {
        searchText = ''
        protocolFilter = ''
        statusFilter = 'all'
        searchInput.value = ''
        protocolSelect.value = ''
        statusSelect.value = 'all'
        render()
      }

      const setLoading = (loading: boolean) => {
        isLoading = loading
        const ready = !loading && currentConfig !== null
        importBtn.disabled = !ready
        addBtn.disabled = !ready
        previewClashBtn.disabled = !ready
        previewSbBtn.disabled = !ready
        resetBtn.disabled = loading
        saveBtn.disabled = !ready
        enableAllBtn.disabled = !ready
        disableAllBtn.disabled = !ready
        dedupeBtn.disabled = !ready
        cleanDisabledBtn.disabled = !ready
        copyAllBtn.disabled = !ready
        searchInput.disabled = loading
        protocolSelect.disabled = loading
        statusSelect.disabled = loading
      }

      const render = () => {
        if (isLoading || !currentConfig) return

        updateOverview()
        const filteredActive = isFiltered()
        filterNotice.hidden = !filteredActive

        const total = currentConfig.nodes.length
        const filtered = getFilteredEntries()
        const dupeNames = getDuplicateEnabledNames(currentConfig.nodes)

        if (total === 0) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.nodes.empty}</div>`
          return
        }
        if (filtered.length === 0) {
          const empty = document.createElement('div')
          empty.className = 'nodes-empty nodes-empty--filter card'
          const msg = document.createElement('span')
          msg.textContent = t.nodes.emptyFilter
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'btn btn-secondary btn-sm'
          btn.textContent = t.nodes.clearFilters
          btn.addEventListener('click', resetFilters)
          empty.append(msg, btn)
          listEl.innerHTML = ''
          listEl.append(empty)
          return
        }

        listEl.innerHTML = ''
        for (const { node, index } of filtered) {
          const row = document.createElement('div')
          row.className = `node-card card${node.enabled === false ? ' is-disabled' : ''}`

          const left = document.createElement('div')
          left.className = 'node-card-main'

          const toggleWrap = document.createElement('label')
          toggleWrap.className = 'switch-control switch-control--sm'
          toggleWrap.title = t.nodes.enableToggle
          const toggle = document.createElement('input')
          toggle.type = 'checkbox'
          toggle.checked = node.enabled !== false
          toggle.setAttribute('aria-label', t.nodes.enableToggle)
          const track = document.createElement('span')
          track.className = 'switch-track'
          const thumb = document.createElement('span')
          thumb.className = 'switch-thumb'
          track.append(thumb)
          toggleWrap.append(toggle, track)

          toggle.addEventListener('change', () => {
            const beforeDupes = getDuplicateEnabledNames(currentConfig!.nodes)
            node.enabled = toggle.checked
            setDirty(true)
            const afterDupes = getDuplicateEnabledNames(currentConfig!.nodes)
            const dupeSetChanged =
              beforeDupes.size !== afterDupes.size ||
              Array.from(beforeDupes).some((n) => !afterDupes.has(n))
            if (statusFilter !== 'all' || dupeSetChanged) {
              render()
            } else {
              row.classList.toggle('is-disabled', node.enabled === false)
              updateOverview()
            }
          })

          const info = document.createElement('div')
          info.className = 'node-info'

          const titleLine = document.createElement('div')
          titleLine.className = 'node-title-line'

          const nameSpan = document.createElement('span')
          nameSpan.className = 'node-name'
          nameSpan.textContent = node.name

          const protoBadge = document.createElement('span')
          protoBadge.className = `proto-badge proto-${node.type}`
          protoBadge.textContent = PROTOCOL_LABELS[node.type]

          titleLine.append(nameSpan, protoBadge)
          for (const b of getNodeBadges(node)) {
            const chip = document.createElement('span')
            chip.className =
              b === 'XHTTP' || b === 'Reality' || b === 'MLKEM768' || b === 'Pin'
                ? 'meta-badge meta-badge--accent'
                : b === '跳过校验'
                  ? 'meta-badge meta-badge--warn'
                  : 'meta-badge'
            chip.textContent = b
            titleLine.append(chip)
          }
          if (node.enabled !== false && dupeNames.has(node.name)) {
            const warnChip = document.createElement('span')
            warnChip.className = 'meta-badge meta-badge--warn'
            warnChip.textContent = t.nodes.duplicateNameBadge
            titleLine.append(warnChip)
          }

          const addr = document.createElement('div')
          addr.className = 'node-addr'
          addr.textContent = `${node.server}:${node.port}`

          info.append(titleLine, addr)
          left.append(toggleWrap, info)

          const actions = document.createElement('div')
          actions.className = 'node-actions'

          const makeAction = (
            icon: string,
            label: string,
            onClick: () => void,
            disabled = false,
          ) => {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.className = 'btn-icon node-action-btn'
            btn.title = label
            btn.setAttribute('aria-label', label)
            btn.disabled = disabled
            btn.innerHTML = icon
            btn.addEventListener('click', onClick)
            return btn
          }

          const canMove = !filteredActive
          actions.append(
            makeAction(
              iconArrowUp,
              t.nodes.moveUp,
              () => {
                if (!currentConfig || index <= 0) return
                const list = currentConfig.nodes
                ;[list[index - 1], list[index]] = [list[index], list[index - 1]]
                setDirty(true)
                render()
              },
              !canMove || index === 0,
            ),
            makeAction(
              iconArrowDown,
              t.nodes.moveDown,
              () => {
                if (!currentConfig || index >= currentConfig.nodes.length - 1) return
                const list = currentConfig.nodes
                ;[list[index], list[index + 1]] = [list[index + 1], list[index]]
                setDirty(true)
                render()
              },
              !canMove || index === currentConfig.nodes.length - 1,
            ),
            makeAction(iconCopy, t.nodes.copyUri, async () => {
              try {
                await navigator.clipboard.writeText(serializeProxyUri(node))
                showToast(t.nodes.copiedUri, 'success')
              } catch (error) {
                showToast(error instanceof Error ? error.message : String(error), 'error')
              }
            }),
            makeAction(iconQr, t.nodes.showQr, async () => {
              try {
                const { showQrModal } = await import('./qr')
                showQrModal({
                  title: node.name,
                  subtitle: `${PROTOCOL_LABELS[node.type]} · ${node.server}:${node.port}`,
                  value: serializeProxyUri(node),
                })
              } catch (error) {
                showToast(error instanceof Error ? error.message : String(error), 'error')
              }
            }),
            makeAction(iconEdit, t.nodes.edit, async () => {
              if (!currentConfig) return
              const updated = await showNodeFormModal(node)
              if (!updated) return
              currentConfig.nodes[index] = updated
              setDirty(true)
              render()
            }),
            makeAction(iconDuplicate, t.nodes.duplicate, () => {
              if (!currentConfig) return
              const cloned: ProxyNode = {
                ...JSON.parse(JSON.stringify(node)),
                id: generateId(),
                name: makeUniqueNodeName(node.name, currentConfig.nodes),
              }
              currentConfig.nodes.splice(index + 1, 0, cloned)
              setDirty(true)
              render()
            }),
            makeAction(iconTrash, t.nodes.delete, async () => {
              if (!currentConfig) return
              if (!(await showConfirm(t.nodes.deleteConfirm({ name: node.name })))) return
              currentConfig.nodes.splice(index, 1)
              setDirty(true)
              render()
            }),
          )

          row.append(left, actions)
          listEl.append(row)
        }
      }

      const load = async () => {
        const seq = ++loadSeq
        currentConfig = null
        setLoading(true)
        bodyEl.hidden = true
        bodyEl.classList.remove('fade-in-panel')
        loadingEl.hidden = false
        loadingEl.innerHTML = `${renderLoadingBar(t.app.loadingConfig)}${renderNodeSkeletons(4)}`

        try {
          const res = await api.getConfig()
          if (unmounted || seq !== loadSeq) return
          currentConfig = cloneConfig(res.config)
          setDirty(false)
          setLoading(false)
          loadingEl.hidden = true
          loadingEl.innerHTML = ''
          bodyEl.hidden = false
          bodyEl.classList.add('fade-in-panel')
          render()
        } catch (error) {
          if (unmounted || seq !== loadSeq) return
          if (error instanceof ApiError && error.status === 404) {
            currentConfig = createDefaultSubscriptionConfig()
            setDirty(false)
            setLoading(false)
            loadingEl.hidden = true
            loadingEl.innerHTML = ''
            bodyEl.hidden = false
            bodyEl.classList.add('fade-in-panel')
            render()
            return
          }
          const message = error instanceof Error ? error.message : String(error)
          loadingEl.innerHTML = ''
          loadingEl.appendChild(createLoadErrorCard(message, () => void load()))
          setLoading(false)
          showToast(message, 'error')
        }
      }

      const save = async () => {
        if (!currentConfig) return
        const total = currentConfig.nodes.length
        const enabled = currentConfig.nodes.filter((n) => n.enabled !== false).length
        const message = await showPrompt(
          t.nodes.saveDialogMessageLabel,
          `更新节点（启用 ${enabled}/${total}）`,
          t.nodes.saveDialogTitle,
        )
        if (message === null) return

        try {
          saveBtn.disabled = true
          saveBtn.textContent = t.nodes.saving
          const res = await api.saveConfig(currentConfig, message.trim() || undefined)
          setDirty(false)
          showToast(res.unchanged ? t.nodes.unchanged : t.nodes.saved, 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          saveBtn.disabled = false
          saveBtn.innerHTML = `${iconSave} ${t.nodes.save}`
        }
      }

      importBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const imported = await showImportModal(currentConfig.nodes)
        if (!imported || imported.length === 0) return
        currentConfig.nodes.push(...imported)
        setDirty(true)
        render()
        showToast(t.nodes.importSuccess({ count: imported.length }), 'success')
      })

      addBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const created = await showNodeFormModal()
        if (!created) return
        currentConfig.nodes.push(created)
        setDirty(true)
        render()
      })

      previewClashBtn.addEventListener('click', () => {
        if (!currentConfig) return
        void showPreviewModal(api, currentConfig, 'clash')
      })

      previewSbBtn.addEventListener('click', () => {
        if (!currentConfig) return
        void showPreviewModal(api, currentConfig, 'singbox')
      })

      resetBtn.addEventListener('click', async () => {
        if (dirty && !(await showConfirm(t.nodes.resetConfirm))) return
        await load()
      })

      saveBtn.addEventListener('click', () => void save())

      searchInput.addEventListener('input', () => {
        searchText = searchInput.value
        render()
      })

      protocolSelect.addEventListener('change', () => {
        protocolFilter = protocolSelect.value
        render()
      })

      statusSelect.addEventListener('change', () => {
        statusFilter = statusSelect.value as StatusFilter
        render()
      })

      clearFiltersBtn.addEventListener('click', resetFilters)

      enableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        const targets = isFiltered() ? getFilteredEntries().map((e) => e.node) : currentConfig.nodes
        if (targets.length === 0) return
        for (const node of targets) node.enabled = true
        setDirty(true)
        render()
      })

      disableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        const targets = isFiltered() ? getFilteredEntries().map((e) => e.node) : currentConfig.nodes
        if (targets.length === 0) return
        for (const node of targets) node.enabled = false
        setDirty(true)
        render()
      })

      dedupeBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        const seen = new Set<string>()
        const before = currentConfig.nodes.length
        currentConfig.nodes = currentConfig.nodes.filter((node) => {
          const key = getNodeDuplicateKey(node)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        const removed = before - currentConfig.nodes.length
        if (removed > 0) {
          setDirty(true)
          render()
          showToast(t.nodes.dedupeDone({ count: removed }), 'success')
        } else {
          showToast(t.nodes.dedupeNone, 'info')
        }
      })

      cleanDisabledBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const disabledCount = currentConfig.nodes.filter((n) => n.enabled === false).length
        if (disabledCount === 0) return
        if (!(await showConfirm(t.nodes.cleanDisabledConfirm({ count: disabledCount })))) return
        currentConfig.nodes = currentConfig.nodes.filter((n) => n.enabled !== false)
        setDirty(true)
        render()
        showToast(t.nodes.cleanDisabledDone({ count: disabledCount }), 'success')
      })

      copyAllBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const sourceNodes = isFiltered()
          ? getFilteredEntries().map((e) => e.node)
          : currentConfig.nodes
        const text = serializeNodesToUriText(sourceNodes)
        if (!text) {
          showToast(t.nodes.noEnabledNodes, 'info')
          return
        }
        const count = sourceNodes.filter((n) => n.enabled !== false).length
        try {
          await navigator.clipboard.writeText(text)
          showToast(t.nodes.copiedAllUri({ count }), 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        }
      })

      keyHandler = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          if (document.querySelector('.modal-overlay')) return
          e.preventDefault()
          void save()
        }
      }
      document.addEventListener('keydown', keyHandler)

      void load()
    },
    unmount(): void {
      unmounted = true
      if (keyHandler) {
        document.removeEventListener('keydown', keyHandler)
        keyHandler = null
      }
    },
    isDirty(): boolean {
      return dirty
    },
  }
}
