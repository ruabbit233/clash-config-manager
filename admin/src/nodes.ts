import { createDefaultSubscriptionConfig, generateId } from '@shared/schema'
import { serializeNodesToUriText, serializeProxyUri } from '@shared/uri'
import type { ProxyNode, ProxyProtocol, SubscriptionConfig } from '@shared/types'
import { ApiClient, ApiError } from './api'
import { getElementById } from './dom'
import { t } from './i18n'
import { createLoadErrorCard, renderLoadingBar, renderNodeSkeletons } from './loading'
import {
  iconArrowDown,
  iconArrowUp,
  iconCopy,
  iconDuplicate,
  iconEdit,
  iconEye,
  iconPlus,
  iconQr,
  iconRefresh,
  iconSave,
  iconSearch,
  iconTrash,
  iconUpload,
} from './icons'
import { showImportModal } from './importModal'
import { showConfirm, showPrompt } from './modal'
import { showNodeFormModal } from './nodeFormModal'
import type { Page } from './page'
import { showPreviewModal } from './previewModal'
import { showToast } from './toast'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const PROTOCOL_LABELS: Record<ProxyProtocol, string> = {
  vless: 'VLESS',
  ss: 'SS',
  trojan: 'Trojan',
  vmess: 'VMess',
  hysteria2: 'Hysteria2',
  tuic: 'TUIC',
}

