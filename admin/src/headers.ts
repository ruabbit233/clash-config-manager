import {
  buildContentDisposition,
  extractContentDispositionDisplayName,
  extractProfileTitleDisplayName,
  formatSubscriptionUserinfo,
  normalizeOutgoingHeader,
  normalizeProfileTitleValue,
  parseSubscriptionUserinfo,
} from '@shared/headers'
import type { HeadersConfig } from '@shared/types'
import { ApiClient } from './api'
import { getElementById, querySelectorRequired } from './dom'
import { t } from './i18n'
import { iconGlobe, iconPlus, iconRefresh, iconSave, iconSliders, iconTrash } from './icons'
import { createLoadErrorCard, renderHeaderSkeletons, renderLoadingBar } from './loading'
import { showConfirm } from './modal'
import type { Page } from './page'
import { showToast } from './toast'

const BYTES_PER_GB = 1024 * 1024 * 1024

const MANAGED_KEYS = new Set([
  'content-disposition',
  'profile-title',
  'profile-update-interval',
  'profile-web-page-url',
  'support-url',
  'subscription-userinfo',
])

const bytesToGbString = (bytes?: number): string => {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  const gb = bytes / BYTES_PER_GB
  return Number.isInteger(gb) ? String(gb) : String(Math.round(gb * 100) / 100)
}

