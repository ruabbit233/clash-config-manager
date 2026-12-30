import { renderSVG } from 'uqr'
import { t } from './i18n'
import { iconCopy } from './icons'
import { createModal } from './modal'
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
  const modal = createModal({ title: options.title, cardClass: 'qr-modal-card' })
  modal.body.classList.add('qr-modal-box')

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

    modal.body.append(tabBar)
    currentValue = options.tabs[0].value
  }

  modal.body.append(subtitleEl, qrWrap, hintEl, codeBox)

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'btn btn-secondary'
  copyBtn.innerHTML = `${iconCopy} ${t.qr.copy}`
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentValue)
      showToast(t.qr.copied, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'error')
    }
  })

  const okBtn = document.createElement('button')
  okBtn.type = 'button'
  okBtn.className = 'btn btn-primary'
  okBtn.textContent = t.modal.ok
  okBtn.addEventListener('click', modal.close)

  modal.footer.append(copyBtn, okBtn)
  renderValue(currentValue)
}
