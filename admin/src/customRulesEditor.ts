import {
  IP_RULE_TYPES,
  SINGBOX_ONLY_RULE_TYPES,
  VALID_RULE_ACTIONS,
  VALID_RULE_SCOPES,
  VALID_RULE_TYPES,
  cleanCustomRuleValue,
  generateId,
  validateCustomRuleValue,
} from '@shared/schema'
import type { CustomRule, CustomRuleType, RuleAction, RuleScope } from '@shared/types'
import { t } from './i18n'
import { iconArrowDown, iconArrowUp, iconTrash } from './icons'
import { createModal } from './modal'
import { showToast } from './toast'

const SCOPE_LABELS: Record<RuleScope, string> = {
  all: t.rules.scopeShortAll,
  clash: t.rules.scopeShortClash,
  singbox: t.rules.scopeShortSingbox,
}

export interface CustomRulesFilterState {
  scope: 'all-items' | RuleScope
  action: 'all' | RuleAction
  query: string
}

export const parseBulkRules = (text: string): CustomRule[] => {
  const result: CustomRule[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim().replace(/^-\s*/, '')
    if (!line || line.startsWith('#')) continue

    let scope: RuleScope = 'all'
    const tagMatch = /\s+#(clash|singbox|all)\s*$/i.exec(line)
    if (tagMatch) {
      scope = tagMatch[1].toLowerCase() as RuleScope
      line = line.slice(0, tagMatch.index).trim()
    }

    const parts = line.split(',').map((part) => part.trim())
    if (parts.length < 3) continue
    const typeUpper = parts[0].toUpperCase()
    if (!(VALID_RULE_TYPES as readonly string[]).includes(typeUpper)) continue
    const type = typeUpper as CustomRuleType
    const value = cleanCustomRuleValue(type, parts[1])
    const actionUpper = parts[2].toUpperCase()
    const action: RuleAction = (VALID_RULE_ACTIONS as readonly string[]).includes(actionUpper)
      ? (actionUpper as RuleAction)
      : 'PROXY'
    if (!value) continue

    if (SINGBOX_ONLY_RULE_TYPES.includes(type) && scope === 'all') {
      scope = 'singbox'
    }

    const rule: CustomRule = { id: generateId(), enabled: true, scope, type, value, action }
    if (
      IP_RULE_TYPES.includes(type) &&
      parts.slice(3).some((p) => p.toLowerCase() === 'no-resolve')
    ) {
      rule.noResolve = true
    }
    result.push(rule)
  }
  return result
}

export const showBulkRuleModal = (): Promise<CustomRule[] | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (rules: CustomRule[] | null) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(rules)
    }

    const modal = createModal({ title: t.rules.bulkImportTitle, onClose: () => finish(null) })

    const textarea = document.createElement('textarea')
    textarea.className = 'modal-textarea import-textarea'
    textarea.rows = 8
    textarea.placeholder = `${t.rules.bulkImportPlaceholder}\nPROTOCOL,quic,REJECT #singbox`
    modal.body.append(textarea)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(null))

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.rules.bulkImportSubmit
    okBtn.addEventListener('click', () => finish(parseBulkRules(textarea.value)))

    modal.footer.append(cancelBtn, okBtn)
    textarea.focus()
  })

export interface CustomRulesEditor {
  render: () => void
  addRule: () => void
  addPresetRule: (rule: Omit<CustomRule, 'id' | 'enabled'>) => void
  dedupe: () => void
  setScopeFilter: (scope: 'all-items' | RuleScope) => void
  setActionFilter: (action: 'all' | RuleAction) => void
  setSearchQuery: (query: string) => void
  resetFilters: () => void
}

export interface CustomRulesEditorCallbacks {
  onStatsChange?: () => void
  onFiltersChange?: (state: CustomRulesFilterState) => void
}

