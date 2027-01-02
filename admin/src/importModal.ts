import { getNodeDuplicateKey, importNodesFromText } from '@shared/uri'
import type { ProxyNode } from '@shared/types'
import { t } from './i18n'
import { createModal } from './modal'
import { showToast } from './toast'

const SUPPORTED_SCHEMES = [
  'vless://',
  'ss://',
  'trojan://',
  'vmess://',
  'hysteria2://',
  'tuic://',
  'anytls://',
  'wireguard://',
  'socks5://',
  'http://',
]

export const showImportModal = (
  existingNodes: readonly ProxyNode[] = [],
): Promise<ProxyNode[] | null> =>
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

    const existingKeys = new Set(existingNodes.map(getNodeDuplicateKey))

    const schemesBar = document.createElement('div')
    schemesBar.className = 'import-schemes-bar'
    const schemesLabel = document.createElement('span')
    schemesLabel.className = 'import-schemes-label'
    schemesLabel.textContent = t.nodes.importSupportedSchemes
    schemesBar.append(schemesLabel)
    for (const scheme of SUPPORTED_SCHEMES) {
      const chip = document.createElement('span')
      chip.className = 'meta-badge'
      chip.textContent = scheme
      schemesBar.append(chip)
    }

    const textarea = document.createElement('textarea')
    textarea.className = 'modal-textarea import-textarea'
    textarea.placeholder = t.nodes.importPlaceholder
    textarea.rows = 10

    const previewBar = document.createElement('div')
    previewBar.className = 'import-preview-bar'
    previewBar.hidden = true

    const dupeWrap = document.createElement('label')
    dupeWrap.className = 'form-checkbox import-dupe-row'
    const skipDupes = document.createElement('input')
    skipDupes.type = 'checkbox'
    skipDupes.checked = true
    const dupeSpan = document.createElement('span')
    dupeSpan.textContent = t.nodes.importSkipDupesLabel
    dupeWrap.append(skipDupes, dupeSpan)

    const errorBox = document.createElement('div')
    errorBox.className = 'import-errors import-errors--scroll'
    errorBox.hidden = true

    modal.body.append(schemesBar, textarea, previewBar, dupeWrap, errorBox)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(null))

    const submitBtn = document.createElement('button')
    submitBtn.type = 'button'
    submitBtn.className = 'btn btn-primary'
    submitBtn.textContent = t.nodes.importSubmit
    submitBtn.disabled = true

    let pendingNodes: ProxyNode[] = []
    let pendingErrors: string[] = []
    let pendingSkippedDupes = 0

    const analyze = () => {
      const raw = textarea.value.trim()
      if (!raw) {
        pendingNodes = []
        pendingErrors = []
        pendingSkippedDupes = 0
        previewBar.hidden = true
        errorBox.hidden = true
        submitBtn.disabled = true
        submitBtn.textContent = t.nodes.importSubmit
        return
      }

      const { nodes, errors } = importNodesFromText(raw)
      const seenKeys = new Set(existingKeys)
      const uniqueNodes: ProxyNode[] = []
      let dupeCount = 0

      for (const node of nodes) {
        const key = getNodeDuplicateKey(node)
        if (seenKeys.has(key)) {
          dupeCount += 1
          if (!skipDupes.checked) uniqueNodes.push(node)
        } else {
          seenKeys.add(key)
          uniqueNodes.push(node)
        }
      }

      pendingNodes = skipDupes.checked ? uniqueNodes : nodes
      pendingErrors = errors
      pendingSkippedDupes = skipDupes.checked ? dupeCount : 0

      const protoCounts = new Map<string, number>()
      for (const n of pendingNodes) {
        protoCounts.set(n.type.toUpperCase(), (protoCounts.get(n.type.toUpperCase()) ?? 0) + 1)
      }
      const protoSummary = Array.from(protoCounts.entries())
        .map(([proto, count]) => `${proto} ×${count}`)
        .join(' · ')

      previewBar.hidden = false
      previewBar.textContent = `${t.nodes.importPreviewSummary({
        valid: nodes.length,
        dupes: dupeCount,
        errors: errors.length,
      })}${protoSummary ? `（${protoSummary}）` : ''}`
      previewBar.classList.toggle('has-warning', errors.length > 0 || dupeCount > 0)

      if (errors.length > 0) {
        errorBox.hidden = false
        errorBox.textContent = `${t.nodes.importPreviewErrors}\n${errors.slice(0, 12).join('\n')}${
          errors.length > 12 ? `\n... 其余 ${errors.length - 12} 行` : ''
        }`
      } else {
        errorBox.hidden = true
      }

      submitBtn.disabled = pendingNodes.length === 0
      submitBtn.textContent =
        pendingNodes.length > 0
          ? t.nodes.importSubmitCount({ count: pendingNodes.length })
          : t.nodes.importSubmit
    }

    textarea.addEventListener('input', analyze)
    skipDupes.addEventListener('change', analyze)

    submitBtn.addEventListener('click', () => {
      analyze()
      if (pendingNodes.length === 0) {
        errorBox.hidden = false
        errorBox.textContent =
          pendingErrors.length > 0 ? pendingErrors.join('\n') : t.nodes.importEmpty
        return
      }
      const skipped = pendingErrors.length + pendingSkippedDupes
      if (skipped > 0) {
        showToast(t.nodes.importPartial({ added: pendingNodes.length, skipped }), 'info')
      }
      finish(pendingNodes)
    })

    modal.footer.append(cancelBtn, submitBtn)
    textarea.focus()
  })