const getNodeBadges = (node: ProxyNode): string[] => {
  const badges: string[] = []
  if (node.type === 'vless') {
    badges.push(node.network.toUpperCase())
    if (node.realityPublicKey) {
      badges.push('Reality')
      if (node.supportX25519Mlkem768) badges.push('MLKEM768')
    } else if (node.tls) {
      badges.push('TLS')
    }
    if (node.encryption && node.encryption.toLowerCase() !== 'none') badges.push('PQ-Enc')
    if (node.flow) badges.push(node.flow.replace(/^xtls-rprx-/, ''))
  } else if (node.type === 'trojan') {
    badges.push(node.network.toUpperCase(), 'TLS')
  } else if (node.type === 'vmess') {
    badges.push(node.network.toUpperCase())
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
  }
  return badges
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

      container.innerHTML = `
        <div class="nodes-page">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <button id="nodes-import" class="btn btn-secondary">${iconUpload} ${t.nodes.importBtn}</button>
              <button id="nodes-add" class="btn btn-secondary">${iconPlus} ${t.nodes.addBtn}</button>
              <button id="nodes-preview" class="btn btn-ghost">${iconEye} ${t.nodes.previewBtn}</button>
            </div>
            <div class="page-toolbar-group">
              <span id="nodes-dirty-badge" class="dirty-badge" hidden>${t.nodes.unsavedHint}</span>
              <button id="nodes-reset" class="btn btn-secondary">${iconRefresh} ${t.nodes.reset}</button>
              <button id="nodes-save" class="btn btn-primary">${iconSave} ${t.nodes.save}</button>
            </div>
          </div>

          <div class="nodes-filter-bar card">
            <div class="versions-search">
              <span class="versions-search-icon">${iconSearch}</span>
              <input id="nodes-search" class="versions-search-input" type="text" placeholder="${t.nodes.searchPlaceholder}" />
            </div>
            <select id="nodes-protocol-filter" class="nodes-protocol-select">
              <option value="">${t.nodes.allProtocols}</option>
              <option value="vless">VLESS</option>
              <option value="ss">SS</option>
              <option value="trojan">Trojan</option>
              <option value="vmess">VMess</option>
              <option value="hysteria2">Hysteria2</option>
              <option value="tuic">TUIC</option>
            </select>
            <div class="nodes-batch-actions">
              <button id="nodes-enable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.enableAll}</button>
              <button id="nodes-disable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.disableAll}</button>
              <button id="nodes-copy-all" type="button" class="btn btn-ghost btn-sm">${iconCopy} ${t.nodes.copyAllUri}</button>
            </div>
            <span id="nodes-summary" class="nodes-summary"></span>
          </div>

          <div id="nodes-list" class="nodes-list"></div>
        </div>
      `

      const listEl = getElementById<HTMLDivElement>('nodes-list')
      const summaryEl = getElementById<HTMLSpanElement>('nodes-summary')
      const dirtyBadge = getElementById<HTMLSpanElement>('nodes-dirty-badge')
      const searchInput = getElementById<HTMLInputElement>('nodes-search')
      const protocolSelect = getElementById<HTMLSelectElement>('nodes-protocol-filter')
      const enableAllBtn = getElementById<HTMLButtonElement>('nodes-enable-all')
      const disableAllBtn = getElementById<HTMLButtonElement>('nodes-disable-all')
      const copyAllBtn = getElementById<HTMLButtonElement>('nodes-copy-all')
      const importBtn = getElementById<HTMLButtonElement>('nodes-import')
      const addBtn = getElementById<HTMLButtonElement>('nodes-add')
      const previewBtn = getElementById<HTMLButtonElement>('nodes-preview')
      const resetBtn = getElementById<HTMLButtonElement>('nodes-reset')
      const saveBtn = getElementById<HTMLButtonElement>('nodes-save')

      const setDirty = (value: boolean) => {
        dirty = value
        dirtyBadge.hidden = !value
      }

      const setLoading = (loading: boolean) => {
        isLoading = loading
        importBtn.disabled = loading
        addBtn.disabled = loading
        previewBtn.disabled = loading || !currentConfig
        resetBtn.disabled = loading
        saveBtn.disabled = loading || !currentConfig
        enableAllBtn.disabled = loading || !currentConfig
        disableAllBtn.disabled = loading || !currentConfig
        copyAllBtn.disabled = loading || !currentConfig
        searchInput.disabled = loading
        protocolSelect.disabled = loading
      }

      const render = () => {
        if (isLoading || !currentConfig) return

        const total = currentConfig.nodes.length
        const enabled = currentConfig.nodes.filter((n) => n.enabled !== false).length
        summaryEl.textContent = t.nodes.summary({ enabled, total })

        const q = searchText.trim().toLowerCase()
        const filtered = currentConfig.nodes
          .map((node, index) => ({ node, index }))
          .filter(({ node }) => {
            if (protocolFilter && node.type !== protocolFilter) return false
            if (!q) return true
            return (
              node.name.toLowerCase().includes(q) ||
              node.server.toLowerCase().includes(q) ||
              String(node.port).includes(q)
            )
          })

        if (total === 0) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.nodes.empty}</div>`
          return
        }
        if (filtered.length === 0) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.nodes.emptyFilter}</div>`
          return
        }

        listEl.innerHTML = ''
        for (const { node, index } of filtered) {
          const row = document.createElement('div')
          row.className = `node-card card${node.enabled === false ? ' is-disabled' : ''}`

          const left = document.createElement('div')
          left.className = 'node-card-main'

          const toggle = document.createElement('input')
          toggle.type = 'checkbox'
          toggle.className = 'node-enable-check'
          toggle.checked = node.enabled !== false
          toggle.setAttribute('aria-label', t.nodes.enableToggle)
          toggle.addEventListener('change', () => {
            node.enabled = toggle.checked
            setDirty(true)
            render()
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
            chip.className = 'meta-badge'
            chip.textContent = b
            titleLine.append(chip)
          }

          const addr = document.createElement('div')
          addr.className = 'node-addr'
          addr.textContent = `${node.server}:${node.port}`

          info.append(titleLine, addr)
          left.append(toggle, info)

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

          const canMove = !q && !protocolFilter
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
                name: `${node.name} (副本)`,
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
        summaryEl.innerHTML = `<span class="loading-spinner loading-spinner--sm" aria-hidden="true"></span> ${t.versions.loading}`
        listEl.classList.remove('fade-in-panel')
        listEl.innerHTML = `${renderLoadingBar(t.app.loadingConfig)}${renderNodeSkeletons(4)}`

        try {
          const res = await api.getConfig()
          if (unmounted || seq !== loadSeq) return
          currentConfig = cloneConfig(res.config)
          setDirty(false)
          setLoading(false)
          render()
          listEl.classList.add('fade-in-panel')
        } catch (error) {
          if (unmounted || seq !== loadSeq) return
          if (error instanceof ApiError && error.status === 404) {
            currentConfig = createDefaultSubscriptionConfig()
            setDirty(false)
            setLoading(false)
            render()
            listEl.classList.add('fade-in-panel')
            return
          }
          const message = error instanceof Error ? error.message : String(error)
          summaryEl.textContent = ''
          listEl.innerHTML = ''
          listEl.appendChild(createLoadErrorCard(message, () => void load()))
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
        const imported = await showImportModal()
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

      previewBtn.addEventListener('click', () => {
        if (!currentConfig) return
        void showPreviewModal(api, currentConfig, 'clash')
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

      enableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        for (const node of currentConfig.nodes) node.enabled = true
        setDirty(true)
        render()
      })

      disableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        for (const node of currentConfig.nodes) node.enabled = false
        setDirty(true)
        render()
      })

      copyAllBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const text = serializeNodesToUriText(currentConfig.nodes)
        if (!text) {
          showToast(t.nodes.noEnabledNodes, 'info')
          return
        }
        const count = currentConfig.nodes.filter((n) => n.enabled !== false).length
        try {
          await navigator.clipboard.writeText(text)
          showToast(t.nodes.copiedAllUri({ count }), 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        }
      })

      keyHandler = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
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