export const createCustomRulesEditor = (
  listEl: HTMLElement,
  getRules: () => CustomRule[],
  setRules: (rules: CustomRule[]) => void,
  onDirty: () => void,
  callbacks: CustomRulesEditorCallbacks = {},
): CustomRulesEditor => {
  let activeScopeFilter: 'all-items' | RuleScope = 'all-items'
  let activeActionFilter: 'all' | RuleAction = 'all'
  let searchQuery = ''
  let focusRuleId: string | null = null

  const notifyFilters = () => {
    callbacks.onFiltersChange?.({
      scope: activeScopeFilter,
      action: activeActionFilter,
      query: searchQuery,
    })
  }

  const matchesFilters = (rule: CustomRule, normalizedQuery: string): boolean => {
    if (activeScopeFilter !== 'all-items' && (rule.scope ?? 'all') !== activeScopeFilter) {
      return false
    }
    if (activeActionFilter !== 'all' && rule.action !== activeActionFilter) {
      return false
    }
    if (normalizedQuery) {
      const hay = `${rule.type} ${rule.value} ${rule.action} ${rule.comment ?? ''}`.toLowerCase()
      if (!hay.includes(normalizedQuery)) return false
    }
    return true
  }

  const render = () => {
    const allRules = getRules()
    const normalizedQuery = searchQuery.trim().toLowerCase()
    const isFiltered =
      activeScopeFilter !== 'all-items' ||
      activeActionFilter !== 'all' ||
      normalizedQuery.length > 0

    listEl.innerHTML = ''
    callbacks.onStatsChange?.()

    if (allRules.length === 0) {
      listEl.innerHTML = `<div class="rules-empty">${t.rules.customEmptyHint}</div>`
      focusRuleId = null
      return
    }

    const indexed = allRules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => matchesFilters(rule, normalizedQuery))

    if (indexed.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'rules-empty rules-empty--filter'

      const msg = document.createElement('span')
      msg.textContent = t.rules.customFilterEmpty

      const clearBtn = document.createElement('button')
      clearBtn.type = 'button'
      clearBtn.className = 'btn btn-secondary btn-sm'
      clearBtn.textContent = t.rules.clearFilters
      clearBtn.addEventListener('click', () => {
        activeScopeFilter = 'all-items'
        activeActionFilter = 'all'
        searchQuery = ''
        notifyFilters()
        render()
      })

      empty.append(msg, clearBtn)
      listEl.append(empty)
      focusRuleId = null
      return
    }

    if (isFiltered) {
      const notice = document.createElement('div')
      notice.className = 'rules-filter-notice'
      notice.textContent = t.rules.reorderDisabledHint
      listEl.append(notice)
    }

    const header = document.createElement('div')
    header.className = 'custom-rules-header'
    for (const label of [
      t.rules.colEnabled,
      t.rules.colScope,
      t.rules.colType,
      t.rules.colValue,
      t.rules.colAction,
      t.rules.colOpt,
      t.rules.colComment,
      t.rules.colOps,
    ]) {
      const cell = document.createElement('span')
      cell.textContent = label
      header.append(cell)
    }
    listEl.append(header)

    const total = allRules.length
    let inputToFocus: HTMLInputElement | null = null

    for (const { rule, index } of indexed) {
      if (!rule.scope) rule.scope = 'all'
      const row = document.createElement('div')
      row.className = `custom-rule-row${rule.enabled ? '' : ' is-disabled'}`

      const enabledLabel = document.createElement('label')
      enabledLabel.className = 'switch-control switch-control--sm'
      enabledLabel.title = t.rules.colEnabled
      const enabledInput = document.createElement('input')
      enabledInput.type = 'checkbox'
      enabledInput.checked = rule.enabled
      const enabledTrack = document.createElement('span')
      enabledTrack.className = 'switch-track'
      const enabledThumb = document.createElement('span')
      enabledThumb.className = 'switch-thumb'
      enabledTrack.append(enabledThumb)
      enabledLabel.append(enabledInput, enabledTrack)
      enabledInput.addEventListener('change', () => {
        rule.enabled = enabledInput.checked
        row.classList.toggle('is-disabled', !rule.enabled)
        onDirty()
        callbacks.onStatsChange?.()
      })

      const scopeSelect = document.createElement('select')
      scopeSelect.className = `rule-scope-select scope-${rule.scope}`
      for (const sc of VALID_RULE_SCOPES) scopeSelect.append(new Option(SCOPE_LABELS[sc], sc))
      scopeSelect.value = rule.scope

      const typeSelect = document.createElement('select')
      typeSelect.className = 'rule-type-select'
      for (const rt of VALID_RULE_TYPES) typeSelect.append(new Option(rt, rt))
      typeSelect.value = rule.type

      const valueInput = document.createElement('input')
      valueInput.type = 'text'
      valueInput.className = 'rule-value-input'
      valueInput.value = rule.value
      valueInput.placeholder = t.rules.ruleValuePlaceholder

      if (focusRuleId && rule.id === focusRuleId) {
        inputToFocus = valueInput
      }

      const errSpan = document.createElement('div')
      errSpan.className = 'rule-err-msg'
      errSpan.hidden = true

      const refreshValidation = () => {
        const val = valueInput.value.trim()
        if (!val) {
          valueInput.classList.remove('is-invalid')
          errSpan.hidden = true
          errSpan.textContent = ''
          return
        }
        const err = validateCustomRuleValue(rule.type, val)
        valueInput.classList.toggle('is-invalid', err !== null)
        errSpan.hidden = err === null
        errSpan.textContent = err ?? ''
      }
      refreshValidation()

      const actionSelect = document.createElement('select')
      actionSelect.className = `rule-action-select action-${rule.action}`
      for (const ra of VALID_RULE_ACTIONS) actionSelect.append(new Option(ra, ra))
      actionSelect.value = rule.action

      const noResolveWrap = document.createElement('label')
      const supportsInit = IP_RULE_TYPES.includes(rule.type)
      noResolveWrap.className = `rule-nr-pill${rule.noResolve ? ' is-checked' : ''}${
        supportsInit ? '' : ' is-disabled'
      }`
      const noResolveInput = document.createElement('input')
      noResolveInput.type = 'checkbox'
      noResolveInput.checked = Boolean(rule.noResolve)
      noResolveInput.disabled = !supportsInit
      const nrSpan = document.createElement('span')
      nrSpan.textContent = t.rules.noResolveLabel
      noResolveWrap.append(noResolveInput, nrSpan)

      const commentInput = document.createElement('input')
      commentInput.type = 'text'
      commentInput.className = 'rule-comment-input'
      commentInput.value = rule.comment ?? ''
      commentInput.placeholder = t.rules.ruleCommentPlaceholder

      const controls = document.createElement('div')
      controls.className = 'rule-row-actions'

      const makeBtn = (icon: string, label: string, onClick: () => void, disabled = false) => {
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

      const canReorder = !isFiltered
      controls.append(
        makeBtn(
          iconArrowUp,
          t.rules.moveUp,
          () => {
            const list = getRules()
            if (index <= 0) return
            ;[list[index - 1], list[index]] = [list[index], list[index - 1]]
            onDirty()
            render()
          },
          !canReorder || index === 0,
        ),
        makeBtn(
          iconArrowDown,
          t.rules.moveDown,
          () => {
            const list = getRules()
            if (index >= list.length - 1) return
            ;[list[index], list[index + 1]] = [list[index + 1], list[index]]
            onDirty()
            render()
          },
          !canReorder || index === total - 1,
        ),
        makeBtn(iconTrash, t.rules.deleteRule, () => {
          getRules().splice(index, 1)
          onDirty()
          render()
        }),
      )

      scopeSelect.addEventListener('change', () => {
        rule.scope = scopeSelect.value as RuleScope
        scopeSelect.className = `rule-scope-select scope-${rule.scope}`
        onDirty()
        callbacks.onStatsChange?.()
      })
      typeSelect.addEventListener('change', () => {
        rule.type = typeSelect.value as CustomRuleType
        if (SINGBOX_ONLY_RULE_TYPES.includes(rule.type) && rule.scope !== 'singbox') {
          rule.scope = 'singbox'
          scopeSelect.value = 'singbox'
          scopeSelect.className = 'rule-scope-select scope-singbox'
        }
        const supportsNoResolve = IP_RULE_TYPES.includes(rule.type)
        noResolveInput.disabled = !supportsNoResolve
        noResolveWrap.classList.toggle('is-disabled', !supportsNoResolve)
        if (!supportsNoResolve) {
          noResolveInput.checked = false
          noResolveWrap.classList.remove('is-checked')
          delete rule.noResolve
        }
        if (valueInput.value.trim()) {
          const cleaned = cleanCustomRuleValue(rule.type, valueInput.value)
          valueInput.value = cleaned
          rule.value = cleaned
        }
        refreshValidation()
        onDirty()
        callbacks.onStatsChange?.()
      })
      valueInput.addEventListener('input', () => {
        rule.value = valueInput.value
        refreshValidation()
        onDirty()
      })
      valueInput.addEventListener('blur', () => {
        const cleaned = cleanCustomRuleValue(rule.type, valueInput.value)
        if (cleaned !== valueInput.value) {
          valueInput.value = cleaned
          rule.value = cleaned
          onDirty()
        }
        refreshValidation()
      })
      actionSelect.addEventListener('change', () => {
        rule.action = actionSelect.value as RuleAction
        actionSelect.className = `rule-action-select action-${rule.action}`
        onDirty()
        callbacks.onStatsChange?.()
      })
      noResolveInput.addEventListener('change', () => {
        if (noResolveInput.checked) rule.noResolve = true
        else delete rule.noResolve
        noResolveWrap.classList.toggle('is-checked', noResolveInput.checked)
        onDirty()
      })
      commentInput.addEventListener('input', () => {
        const val = commentInput.value.trim()
        if (val) rule.comment = val
        else delete rule.comment
        onDirty()
      })

      row.append(
        enabledLabel,
        scopeSelect,
        typeSelect,
        valueInput,
        actionSelect,
        noResolveWrap,
        commentInput,
        controls,
        errSpan,
      )
      listEl.append(row)
    }

    if (inputToFocus) {
      inputToFocus.focus()
      inputToFocus.select()
    }
    focusRuleId = null
  }

  return {
    render,
    setScopeFilter(scope) {
      activeScopeFilter = scope
      render()
    },
    setActionFilter(action) {
      activeActionFilter = action
      render()
    },
    setSearchQuery(query) {
      searchQuery = query
      render()
    },
    resetFilters() {
      activeScopeFilter = 'all-items'
      activeActionFilter = 'all'
      searchQuery = ''
      notifyFilters()
      render()
    },
    addRule() {
      const defaultScope: RuleScope = activeScopeFilter === 'all-items' ? 'all' : activeScopeFilter
      const id = generateId()
      getRules().push({
        id,
        enabled: true,
        scope: defaultScope,
        type: 'DOMAIN-SUFFIX',
        value: '',
        action: activeActionFilter === 'all' ? 'DIRECT' : activeActionFilter,
      })
      let filterChanged = false
      if (searchQuery.trim()) {
        searchQuery = ''
        filterChanged = true
      }
      if (filterChanged) notifyFilters()
      focusRuleId = id
      onDirty()
      render()
    },
    addPresetRule(template) {
      const id = generateId()
      const rule: CustomRule = {
        ...template,
        id,
        enabled: true,
        scope: template.scope ?? 'all',
      }
      getRules().push(rule)
      let filterChanged = false
      if (activeScopeFilter !== 'all-items' && activeScopeFilter !== rule.scope) {
        activeScopeFilter = 'all-items'
        filterChanged = true
      }
      if (activeActionFilter !== 'all' && activeActionFilter !== rule.action) {
        activeActionFilter = 'all'
        filterChanged = true
      }
      if (searchQuery.trim()) {
        searchQuery = ''
        filterChanged = true
      }
      if (filterChanged) notifyFilters()
      focusRuleId = id
      onDirty()
      render()
    },
    dedupe() {
      const seen = new Set<string>()
      const before = getRules().length
      const next = getRules().filter((rule) => {
        const cleaned = cleanCustomRuleValue(rule.type, rule.value)
        if (!cleaned) return true
        rule.value = cleaned
        const key = `${rule.scope ?? 'all'}|${rule.type}|${cleaned.toLowerCase()}|${rule.action}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      setRules(next)
      const removed = before - next.length
      if (removed > 0) {
        onDirty()
        render()
        showToast(t.rules.dedupeDone({ count: removed }), 'success')
      } else {
        showToast(t.rules.dedupeNone, 'info')
      }
    },
  }
}
