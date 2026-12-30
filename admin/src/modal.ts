import { t } from './i18n'
import { iconX } from './icons'
import { querySelectorRequired } from './dom'

export interface ModalOptions {
  title: string
  large?: boolean
  cardClass?: string
  ariaLabel?: string
  onClose?: () => void
}

export interface ModalHandle {
  overlay: HTMLDivElement
  card: HTMLDivElement
  body: HTMLDivElement
  footer: HTMLDivElement
  close: () => void
}

export function createModal(opts: ModalOptions): ModalHandle {
  const previousFocus = document.activeElement
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'

  const card = document.createElement('div')
  const classes = ['modal-card']
  if (opts.large) classes.push('modal-card-lg')
  if (opts.cardClass) classes.push(opts.cardClass)
  card.className = classes.join(' ')
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-modal', 'true')
  card.setAttribute('aria-label', opts.ariaLabel ?? opts.title)

  const header = document.createElement('div')
  header.className = 'modal-header'
  const titleEl = document.createElement('span')
  titleEl.className = 'modal-title'
  titleEl.textContent = opts.title
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'modal-close btn-icon'
  closeBtn.setAttribute('aria-label', t.modal.close)
  closeBtn.innerHTML = iconX
  header.append(titleEl, closeBtn)

  const body = document.createElement('div')
  body.className = 'modal-body'

  const footer = document.createElement('div')
  footer.className = 'modal-footer'

  card.append(header, body, footer)
  overlay.append(card)
  document.body.append(overlay)

  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    document.removeEventListener('keydown', onKey)
    overlay.remove()
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
      previousFocus.focus()
    }
    opts.onClose?.()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', onKey)
  closeBtn.addEventListener('click', close)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  return { overlay, card, body, footer, close }
}

export function showConfirm(message: string, title: string = t.modal.confirm): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: boolean) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({ title, onClose: () => finish(false) })
    modal.body.textContent = message

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(false))

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.modal.ok
    okBtn.addEventListener('click', () => finish(true))

    modal.footer.append(cancelBtn, okBtn)
    okBtn.focus()
  })
}

export function showPrompt(
  message: string,
  defaultValue: string = '',
  title: string = t.modal.confirm,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: string | null) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({ title, onClose: () => finish(null) })

    const label = document.createElement('div')
    label.className = 'modal-message'
    label.textContent = message

    const input = document.createElement('input')
    input.className = 'modal-input'
    input.value = defaultValue
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) finish(input.value)
    })

    modal.body.append(label, input)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(null))

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.modal.ok
    okBtn.addEventListener('click', () => finish(input.value))

    modal.footer.append(cancelBtn, okBtn)
    input.focus()
    input.select()
  })
}

export function showSubscriptionDialog(): Promise<{ name: string; path: string } | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: { name: string; path: string } | null) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({
      title: t.subscriptions.add,
      onClose: () => finish(null),
    })

    const form = document.createElement('form')
    form.id = 'subscription-create-form'
    form.className = 'subscription-form'

    const nameLabel = document.createElement('label')
    nameLabel.textContent = t.subscriptions.namePrompt
    nameLabel.htmlFor = 'subscription-name-input'
    const name = document.createElement('input')
    name.id = nameLabel.htmlFor
    name.className = 'modal-input'
    name.placeholder = t.subscriptions.namePlaceholder
    name.maxLength = 128
    name.required = true

    const pathLabel = document.createElement('label')
    pathLabel.textContent = t.subscriptions.pathPrompt
    pathLabel.htmlFor = 'subscription-path-input'
    const path = document.createElement('input')
    path.id = pathLabel.htmlFor
    path.className = 'modal-input'
    path.value = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    path.maxLength = 64
    path.required = true
    path.spellcheck = false

    const hint = document.createElement('p')
    hint.textContent = t.subscriptions.pathHint
    const preview = document.createElement('code')
    const updatePreview = () => {
      preview.textContent = `${window.location.origin}/bus/${path.value.trim()}`
    }
    path.addEventListener('input', updatePreview)
    updatePreview()

    const error = document.createElement('p')
    error.setAttribute('role', 'alert')
    error.className = 'subscription-form-error'
    form.append(nameLabel, name, pathLabel, path, hint, preview, error)
    modal.body.append(form)

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'btn btn-secondary'
    cancel.textContent = t.modal.cancel
    cancel.addEventListener('click', () => finish(null))

    const submit = document.createElement('button')
    submit.className = 'btn btn-primary'
    submit.textContent = t.subscriptions.add
    submit.type = 'submit'
    submit.setAttribute('form', form.id)
    modal.footer.append(cancel, submit)

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const nextName = name.value.trim()
      const nextPath = path.value.trim()
      if (!nextName || nextName.length > 128 || /\p{Cc}/u.test(name.value)) {
        error.textContent = t.subscriptions.invalidName
        name.focus()
        return
      }
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(nextPath)) {
        error.textContent = t.subscriptions.invalidPath
        path.focus()
        return
      }
      finish({ name: nextName, path: nextPath })
    })
    name.focus()
  })
}

export type VersionPreviewAction = 'rollback' | 'diff' | 'close'

export interface VersionPreviewOptions {
  title: string
  originalContent: string
  isCurrent: boolean
  identicalToCurrent: boolean
  rollbackLabel: string
  diffLabel: string
  closeLabel: string
  identicalNotice: string
  isCurrentNotice: string
}

export function showVersionPreview(opts: VersionPreviewOptions): Promise<VersionPreviewAction> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: VersionPreviewAction) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({
      title: opts.title,
      large: true,
      onClose: () => finish('close'),
    })
    modal.body.classList.add('modal-body-pane')

    if (opts.isCurrent || opts.identicalToCurrent) {
      const notice = document.createElement('div')
      notice.className = 'preview-notice'
      notice.textContent = opts.isCurrent ? opts.isCurrentNotice : opts.identicalNotice
      modal.body.appendChild(notice)
    }

    const contentPane = document.createElement('pre')
    contentPane.className = 'preview-pane preview-pane-content'
    contentPane.textContent = opts.originalContent
    modal.body.appendChild(contentPane)

    const diffBtn = document.createElement('button')
    diffBtn.type = 'button'
    diffBtn.className = 'btn btn-secondary'
    diffBtn.textContent = opts.diffLabel
    diffBtn.disabled = opts.isCurrent || opts.identicalToCurrent
    diffBtn.addEventListener('click', () => finish('diff'))

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'btn btn-secondary'
    closeBtn.textContent = opts.closeLabel
    closeBtn.addEventListener('click', () => finish('close'))

    const rollbackBtn = document.createElement('button')
    rollbackBtn.type = 'button'
    rollbackBtn.className = 'btn btn-primary'
    rollbackBtn.textContent = opts.rollbackLabel
    rollbackBtn.disabled = opts.isCurrent
    rollbackBtn.addEventListener('click', () => finish('rollback'))

    modal.footer.append(diffBtn, closeBtn, rollbackBtn)
    closeBtn.focus()
  })
}

export { querySelectorRequired }
