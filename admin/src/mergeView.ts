import { MergeView } from '@codemirror/merge'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { oneDark } from '@codemirror/theme-one-dark'
import { iconCopy } from './icons'
import { t } from './i18n'
import { createModal } from './modal'
import { showToast } from './toast'

export interface MergeViewOptions {
  title: string
  leftLabel: string
  rightLabel: string
  leftContent: string
  rightContent: string
  copyLabel?: string
}

const READONLY_EXTENSIONS = [oneDark, EditorView.editable.of(false), EditorState.readOnly.of(true)]

export function renderMergeView(opts: MergeViewOptions): void {
  let merge: MergeView | null = null
  const modal = createModal({
    title: opts.title,
    large: true,
    cardClass: 'merge-view-card',
    onClose: () => {
      merge?.destroy()
      merge = null
    },
  })

  const labels = document.createElement('div')
  labels.className = 'merge-view-labels'
  const leftLbl = document.createElement('span')
  leftLbl.className = 'merge-view-label'
  leftLbl.textContent = opts.leftLabel
  const rightLbl = document.createElement('span')
  rightLbl.className = 'merge-view-label'
  rightLbl.textContent = opts.rightLabel
  labels.append(leftLbl, rightLbl)

  modal.card.insertBefore(labels, modal.body)
  modal.body.classList.add('merge-view-host', 'modal-body-pane')

  merge = new MergeView({
    parent: modal.body,
    a: { doc: opts.leftContent, extensions: READONLY_EXTENSIONS },
    b: { doc: opts.rightContent, extensions: READONLY_EXTENSIONS },
    revertControls: undefined,
    highlightChanges: true,
    gutter: true,
    collapseUnchanged: { margin: 3, minSize: 4 },
  })

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'btn btn-secondary btn-sm'
  copyBtn.innerHTML = `${iconCopy} <span>${opts.copyLabel ?? t.versions.diffCopy}</span>`
  copyBtn.addEventListener('click', async () => {
    const lines = [
      `--- ${opts.leftLabel}`,
      `+++ ${opts.rightLabel}`,
      '',
      '# left',
      opts.leftContent,
      '',
      '# right',
      opts.rightContent,
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      showToast(t.versions.diffCopied, 'success')
    } catch {
      showToast(t.versions.error, 'error')
    }
  })

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'btn btn-primary btn-sm'
  closeBtn.textContent = t.versions.previewClose
  closeBtn.addEventListener('click', modal.close)

  modal.footer.append(copyBtn, closeBtn)
}
