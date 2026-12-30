import { importNodesFromText } from '@shared/uri'
import type { ProxyNode } from '@shared/types'
import { t } from './i18n'
import { createModal } from './modal'
import { showToast } from './toast'

export const showImportModal = (): Promise<ProxyNode[] | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (result: ProxyNode[] | null) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({
      title: t.nodes.importTitle,
      large: true,
      onClose: () => finish(null),
    })

    const textarea = document.createElement('textarea')
    textarea.className = 'modal-textarea import-textarea'
    textarea.placeholder = t.nodes.importPlaceholder
    textarea.rows = 12

    const errorBox = document.createElement('div')
    errorBox.className = 'import-errors'
    errorBox.hidden = true

    modal.body.append(textarea, errorBox)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(null))

    const submitBtn = document.createElement('button')
    submitBtn.type = 'button'
    submitBtn.className = 'btn btn-primary'
    submitBtn.textContent = t.nodes.importSubmit
    submitBtn.addEventListener('click', () => {
      const { nodes, errors } = importNodesFromText(textarea.value)
      if (nodes.length === 0) {
        errorBox.hidden = false
        errorBox.textContent = errors.length > 0 ? errors.join('\n') : t.nodes.importEmpty
        return
      }
      if (errors.length > 0) {
        showToast(t.nodes.importPartial({ added: nodes.length, skipped: errors.length }), 'info')
      }
      finish(nodes)
    })

    modal.footer.append(cancelBtn, submitBtn)
    textarea.focus()
  })