const unixToDateInput = (unix?: number): string => {
  if (unix === undefined || !Number.isFinite(unix) || unix <= 0) return ''
  const d = new Date(unix * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const dateInputToUnix = (value: string): number | undefined => {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined
  const [y, m, d] = trimmed.split('-').map((s) => Number.parseInt(s, 10))
  const ms = Date.UTC(y, m - 1, d, 23, 59, 59)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined
}

const parseGb = (raw: string): { ok: true; bytes?: number } | { ok: false } => {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true }
  const num = Number.parseFloat(trimmed)
  if (!Number.isFinite(num) || num < 0) return { ok: false }
  return { ok: true, bytes: Math.round(num * BYTES_PER_GB) }
}

const INTERVAL_PRESETS = [6, 12, 24, 72] as const

const CUSTOM_PRESETS: ReadonlyArray<{ label: string; key: string; val: string }> = [
  { label: '禁用缓存 (no-store)', key: 'Cache-Control', val: 'no-store' },
  { label: '禁止收录 (noindex)', key: 'X-Robots-Tag', val: 'noindex' },
]

export function createHeadersPage(): Page {
  let headersDirty = false
  let unmounted = false
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  return {
    mount(container: HTMLElement, api: ApiClient): void {
      headersDirty = false
      unmounted = false
      let loadSeq = 0
      let loaded = false

      container.innerHTML = `
        <div class="headers-page">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <span id="headers-dirty-badge" class="dirty-badge" hidden>${t.headers.unsavedHint}</span>
            </div>
            <div class="page-toolbar-group">
              <button id="headers-reset" class="btn btn-secondary">${iconRefresh} ${t.headers.reset}</button>
              <button id="headers-save" class="btn btn-primary">${iconSave} ${t.headers.save}</button>
            </div>
          </div>

          <div id="headers-loading"></div>
          <div id="headers-body" class="headers-body" hidden>

            <section class="rules-card card">
              <div class="rules-card-head">
                <div class="rules-title-group">
                  <h3 class="rules-section-title">
                    <span class="section-icon">${iconGlobe}</span>
                    ${t.headers.profileSectionTitle}
                  </h3>
                  <p class="rules-card-desc">${t.headers.profileSectionDesc}</p>
                </div>
              </div>

              <div class="headers-grid">
                <label class="form-field form-field--full">
                  <span class="form-label">${t.headers.displayNameLabel}</span>
                  <input id="h-display-name" type="text" placeholder="${t.headers.displayNamePlaceholder}" />
                </label>

                <div class="form-field">
                  <label class="form-label" for="h-update-interval">${t.headers.updateIntervalLabel}</label>
                  <div class="headers-interval-wrap">
                    <input id="h-update-interval" type="number" min="1" step="1" placeholder="${t.headers.updateIntervalPlaceholder}" />
                    <div class="headers-interval-chips">
                      ${INTERVAL_PRESETS.map(
                        (h) =>
                          `<button type="button" class="quick-chip-btn" data-interval="${h}">${h}h</button>`,
                      ).join('')}
                    </div>
                  </div>
                </div>

                <label class="form-field">
                  <span class="form-label">${t.headers.webPageUrlLabel}</span>
                  <input id="h-web-page-url" type="url" placeholder="https://example.com" />
                </label>

                <label class="form-field form-field--full">
                  <span class="form-label">${t.headers.supportUrlLabel}</span>
                  <input id="h-support-url" type="url" placeholder="https://t.me/your_group" />
                </label>
              </div>

              <div class="rules-divider"></div>
              <div class="headers-subsection-label">${t.headers.userinfoSectionLabel}</div>
              <div class="headers-grid headers-grid--four">
                <label class="form-field">
                  <span class="form-label">${t.headers.uploadGbLabel}</span>
                  <input id="h-upload-gb" type="number" min="0" step="0.01" placeholder="0" />
                </label>
                <label class="form-field">
                  <span class="form-label">${t.headers.downloadGbLabel}</span>
                  <input id="h-download-gb" type="number" min="0" step="0.01" placeholder="0" />
                </label>
                <label class="form-field">
                  <span class="form-label">${t.headers.totalGbLabel}</span>
                  <input id="h-total-gb" type="number" min="0" step="0.01" placeholder="100" />
                </label>
                <label class="form-field">
                  <span class="form-label">${t.headers.expireDateLabel}</span>
                  <input id="h-expire-date" type="date" />
                </label>
              </div>

              <div class="headers-preview-wrap">
                <div class="form-label">${t.headers.encodedPreviewLabel}</div>
                <pre id="headers-preview" class="headers-preview-box">${t.headers.encodedPreviewEmpty}</pre>
              </div>
            </section>

            <section class="rules-card card">
              <div class="rules-card-head">
                <div class="rules-title-group">
                  <h3 class="rules-section-title">
                    <span class="section-icon">${iconSliders}</span>
                    ${t.headers.customSectionTitle}
                  </h3>
                  <p class="rules-card-desc">${t.headers.customSectionDesc}</p>
                </div>
                <button id="headers-add" type="button" class="btn btn-secondary btn-sm">${iconPlus} ${t.headers.add}</button>
              </div>

              <div class="rules-quick-bar">
                <span class="rules-quick-label">${t.headers.quickAddLabel}</span>
                ${CUSTOM_PRESETS.map(
                  (preset, idx) =>
                    `<button type="button" class="quick-chip-btn" data-custom-preset="${idx}">${preset.label}</button>`,
                ).join('')}
              </div>

              <div id="headers-list" class="headers-custom-list"></div>
            </section>

          </div>
        </div>
      `

      const loadingEl = getElementById<HTMLDivElement>('headers-loading')
      const bodyEl = getElementById<HTMLDivElement>('headers-body')
      const dirtyBadge = getElementById<HTMLSpanElement>('headers-dirty-badge')
      const saveBtn = getElementById<HTMLButtonElement>('headers-save')
      const resetBtn = getElementById<HTMLButtonElement>('headers-reset')
      const addBtn = getElementById<HTMLButtonElement>('headers-add')
      const list = getElementById<HTMLDivElement>('headers-list')
      const previewEl = getElementById<HTMLPreElement>('headers-preview')

      const displayNameInput = getElementById<HTMLInputElement>('h-display-name')
      const updateIntervalInput = getElementById<HTMLInputElement>('h-update-interval')
      const webPageUrlInput = getElementById<HTMLInputElement>('h-web-page-url')
      const supportUrlInput = getElementById<HTMLInputElement>('h-support-url')
      const uploadGbInput = getElementById<HTMLInputElement>('h-upload-gb')
      const downloadGbInput = getElementById<HTMLInputElement>('h-download-gb')
      const totalGbInput = getElementById<HTMLInputElement>('h-total-gb')
      const expireDateInput = getElementById<HTMLInputElement>('h-expire-date')

      const setDirty = (value: boolean) => {
        headersDirty = value
        dirtyBadge.hidden = !value
      }

      const buildManagedHeaders = (validate: boolean): HeadersConfig | null => {
        const out: HeadersConfig = {}

        const displayName = displayNameInput.value.trim()
        if (displayName) {
          out['Content-Disposition'] = buildContentDisposition(displayName, 'subscription')
          out['profile-title'] = normalizeProfileTitleValue(displayName)
        }

        const intervalRaw = updateIntervalInput.value.trim()
        if (intervalRaw) {
          const parsed = Number.parseInt(intervalRaw, 10)
          if (!Number.isInteger(parsed) || parsed < 1 || String(parsed) !== intervalRaw) {
            if (validate) {
              updateIntervalInput.focus()
              showToast(t.headers.invalidInterval, 'error')
              return null
            }
          } else {
            out['profile-update-interval'] = String(parsed)
          }
        }

        const webUrl = webPageUrlInput.value.trim()
        if (webUrl) {
          if (validate && !/^https?:\/\//i.test(webUrl)) {
            webPageUrlInput.focus()
            showToast(t.headers.invalidUrl, 'error')
            return null
          }
          out['profile-web-page-url'] = webUrl
        }

        const supUrl = supportUrlInput.value.trim()
        if (supUrl) {
          if (validate && !/^https?:\/\//i.test(supUrl)) {
            supportUrlInput.focus()
            showToast(t.headers.invalidUrl, 'error')
            return null
          }
          out['support-url'] = supUrl
        }

        const up = parseGb(uploadGbInput.value)
        const down = parseGb(downloadGbInput.value)
        const total = parseGb(totalGbInput.value)
        if (!up.ok || !down.ok || !total.ok) {
          if (validate) {
            showToast(t.headers.invalidTraffic, 'error')
            return null
          }
        } else {
          const expire = dateInputToUnix(expireDateInput.value)
          const formatted = formatSubscriptionUserinfo({
            upload: up.bytes,
            download: down.bytes,
            total: total.bytes,
            expire,
          })
          if (formatted) {
            out['subscription-userinfo'] = formatted
          }
        }

        return out
      }

      const updatePreview = () => {
        const managed = buildManagedHeaders(false) ?? {}
        const entries = Object.entries(managed)
        if (entries.length === 0) {
          previewEl.textContent = t.headers.encodedPreviewEmpty
          return
        }
        previewEl.textContent = entries.map(([k, v]) => `${k}: ${v}`).join('\n')
      }

      const renderEmptyState = () => {
        if (list.querySelector('.header-row')) return
        list.innerHTML = `<div class="rules-empty-inline">${t.headers.customEmpty}</div>`
      }

      const renderRow = (key = '', val = '') => {
        const emptyHint = list.querySelector('.rules-empty-inline')
        if (emptyHint) emptyHint.remove()

        const row = document.createElement('div')
        row.className = 'header-row'

        const keyInput = document.createElement('input')
        keyInput.type = 'text'
        keyInput.value = key
        keyInput.placeholder = t.headers.keyPlaceholder
        keyInput.className = 'h-key'

        const valInput = document.createElement('input')
        valInput.type = 'text'
        valInput.value = val
        valInput.placeholder = t.headers.valuePlaceholder
        valInput.className = 'h-val'

        const delBtn = document.createElement('button')
        delBtn.type = 'button'
        delBtn.className = 'h-del'
        delBtn.innerHTML = iconTrash
        delBtn.setAttribute('aria-label', t.headers.deleteRow)

        const errSpan = document.createElement('span')
        errSpan.className = 'h-err'
        errSpan.textContent = t.headers.invalidFormat

        row.append(keyInput, valInput, delBtn, errSpan)

        keyInput.addEventListener('blur', () => {
          const valid = /^[a-zA-Z0-9-]+$/.test(keyInput.value)
          errSpan.style.display = !valid && keyInput.value ? 'block' : 'none'
        })

        keyInput.addEventListener('input', () => setDirty(true))
        valInput.addEventListener('input', () => setDirty(true))

        delBtn.addEventListener('click', async () => {
          if (await showConfirm(t.headers.deleteRowConfirm)) {
            row.remove()
            renderEmptyState()
            setDirty(true)
          }
        })
        list.appendChild(row)
      }

      const setLoading = (loading: boolean) => {
        saveBtn.disabled = loading || !loaded
        resetBtn.disabled = loading
        addBtn.disabled = loading || !loaded
      }

      const populateForm = (headers: HeadersConfig) => {
        const lowerMap = new Map<string, string>()
        list.innerHTML = ''

        for (const [k, v] of Object.entries(headers)) {
          const lower = k.toLowerCase()
          if (MANAGED_KEYS.has(lower)) {
            lowerMap.set(lower, v)
          } else {
            renderRow(k, v)
          }
        }
        renderEmptyState()

        const cdRaw = lowerMap.get('content-disposition') ?? ''
        const titleRaw = lowerMap.get('profile-title') ?? ''
        displayNameInput.value =
          extractContentDispositionDisplayName(cdRaw) || extractProfileTitleDisplayName(titleRaw)
        updateIntervalInput.value = lowerMap.get('profile-update-interval') ?? ''
        webPageUrlInput.value = lowerMap.get('profile-web-page-url') ?? ''
        supportUrlInput.value = lowerMap.get('support-url') ?? ''

        const ui = parseSubscriptionUserinfo(lowerMap.get('subscription-userinfo') ?? '')
        uploadGbInput.value = bytesToGbString(ui.upload)
        downloadGbInput.value = bytesToGbString(ui.download)
        totalGbInput.value = bytesToGbString(ui.total)
        expireDateInput.value = unixToDateInput(ui.expire)

        updatePreview()
      }

      const loadHeaders = async () => {
        const seq = ++loadSeq
        loaded = false
        setLoading(true)
        bodyEl.hidden = true
        bodyEl.classList.remove('fade-in-panel')
        loadingEl.hidden = false
        loadingEl.innerHTML = `${renderLoadingBar(t.app.loadingHeaders)}<div class="headers-card">${renderHeaderSkeletons(4)}</div>`

        try {
          const headers = await api.getHeaders()
          if (unmounted || seq !== loadSeq) return
          populateForm(headers)
          setDirty(false)
          loaded = true
          loadingEl.hidden = true
          loadingEl.innerHTML = ''
          bodyEl.hidden = false
          bodyEl.classList.add('fade-in-panel')
          setLoading(false)
        } catch (e: unknown) {
          if (unmounted || seq !== loadSeq) return
          const msg = e instanceof Error ? e.message : String(e)
          loadingEl.innerHTML = ''
          loadingEl.appendChild(createLoadErrorCard(msg, () => void loadHeaders()))
          setLoading(false)
          showToast(msg, 'error')
        }
      }

      const save = async () => {
        if (!loaded) return
        const managed = buildManagedHeaders(true)
        if (!managed) return

        const config: HeadersConfig = { ...managed }
        let hasError = false

        list.querySelectorAll('.header-row').forEach((row) => {
          const k = querySelectorRequired<HTMLInputElement>(row, '.h-key').value.trim()
          const v = querySelectorRequired<HTMLInputElement>(row, '.h-val').value.trim()
          if (!k) return
          if (!/^[a-zA-Z0-9-]+$/.test(k)) {
            hasError = true
            return
          }
          config[k] = normalizeOutgoingHeader(k, v, 'subscription')
        })

        if (hasError) {
          showToast(t.headers.fixInvalid, 'error')
          return
        }

        try {
          saveBtn.disabled = true
          saveBtn.textContent = t.headers.saving
          await api.setHeaders(config)
          populateForm(config)
          setDirty(false)
          showToast(t.headers.saved, 'success')
        } catch (e: unknown) {
          showToast(e instanceof Error ? e.message : String(e), 'error')
        } finally {
          saveBtn.disabled = false
          saveBtn.innerHTML = `${iconSave} ${t.headers.save}`
        }
      }

      for (const el of [
        displayNameInput,
        updateIntervalInput,
        webPageUrlInput,
        supportUrlInput,
        uploadGbInput,
        downloadGbInput,
        totalGbInput,
        expireDateInput,
      ]) {
        el.addEventListener('input', () => {
          setDirty(true)
          updatePreview()
        })
        el.addEventListener('change', () => {
          setDirty(true)
          updatePreview()
        })
      }

      bodyEl.querySelectorAll<HTMLButtonElement>('button[data-interval]').forEach((btn) => {
        btn.addEventListener('click', () => {
          updateIntervalInput.value = btn.dataset.interval ?? ''
          setDirty(true)
          updatePreview()
        })
      })

      bodyEl.querySelectorAll<HTMLButtonElement>('button[data-custom-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number.parseInt(btn.dataset.customPreset ?? '-1', 10)
          const preset = CUSTOM_PRESETS[idx]
          if (!preset) return
          renderRow(preset.key, preset.val)
          setDirty(true)
        })
      })

      addBtn.addEventListener('click', () => {
        renderRow()
        setDirty(true)
      })

      resetBtn.addEventListener('click', async () => {
        if (headersDirty && !(await showConfirm(t.headers.resetConfirm))) return
        setDirty(false)
        void loadHeaders()
      })

      saveBtn.addEventListener('click', () => void save())

      keyHandler = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          if (document.querySelector('.modal-overlay')) return
          e.preventDefault()
          void save()
        }
      }
      document.addEventListener('keydown', keyHandler)

      void loadHeaders()
    },
    unmount(): void {
      unmounted = true
      if (keyHandler) {
        document.removeEventListener('keydown', keyHandler)
        keyHandler = null
      }
    },
    isDirty(): boolean {
      return headersDirty
    },
  }
}
