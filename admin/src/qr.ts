import { renderSVG } from 'uqr'
import { t } from './i18n'
import { iconCopy, iconX } from './icons'
import { showToast } from './toast'

export interface QrTab {
  label: string
  value: string
}

export interface QrModalOptions {
  title: string
  subtitle?: string
  value: string
  tabs?: QrTab[]
}

export const showQrModal = (options: QrModalOptions): void => {
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'

  const card = document.createElement('div')
  card.className = 'modal-card qr-modal-card'
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-modal', 'true')

  const header = document.createElement('div')
  header.className = 'modal-header'
  const titleEl = document.createElement('span')
  titleEl.className = 'modal-title'
  titleEl.textContent = options.title
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'modal-close btn-icon'
  closeBtn.setAttribute('aria-label', t.modal.close)
  closeBtn.innerHTML = iconX
  header.append(titleEl, closeBtn)

  const body = document.createElement('div')
  body.className = 'modal-body qr-modal-box'

  let currentValue = options.value

  const qrWrap = document.createElement('div')
  qrWrap.className = 'qr-svg-wrap'

  const subtitleEl = document.createElement('div')
  subtitleEl.className = 'qr-subtitle'
  if (options.subtitle) {
    subtitleEl.textContent = options.subtitle
  } else {
    subtitleEl.hidden = true
  }

  const codeBox = document.createElement('code')
  codeBox.className = 'qr-code-text'

  const hintEl = document.createElement('p')
  hintEl.className = 'qr-hint'
  hintEl.textContent = t.qr.hint

  const renderValue = (val: string) => {
    currentValue = val
    qrWrap.innerHTML = renderSVG(val, {
      ecc: 'M',
      border: 2,
      blackColor: '#111827',
      whiteColor: '#ffffff',
    })
    codeBox.textContent = val
  }

  if (options.tabs && options.tabs.length > 0) {
    const tabBar = document.createElement('div')
    tabBar.className = 'preview-tabs qr-tabs'
    const buttons: HTMLButtonElement[] = []

    options.tabs.forEach((tab, idx) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `btn btn-secondary btn-sm${idx === 0 ? ' is-active' : ''}`
      btn.textContent = tab.label
      btn.addEventListener('click', () => {
        for (const item of buttons) item.classList.toggle('is-active', item === btn)
        renderValue(tab.value)
      })
      buttons.push(btn)
      tabBar.append(btn)
    })

    body.append(tabBar)
    currentValue = options.tabs[0].value
  }

  body.append(subtitleEl, qrWrap, hintEl, codeBox)

  const footer = document.createElement('div')
  footer.className = 'modal-footer'

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'btn btn-secondary'
  copyBtn.innerHTML = `${iconCopy} ${t.qr.copy}`

  const okBtn = document.createElement('button')
  okBtn.type = 'button'
  okBtn.className = 'btn btn-primary'
  okBtn.textContent = t.modal.ok

  footer.append(copyBtn, okBtn)
  card.append(header, body, footer)
  overlay.append(card)
  document.body.append(overlay)

  const destroy = () => {
    document.removeEventListener('keydown', onKey)
    overlay.remove()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') destroy()
  }
  document.addEventListener('keydown', onKey)
  closeBtn.addEventListener('click', destroy)
  okBtn.addEventListener('click', destroy)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) destroy()
  })
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentValue)
      showToast(t.qr.copied, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'error')
    }
  })

  renderValue(currentValue)
}
