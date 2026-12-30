import type { SubscriptionConfig, SubscriptionTarget } from '@shared/types'
import { ApiClient } from './api'
import { t } from './i18n'
import { iconCopy } from './icons'
import { renderLoadingBar } from './loading'
import { createModal } from './modal'
import { showToast } from './toast'

type PreviewTab = 'clash' | 'singbox' | 'uri' | 'raw'

export const showPreviewModal = async (
  api: ApiClient,
  config: SubscriptionConfig,
  initialTarget: SubscriptionTarget = 'clash',
): Promise<void> => {
  const modal = createModal({ title: t.nodes.previewTitle, large: true })

  const tabs = document.createElement('div')
  tabs.className = 'preview-tabs'

  const makeTabBtn = (label: string) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'btn btn-secondary btn-sm'
    btn.textContent = label
    return btn
  }

  const btnClash = makeTabBtn(t.nodes.previewTabClash)
  const btnSingbox = makeTabBtn(t.nodes.previewTabSingbox)
  const btnUri = makeTabBtn(t.nodes.previewTabUri)
  const btnRaw = makeTabBtn(t.nodes.previewTabRawUri)
  tabs.append(btnClash, btnSingbox, btnUri, btnRaw)

  const loadingHost = document.createElement('div')
  loadingHost.innerHTML = renderLoadingBar(t.app.loadingPreview)

  const pre = document.createElement('pre')
  pre.className = 'preview-output'
  pre.hidden = true
  modal.body.append(tabs, loadingHost, pre)

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'btn btn-secondary'
  copyBtn.disabled = true
  copyBtn.innerHTML = `${iconCopy} ${t.nodes.previewCopy}`

  let requestSeq = 0
  let currentText = ''
  let cachedClash: string | null = null
  let cachedSingbox: string | null = null
  let cachedUri: { base64: string; raw: string } | null = null

  const tabButtons: Record<PreviewTab, HTMLButtonElement> = {
    clash: btnClash,
    singbox: btnSingbox,
    uri: btnUri,
    raw: btnRaw,
  }

  const loadTab = async (tab: PreviewTab) => {
    const seq = ++requestSeq
    for (const [key, btn] of Object.entries(tabButtons)) {
      btn.classList.toggle('is-active', key === tab)
    }
    loadingHost.hidden = false
    pre.hidden = true
    pre.classList.remove('fade-in-panel')
    copyBtn.disabled = true
    try {
      let nextText = ''
      if (tab === 'clash') {
        if (cachedClash === null) {
          cachedClash = (await api.previewConfig(config, 'clash')).content
        }
        nextText = cachedClash
      } else if (tab === 'singbox') {
        if (cachedSingbox === null) {
          cachedSingbox = (await api.previewConfig(config, 'singbox')).content
        }
        nextText = cachedSingbox
      } else {
        if (cachedUri === null) {
          const res = await api.previewConfig(config, 'uri')
          cachedUri = { base64: res.content, raw: res.rawUriText ?? '' }
        }
        nextText = tab === 'uri' ? cachedUri.base64 : cachedUri.raw
      }
      if (seq !== requestSeq) return
      currentText = nextText
      pre.textContent = currentText || '(空)'
      loadingHost.hidden = true
      pre.hidden = false
      pre.classList.add('fade-in-panel')
      copyBtn.disabled = !currentText
    } catch (error) {
      if (seq !== requestSeq) return
      currentText = ''
      pre.textContent = error instanceof Error ? error.message : String(error)
      loadingHost.hidden = true
      pre.hidden = false
      copyBtn.disabled = true
    }
  }

  btnClash.addEventListener('click', () => void loadTab('clash'))
  btnSingbox.addEventListener('click', () => void loadTab('singbox'))
  btnUri.addEventListener('click', () => void loadTab('uri'))
  btnRaw.addEventListener('click', () => void loadTab('raw'))

  copyBtn.addEventListener('click', async () => {
    if (!currentText) return
    try {
      await navigator.clipboard.writeText(currentText)
      showToast(t.nodes.previewCopied, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'error')
    }
  })

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'btn btn-primary'
  closeBtn.textContent = t.versions.previewClose
  closeBtn.addEventListener('click', modal.close)

  modal.footer.append(copyBtn, closeBtn)
  void loadTab(initialTarget)
}
