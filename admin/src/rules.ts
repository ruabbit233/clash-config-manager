import {
  DEFAULT_RULESET_MIRROR,
  DEFAULT_SINGBOX_MIRROR,
  IP_RULE_TYPES,
  RULESET_MIRROR_PRESETS,
  SINGBOX_MIRROR_PRESETS,
  SINGBOX_ONLY_RULE_TYPES,
  VALID_RULE_ACTIONS,
  VALID_RULE_SCOPES,
  VALID_RULE_TYPES,
  cleanCustomRuleValue,
  generateId,
  validateCustomRuleValue,
} from '@shared/schema'
import type {
  CustomRule,
  CustomRuleType,
  RuleAction,
  RuleScope,
  RuleSetMode,
  SingboxDnsStrategy,
  SingboxRuleSetMode,
  SubscriptionConfig,
} from '@shared/types'
import { ApiClient } from './api'
import { getElementById } from './dom'
import { t } from './i18n'
import {
  iconArrowDown,
  iconArrowUp,
  iconEye,
  iconPlus,
  iconRefresh,
  iconSave,
  iconTrash,
  iconUpload,
  iconX,
} from './icons'
import { showConfirm, showPrompt } from './modal'
import { showPreviewModal } from './nodes'
import type { Page } from './page'
import { showToast } from './toast'

const CUSTOM_MIRROR_VALUE = '__custom__'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const linesToArray = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

const SCOPE_LABELS: Record<RuleScope, string> = {
  all: t.rules.scopeShortAll,
  clash: t.rules.scopeShortClash,
  singbox: t.rules.scopeShortSingbox,
}

const parseBulkRules = (text: string): CustomRule[] => {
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

    const rule: CustomRule = {
      id: generateId(),
      enabled: true,
      scope,
      type,
      value,
      action,
    }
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

const showBulkRuleModal = (): Promise<CustomRule[] | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (rules: CustomRule[] | null) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKey)
      overlay.remove()
      resolve(rules)
    }

    const overlay = document.createElement('div')
    overlay.className = 'modal-overlay'
    const card = document.createElement('div')
    card.className = 'modal-card'
    card.innerHTML = `
      <div class="modal-header">
        <span class="modal-title">${t.rules.bulkImportTitle}</span>
        <button type="button" class="modal-close btn-icon" aria-label="${t.modal.close}">${iconX}</button>
      </div>
      <div class="modal-body"></div>
      <div class="modal-footer"></div>
    `
    const body = card.querySelector<HTMLDivElement>('.modal-body')!
    const footer = card.querySelector<HTMLDivElement>('.modal-footer')!

    const textarea = document.createElement('textarea')
    textarea.className = 'modal-textarea import-textarea'
    textarea.rows = 8
    textarea.placeholder = `${t.rules.bulkImportPlaceholder}\nPROTOCOL,quic,REJECT #singbox`
    body.append(textarea)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.rules.bulkImportSubmit

    footer.append(cancelBtn, okBtn)
    overlay.append(card)
    document.body.append(overlay)

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(null)
    }
    document.addEventListener('keydown', onKey)
    card
      .querySelector<HTMLButtonElement>('.modal-close')!
      .addEventListener('click', () => finish(null))
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish(null)
    })
    cancelBtn.addEventListener('click', () => finish(null))
    okBtn.addEventListener('click', () => finish(parseBulkRules(textarea.value)))
    textarea.focus()
  })

export function createRulesPage(): Page {
  let dirty = false
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  return {
    mount(container: HTMLElement, api: ApiClient): void {
      dirty = false
      let currentConfig: SubscriptionConfig | null = null
      let activeScopeFilter: 'all-items' | RuleScope = 'all-items'

      container.innerHTML = `
        <div class="rules-page">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <button id="rules-preview" class="btn btn-secondary">${iconEye} ${t.rules.previewBtn}</button>
              <button id="rules-preview-sb" class="btn btn-secondary">${iconEye} ${t.rules.previewSingboxBtn}</button>
            </div>
            <div class="page-toolbar-group">
              <span id="rules-dirty-badge" class="dirty-badge" hidden>${t.rules.unsavedHint}</span>
              <button id="rules-reset" class="btn btn-secondary">${iconRefresh} ${t.rules.reset}</button>
              <button id="rules-save" class="btn btn-primary">${iconSave} ${t.rules.save}</button>
            </div>
          </div>

          <section class="rules-card card">
            <h3 class="rules-section-title">${t.rules.basicTitle}</h3>
            <div class="rules-grid">
              <label class="form-field">
                <span class="form-label">${t.rules.mixedPortLabel}</span>
                <input id="basic-port" type="number" min="1" max="65535" />
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.modeLabel}</span>
                <select id="basic-mode">
                  <option value="rule">rule</option>
                  <option value="global">global</option>
                  <option value="direct">direct</option>
                </select>
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.proxyGroupNameLabel}</span>
                <input id="basic-group" type="text" placeholder="PROXY" />
              </label>
            </div>
            <div class="rules-check-row">
              <label class="form-checkbox"><input id="basic-allow-lan" type="checkbox" /><span>${t.rules.allowLanLabel}</span></label>
              <label class="form-checkbox"><input id="basic-auto-select" type="checkbox" /><span>${t.rules.enableAutoSelectLabel}</span></label>
              <label class="form-checkbox"><input id="basic-fallback" type="checkbox" /><span>${t.rules.enableFallbackLabel}</span></label>
            </div>
          </section>

          <section class="rules-card card">
            <h3 class="rules-section-title">${t.rules.presetsTitle}</h3>
            <div class="rules-presets-grid">
              <label class="form-checkbox"><input id="preset-private" type="checkbox" /><span>${t.rules.presetPrivate}</span></label>
              <label class="form-checkbox"><input id="preset-ai" type="checkbox" /><span>${t.rules.presetAi}</span></label>
              <label class="form-checkbox"><input id="preset-reject-ads" type="checkbox" /><span>${t.rules.presetRejectAds}</span></label>
              <label class="form-checkbox"><input id="preset-apple" type="checkbox" /><span>${t.rules.presetApple}</span></label>
              <label class="form-checkbox"><input id="preset-cn-direct" type="checkbox" /><span>${t.rules.presetCnDirect}</span></label>
              <label class="form-checkbox"><input id="preset-proxy-domains" type="checkbox" /><span>${t.rules.presetProxyDomains}</span></label>
              <label class="form-checkbox"><input id="preset-telegram" type="checkbox" /><span>${t.rules.presetTelegram}</span></label>
              <label class="form-checkbox"><input id="preset-cn-ip" type="checkbox" /><span>${t.rules.presetCnIp}</span></label>
            </div>
          </section>

          <section class="rules-card card">
            <div class="rules-card-head">
              <h3 class="rules-section-title">${t.rules.customTitle}</h3>
              <div class="page-toolbar-group">
                <button id="rules-dedupe-btn" type="button" class="btn btn-ghost btn-sm">${t.rules.dedupeBtn}</button>
                <button id="rules-bulk-btn" class="btn btn-secondary btn-sm">${iconUpload} ${t.rules.bulkImportBtn}</button>
                <button id="rules-add-btn" class="btn btn-secondary btn-sm">${iconPlus} ${t.rules.addRuleBtn}</button>
              </div>
            </div>
            <div class="scope-filter-tabs" id="scope-filter-tabs">
              <button type="button" class="btn btn-secondary btn-sm is-active" data-scope="all-items">${t.rules.scopeFilterAll}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-scope="all">${t.rules.scopeAll}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-scope="clash">${t.rules.scopeClash}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-scope="singbox">${t.rules.scopeSingbox}</button>
            </div>
            <div id="custom-rules-list" class="custom-rules-list"></div>
          </section>

          <section class="rules-card card rules-card--clash">
            <div class="rules-card-head">
              <h3 class="rules-section-title">${t.rules.clashSectionTitle}</h3>
              <span class="scope-chip scope-clash">Clash / Mihomo</span>
            </div>
            <div class="rules-grid rules-grid--two">
              <label class="form-field">
                <span class="form-label">${t.rules.ruleModeLabel}</span>
                <select id="preset-mode">
                  <option value="remote-yaml">${t.rules.ruleModeRemote}</option>
                  <option value="inline-offline">${t.rules.ruleModeOffline}</option>
                </select>
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.ruleSetMirrorLabel}</span>
                <select id="preset-mirror"></select>
              </label>
            </div>
            <label id="preset-mirror-custom-wrap" class="form-field rules-mode-field" hidden>
              <input id="preset-mirror-custom" type="url" placeholder="${t.rules.ruleSetMirrorCustomPlaceholder}" />
            </label>
            <p class="rules-hint">${t.rules.ruleModeHint}</p>
            <label class="form-checkbox"><input id="preset-applications" type="checkbox" /><span>${t.rules.presetApplications}</span></label>
            <div class="rules-divider"></div>
            <h4 class="rules-subsection-title">${t.rules.dnsTitle}</h4>
            <div class="rules-check-row">
              <label class="form-checkbox"><input id="dns-enable" type="checkbox" /><span>${t.rules.dnsEnableLabel}</span></label>
              <label class="form-checkbox"><input id="dns-ipv6" type="checkbox" /><span>${t.rules.dnsIpv6Label}</span></label>
            </div>
            <div class="rules-grid">
              <label class="form-field">
                <span class="form-label">${t.rules.dnsEnhancedModeLabel}</span>
                <select id="dns-enhanced-mode">
                  <option value="fake-ip">fake-ip</option>
                  <option value="redir-host">redir-host</option>
                </select>
              </label>
            </div>
            <div class="rules-grid rules-grid--two">
              <label class="form-field">
                <span class="form-label">${t.rules.dnsNameserverLabel}</span>
                <textarea id="dns-nameserver" rows="3" class="rules-textarea"></textarea>
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.dnsDefaultNsLabel}</span>
                <textarea id="dns-default-ns" rows="3" class="rules-textarea"></textarea>
              </label>
            </div>
            <label class="form-field">
              <span class="form-label">${t.rules.dnsFakeIpLabel}</span>
              <textarea id="dns-fakeip-extra" rows="3" class="rules-textarea"></textarea>
            </label>
            <p class="rules-hint">${t.rules.dnsFakeIpHint}</p>
            <div class="rules-card-head rules-subhead">
              <span class="form-label">${t.rules.dnsPolicyLabel}</span>
              <button id="dns-policy-add" type="button" class="btn btn-secondary btn-sm">${iconPlus} ${t.rules.dnsPolicyAdd}</button>
            </div>
            <div id="dns-policy-list" class="dns-policy-list"></div>
          </section>

          <section class="rules-card card rules-card--singbox">
            <div class="rules-card-head">
              <h3 class="rules-section-title">${t.rules.singboxSectionTitle}</h3>
              <span class="scope-chip scope-singbox">sing-box 1.13+</span>
            </div>
            <p class="rules-hint">${t.rules.singboxHint}</p>
            <div class="rules-grid rules-grid--two">
              <label class="form-field">
                <span class="form-label">${t.rules.singboxRuleModeLabel}</span>
                <select id="sb-rule-mode">
                  <option value="remote-srs">${t.rules.singboxRuleModeRemote}</option>
                  <option value="inline-offline">${t.rules.singboxRuleModeOffline}</option>
                </select>
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.singboxMirrorLabel}</span>
                <select id="sb-mirror"></select>
              </label>
            </div>
            <label id="sb-mirror-custom-wrap" class="form-field rules-mode-field" hidden>
              <input id="sb-mirror-custom" type="url" placeholder="${t.rules.singboxMirrorCustomPlaceholder}" />
            </label>
            <div class="rules-check-row">
              <label class="form-checkbox"><input id="sb-enable-fakeip" type="checkbox" /><span>${t.rules.singboxEnableFakeIpLabel}</span></label>
              <label class="form-checkbox"><input id="sb-enable-tun" type="checkbox" /><span>${t.rules.singboxEnableTunLabel}</span></label>
              <label class="form-checkbox"><input id="sb-block-quic" type="checkbox" /><span>${t.rules.singboxBlockQuicLabel}</span></label>
            </div>
            <div class="rules-grid rules-grid--two">
              <label class="form-field">
                <span class="form-label">${t.rules.singboxCnDnsLabel}</span>
                <input id="sb-cn-dns" type="text" placeholder="https://dns.alidns.com/dns-query" />
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.singboxRemoteDnsLabel}</span>
                <input id="sb-remote-dns" type="text" placeholder="https://1.1.1.1/dns-query" />
              </label>
            </div>
            <div class="rules-grid rules-grid--two">
              <label class="form-field">
                <span class="form-label">${t.rules.singboxDnsStrategyLabel}</span>
                <select id="sb-dns-strategy">
                  <option value="prefer_ipv4">prefer_ipv4</option>
                  <option value="ipv4_only">ipv4_only</option>
                  <option value="prefer_ipv6">prefer_ipv6</option>
                  <option value="ipv6_only">ipv6_only</option>
                </select>
              </label>
              <label class="form-field">
                <span class="form-label">${t.rules.singboxClashApiPortLabel}</span>
                <input id="sb-clash-api-port" type="number" min="1" max="65535" placeholder="9090" />
              </label>
            </div>
          </section>
        </div>
      `

      const dirtyBadge = getElementById<HTMLSpanElement>('rules-dirty-badge')
      const previewBtn = getElementById<HTMLButtonElement>('rules-preview')
      const previewSbBtn = getElementById<HTMLButtonElement>('rules-preview-sb')
      const resetBtn = getElementById<HTMLButtonElement>('rules-reset')
      const saveBtn = getElementById<HTMLButtonElement>('rules-save')

      const basicPort = getElementById<HTMLInputElement>('basic-port')
      const basicMode = getElementById<HTMLSelectElement>('basic-mode')
      const basicGroup = getElementById<HTMLInputElement>('basic-group')
      const basicAllowLan = getElementById<HTMLInputElement>('basic-allow-lan')
      const basicAutoSelect = getElementById<HTMLInputElement>('basic-auto-select')
      const basicFallback = getElementById<HTMLInputElement>('basic-fallback')

      const presetPrivate = getElementById<HTMLInputElement>('preset-private')
      const presetAi = getElementById<HTMLInputElement>('preset-ai')
      const presetRejectAds = getElementById<HTMLInputElement>('preset-reject-ads')
      const presetApple = getElementById<HTMLInputElement>('preset-apple')
      const presetCnDirect = getElementById<HTMLInputElement>('preset-cn-direct')
      const presetProxyDomains = getElementById<HTMLInputElement>('preset-proxy-domains')
      const presetTelegram = getElementById<HTMLInputElement>('preset-telegram')
      const presetCnIp = getElementById<HTMLInputElement>('preset-cn-ip')

      const presetMode = getElementById<HTMLSelectElement>('preset-mode')
      const presetMirror = getElementById<HTMLSelectElement>('preset-mirror')
      const presetMirrorCustomWrap = getElementById<HTMLLabelElement>('preset-mirror-custom-wrap')
      const presetMirrorCustom = getElementById<HTMLInputElement>('preset-mirror-custom')
      const presetApplications = getElementById<HTMLInputElement>('preset-applications')

      const sbRuleMode = getElementById<HTMLSelectElement>('sb-rule-mode')
      const sbMirror = getElementById<HTMLSelectElement>('sb-mirror')
      const sbMirrorCustomWrap = getElementById<HTMLLabelElement>('sb-mirror-custom-wrap')
      const sbMirrorCustom = getElementById<HTMLInputElement>('sb-mirror-custom')
      const sbEnableFakeIp = getElementById<HTMLInputElement>('sb-enable-fakeip')
      const sbEnableTun = getElementById<HTMLInputElement>('sb-enable-tun')
      const sbBlockQuic = getElementById<HTMLInputElement>('sb-block-quic')
      const sbCnDns = getElementById<HTMLInputElement>('sb-cn-dns')
      const sbRemoteDns = getElementById<HTMLInputElement>('sb-remote-dns')
      const sbDnsStrategy = getElementById<HTMLSelectElement>('sb-dns-strategy')
      const sbClashApiPort = getElementById<HTMLInputElement>('sb-clash-api-port')

      const scopeFilterTabs = getElementById<HTMLDivElement>('scope-filter-tabs')
      const dedupeRuleBtn = getElementById<HTMLButtonElement>('rules-dedupe-btn')
      const addRuleBtn = getElementById<HTMLButtonElement>('rules-add-btn')
      const bulkRuleBtn = getElementById<HTMLButtonElement>('rules-bulk-btn')
      const customList = getElementById<HTMLDivElement>('custom-rules-list')

      const dnsEnable = getElementById<HTMLInputElement>('dns-enable')
      const dnsIpv6 = getElementById<HTMLInputElement>('dns-ipv6')
      const dnsEnhancedMode = getElementById<HTMLSelectElement>('dns-enhanced-mode')
      const dnsNameserver = getElementById<HTMLTextAreaElement>('dns-nameserver')
      const dnsDefaultNs = getElementById<HTMLTextAreaElement>('dns-default-ns')
      const dnsFakeIpExtra = getElementById<HTMLTextAreaElement>('dns-fakeip-extra')
      const dnsPolicyAdd = getElementById<HTMLButtonElement>('dns-policy-add')
      const dnsPolicyList = getElementById<HTMLDivElement>('dns-policy-list')

      for (const preset of RULESET_MIRROR_PRESETS) {
        presetMirror.append(new Option(preset.label, preset.value))
      }
      presetMirror.append(new Option(t.rules.ruleSetMirrorCustomOption, CUSTOM_MIRROR_VALUE))

      for (const preset of SINGBOX_MIRROR_PRESETS) {
        sbMirror.append(new Option(preset.label, preset.value))
      }
      sbMirror.append(new Option(t.rules.ruleSetMirrorCustomOption, CUSTOM_MIRROR_VALUE))

      const setDirty = (value: boolean) => {
        dirty = value
        dirtyBadge.hidden = !value
      }

      const syncDisabledStates = () => {
        const clashOffline = presetMode.value === 'inline-offline'
        presetApplications.disabled = clashOffline
        presetMirror.disabled = clashOffline
        presetMirrorCustom.disabled = clashOffline
        presetMirrorCustomWrap.hidden = clashOffline || presetMirror.value !== CUSTOM_MIRROR_VALUE

        const sbOffline = sbRuleMode.value === 'inline-offline'
        sbMirror.disabled = sbOffline
        sbMirrorCustom.disabled = sbOffline
        sbMirrorCustomWrap.hidden = sbOffline || sbMirror.value !== CUSTOM_MIRROR_VALUE

        const bothOffline = clashOffline && sbOffline
        presetRejectAds.disabled = bothOffline
        presetApple.disabled = bothOffline
        presetProxyDomains.disabled = bothOffline
        presetTelegram.disabled = bothOffline
      }

      const renderCustomRules = () => {
        if (!currentConfig) return
        customList.innerHTML = ''
        const indexed = currentConfig.customRules
          .map((rule, index) => ({ rule, index }))
          .filter(({ rule }) =>
            activeScopeFilter === 'all-items' ? true : (rule.scope ?? 'all') === activeScopeFilter,
          )

        if (currentConfig.customRules.length === 0 || indexed.length === 0) {
          customList.innerHTML = `<div class="rules-empty">${t.rules.customEmpty}</div>`
          return
        }

        const rulesCount = currentConfig.customRules.length
        for (const { rule, index } of indexed) {
          if (!rule.scope) rule.scope = 'all'
          const row = document.createElement('div')
          row.className = `custom-rule-row${rule.enabled ? '' : ' is-disabled'}`

          const enabledInput = document.createElement('input')
          enabledInput.type = 'checkbox'
          enabledInput.className = 'rule-check'
          enabledInput.checked = rule.enabled
          enabledInput.addEventListener('change', () => {
            rule.enabled = enabledInput.checked
            row.classList.toggle('is-disabled', !rule.enabled)
            setDirty(true)
          })

          const scopeSelect = document.createElement('select')
          scopeSelect.className = `rule-scope-select scope-${rule.scope}`
          for (const sc of VALID_RULE_SCOPES) {
            scopeSelect.append(new Option(SCOPE_LABELS[sc], sc))
          }
          scopeSelect.value = rule.scope

          const typeSelect = document.createElement('select')
          for (const rt of VALID_RULE_TYPES) {
            typeSelect.append(new Option(rt, rt))
          }
          typeSelect.value = rule.type

          const valueInput = document.createElement('input')
          valueInput.type = 'text'
          valueInput.value = rule.value
          valueInput.placeholder = t.rules.ruleValuePlaceholder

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
          for (const ra of VALID_RULE_ACTIONS) {
            actionSelect.append(new Option(ra, ra))
          }
          actionSelect.value = rule.action

          const noResolveWrap = document.createElement('label')
          noResolveWrap.className = 'form-checkbox rule-no-resolve'
          const noResolveInput = document.createElement('input')
          noResolveInput.type = 'checkbox'
          noResolveInput.checked = Boolean(rule.noResolve)
          noResolveInput.disabled = !IP_RULE_TYPES.includes(rule.type)
          const nrSpan = document.createElement('span')
          nrSpan.textContent = t.rules.noResolveLabel
          noResolveWrap.append(noResolveInput, nrSpan)

          const commentInput = document.createElement('input')
          commentInput.type = 'text'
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

          const canReorder = activeScopeFilter === 'all-items'
          controls.append(
            makeBtn(
              iconArrowUp,
              t.rules.moveUp,
              () => {
                if (!currentConfig || index <= 0) return
                const list = currentConfig.customRules
                ;[list[index - 1], list[index]] = [list[index], list[index - 1]]
                setDirty(true)
                renderCustomRules()
              },
              !canReorder || index === 0,
            ),
            makeBtn(
              iconArrowDown,
              t.rules.moveDown,
              () => {
                if (!currentConfig || index >= currentConfig.customRules.length - 1) return
                const list = currentConfig.customRules
                ;[list[index], list[index + 1]] = [list[index + 1], list[index]]
                setDirty(true)
                renderCustomRules()
              },
              !canReorder || index === rulesCount - 1,
            ),
            makeBtn(iconTrash, t.rules.deleteRule, () => {
              if (!currentConfig) return
              currentConfig.customRules.splice(index, 1)
              setDirty(true)
              renderCustomRules()
            }),
          )

          scopeSelect.addEventListener('change', () => {
            rule.scope = scopeSelect.value as RuleScope
            scopeSelect.className = `rule-scope-select scope-${rule.scope}`
            setDirty(true)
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
            if (!supportsNoResolve) {
              noResolveInput.checked = false
              delete rule.noResolve
            }
            if (valueInput.value.trim()) {
              const cleaned = cleanCustomRuleValue(rule.type, valueInput.value)
              valueInput.value = cleaned
              rule.value = cleaned
            }
            refreshValidation()
            setDirty(true)
          })
          valueInput.addEventListener('input', () => {
            rule.value = valueInput.value
            refreshValidation()
            setDirty(true)
          })
          valueInput.addEventListener('blur', () => {
            const cleaned = cleanCustomRuleValue(rule.type, valueInput.value)
            if (cleaned !== valueInput.value) {
              valueInput.value = cleaned
              rule.value = cleaned
              setDirty(true)
            }
            refreshValidation()
          })
          actionSelect.addEventListener('change', () => {
            rule.action = actionSelect.value as RuleAction
            setDirty(true)
          })
          noResolveInput.addEventListener('change', () => {
            if (noResolveInput.checked) rule.noResolve = true
            else delete rule.noResolve
            setDirty(true)
          })
          commentInput.addEventListener('input', () => {
            const val = commentInput.value.trim()
            if (val) rule.comment = val
            else delete rule.comment
            setDirty(true)
          })

          row.append(
            enabledInput,
            scopeSelect,
            typeSelect,
            valueInput,
            actionSelect,
            noResolveWrap,
            commentInput,
            controls,
            errSpan,
          )
          customList.append(row)
        }
      }

      const renderDnsPolicies = () => {
        if (!currentConfig) return
        dnsPolicyList.innerHTML = ''
        currentConfig.dns.nameserverPolicy.forEach((entry, index) => {
          const row = document.createElement('div')
          row.className = 'dns-policy-row'

          const domainInput = document.createElement('input')
          domainInput.type = 'text'
          domainInput.value = entry.domain
          domainInput.placeholder = t.rules.dnsPolicyDomainPlaceholder

          const serverInput = document.createElement('input')
          serverInput.type = 'text'
          serverInput.value = entry.server
          serverInput.placeholder = t.rules.dnsPolicyServerPlaceholder

          const delBtn = document.createElement('button')
          delBtn.type = 'button'
          delBtn.className = 'btn-icon node-action-btn'
          delBtn.title = t.rules.dnsPolicyDelete
          delBtn.innerHTML = iconTrash

          domainInput.addEventListener('input', () => {
            entry.domain = domainInput.value
            setDirty(true)
          })
          serverInput.addEventListener('input', () => {
            entry.server = serverInput.value
            setDirty(true)
          })
          delBtn.addEventListener('click', () => {
            if (!currentConfig) return
            currentConfig.dns.nameserverPolicy.splice(index, 1)
            setDirty(true)
            renderDnsPolicies()
          })

          row.append(domainInput, serverInput, delBtn)
          dnsPolicyList.append(row)
        })
      }

      const populateForm = () => {
        if (!currentConfig) return
        basicPort.value = String(currentConfig.settings.mixedPort)
        basicMode.value = currentConfig.settings.mode
        basicGroup.value = currentConfig.settings.proxyGroupName
        basicAllowLan.checked = currentConfig.settings.allowLan
        basicAutoSelect.checked = currentConfig.settings.enableAutoSelect
        basicFallback.checked = currentConfig.settings.enableFallback

        presetPrivate.checked = currentConfig.rulePresets.privateDirect
        presetAi.checked = currentConfig.rulePresets.aiProxy
        presetRejectAds.checked = currentConfig.rulePresets.rejectAds
        presetApplications.checked = currentConfig.rulePresets.applicationsDirect
        presetApple.checked = currentConfig.rulePresets.appleDirect
        presetCnDirect.checked = currentConfig.rulePresets.cnDirect
        presetProxyDomains.checked = currentConfig.rulePresets.proxyDomains
        presetTelegram.checked = currentConfig.rulePresets.telegramProxy
        presetCnIp.checked = currentConfig.rulePresets.cnIpDirect

        presetMode.value = currentConfig.rulePresets.mode
        const currentMirror = (
          currentConfig.rulePresets.ruleSetMirror || DEFAULT_RULESET_MIRROR
        ).replace(/\/+$/, '')
        if (RULESET_MIRROR_PRESETS.some((item) => item.value === currentMirror)) {
          presetMirror.value = currentMirror
          presetMirrorCustom.value = ''
        } else {
          presetMirror.value = CUSTOM_MIRROR_VALUE
          presetMirrorCustom.value = currentMirror
        }

        sbRuleMode.value = currentConfig.singbox.ruleSetMode
        const currentSbMirror = (
          currentConfig.singbox.ruleSetMirror || DEFAULT_SINGBOX_MIRROR
        ).replace(/\/+$/, '')
        if (SINGBOX_MIRROR_PRESETS.some((item) => item.value === currentSbMirror)) {
          sbMirror.value = currentSbMirror
          sbMirrorCustom.value = ''
        } else {
          sbMirror.value = CUSTOM_MIRROR_VALUE
          sbMirrorCustom.value = currentSbMirror
        }
        sbEnableFakeIp.checked = currentConfig.singbox.enableFakeIp
        sbEnableTun.checked = currentConfig.singbox.enableTun
        sbBlockQuic.checked = currentConfig.singbox.blockQuic
        sbCnDns.value = currentConfig.singbox.cnDns
        sbRemoteDns.value = currentConfig.singbox.remoteDns
        sbDnsStrategy.value = currentConfig.singbox.dnsStrategy
        sbClashApiPort.value = currentConfig.singbox.clashApiPort
          ? String(currentConfig.singbox.clashApiPort)
          : ''

        dnsEnable.checked = currentConfig.dns.enable
        dnsIpv6.checked = currentConfig.dns.ipv6
        dnsEnhancedMode.value = currentConfig.dns.enhancedMode
        dnsNameserver.value = currentConfig.dns.nameserver.join('\n')
        dnsDefaultNs.value = currentConfig.dns.defaultNameserver.join('\n')
        dnsFakeIpExtra.value = currentConfig.dns.extraFakeIpFilter.join('\n')

        syncDisabledStates()
        renderCustomRules()
        renderDnsPolicies()
      }

      const collectConfig = (): SubscriptionConfig | null => {
        if (!currentConfig) return null
        const port = Number.parseInt(basicPort.value, 10)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          showToast('mixed-port 必须是 1–65535 的整数', 'error')
          return null
        }

        const mirrorValue =
          presetMirror.value === CUSTOM_MIRROR_VALUE
            ? presetMirrorCustom.value.trim().replace(/\/+$/, '')
            : presetMirror.value
        if (mirrorValue && !/^https?:\/\//i.test(mirrorValue)) {
          showToast(t.rules.ruleSetMirrorInvalid, 'error')
          return null
        }

        const sbMirrorValue =
          sbMirror.value === CUSTOM_MIRROR_VALUE
            ? sbMirrorCustom.value.trim().replace(/\/+$/, '')
            : sbMirror.value
        if (sbMirrorValue && !/^https?:\/\//i.test(sbMirrorValue)) {
          showToast(t.rules.ruleSetMirrorInvalid, 'error')
          return null
        }

        let clashApiPort: number | undefined
        if (sbClashApiPort.value.trim()) {
          const parsedApiPort = Number.parseInt(sbClashApiPort.value.trim(), 10)
          if (!Number.isInteger(parsedApiPort) || parsedApiPort < 1 || parsedApiPort > 65535) {
            showToast('sing-box Clash API 端口必须是 1–65535 的整数', 'error')
            return null
          }
          clashApiPort = parsedApiPort
        }

        const cleanedRules: CustomRule[] = []
        for (const r of currentConfig.customRules) {
          const cleaned = cleanCustomRuleValue(r.type, r.value)
          if (!cleaned) continue
          const err = validateCustomRuleValue(r.type, cleaned)
          if (err) {
            showToast(`规则 "${cleaned}" 无效：${err}`, 'error')
            return null
          }
          cleanedRules.push({ ...r, scope: r.scope ?? 'all', value: cleaned })
        }

        const next: SubscriptionConfig = cloneConfig(currentConfig)
        next.settings = {
          mixedPort: port,
          allowLan: basicAllowLan.checked,
          mode: basicMode.value as SubscriptionConfig['settings']['mode'],
          proxyGroupName: basicGroup.value.trim() || 'PROXY',
          enableAutoSelect: basicAutoSelect.checked,
          enableFallback: basicFallback.checked,
        }
        next.rulePresets = {
          mode: presetMode.value as RuleSetMode,
          privateDirect: presetPrivate.checked,
          applicationsDirect: presetApplications.checked,
          appleDirect: presetApple.checked,
          cnDirect: presetCnDirect.checked,
          proxyDomains: presetProxyDomains.checked,
          telegramProxy: presetTelegram.checked,
          cnIpDirect: presetCnIp.checked,
          aiProxy: presetAi.checked,
          rejectAds: presetRejectAds.checked,
          ruleSetMirror: mirrorValue || DEFAULT_RULESET_MIRROR,
        }
        next.singbox = {
          ruleSetMode: sbRuleMode.value as SingboxRuleSetMode,
          ruleSetMirror: sbMirrorValue || DEFAULT_SINGBOX_MIRROR,
          enableTun: sbEnableTun.checked,
          enableFakeIp: sbEnableFakeIp.checked,
          blockQuic: sbBlockQuic.checked,
          dnsStrategy: sbDnsStrategy.value as SingboxDnsStrategy,
          cnDns: sbCnDns.value.trim() || 'https://dns.alidns.com/dns-query',
          remoteDns: sbRemoteDns.value.trim() || 'https://1.1.1.1/dns-query',
          clashApiPort,
        }
        next.customRules = cleanedRules
        next.dns = {
          enable: dnsEnable.checked,
          ipv6: dnsIpv6.checked,
          enhancedMode: dnsEnhancedMode.value as SubscriptionConfig['dns']['enhancedMode'],
          nameserver: linesToArray(dnsNameserver.value),
          defaultNameserver: linesToArray(dnsDefaultNs.value),
          extraFakeIpFilter: linesToArray(dnsFakeIpExtra.value),
          nameserverPolicy: currentConfig.dns.nameserverPolicy
            .filter((p) => p.domain.trim() && p.server.trim())
            .map((p) => ({ domain: p.domain.trim(), server: p.server.trim() })),
        }
        return next
      }

      const load = async () => {
        try {
          const res = await api.getConfig()
          currentConfig = cloneConfig(res.config)
          populateForm()
          setDirty(false)
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        }
      }

      const save = async () => {
        const payload = collectConfig()
        if (!payload) return
        const defaultMsg = `更新规则设置（${payload.customRules.length} 条自定义规则）`
        const message = await showPrompt(
          t.rules.saveDialogMessageLabel,
          defaultMsg,
          t.rules.saveDialogTitle,
        )
        if (message === null) return

        try {
          saveBtn.disabled = true
          saveBtn.textContent = t.rules.saving
          const res = await api.saveConfig(payload, message.trim() || undefined)
          currentConfig = payload
          populateForm()
          setDirty(false)
          showToast(res.unchanged ? t.rules.unchanged : t.rules.saved, 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          saveBtn.disabled = false
          saveBtn.innerHTML = `${iconSave} ${t.rules.save}`
        }
      }

      const markOnChange = (el: HTMLElement) => {
        el.addEventListener('change', () => setDirty(true))
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          el.addEventListener('input', () => setDirty(true))
        }
      }

      for (const el of [
        basicPort,
        basicMode,
        basicGroup,
        basicAllowLan,
        basicAutoSelect,
        basicFallback,
        presetPrivate,
        presetAi,
        presetRejectAds,
        presetApplications,
        presetApple,
        presetCnDirect,
        presetProxyDomains,
        presetTelegram,
        presetCnIp,
        presetMode,
        presetMirror,
        presetMirrorCustom,
        sbRuleMode,
        sbMirror,
        sbMirrorCustom,
        sbEnableFakeIp,
        sbEnableTun,
        sbBlockQuic,
        sbCnDns,
        sbRemoteDns,
        sbDnsStrategy,
        sbClashApiPort,
        dnsEnable,
        dnsIpv6,
        dnsEnhancedMode,
        dnsNameserver,
        dnsDefaultNs,
        dnsFakeIpExtra,
      ]) {
        markOnChange(el)
      }

      presetMode.addEventListener('change', syncDisabledStates)
      presetMirror.addEventListener('change', syncDisabledStates)
      sbRuleMode.addEventListener('change', syncDisabledStates)
      sbMirror.addEventListener('change', syncDisabledStates)

      scopeFilterTabs.querySelectorAll<HTMLButtonElement>('button[data-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeScopeFilter = btn.dataset.scope as 'all-items' | RuleScope
          scopeFilterTabs
            .querySelectorAll<HTMLButtonElement>('button[data-scope]')
            .forEach((other) => other.classList.toggle('is-active', other === btn))
          renderCustomRules()
        })
      })

      dedupeRuleBtn.addEventListener('click', () => {
        if (!currentConfig) return
        const seen = new Set<string>()
        const before = currentConfig.customRules.length
        currentConfig.customRules = currentConfig.customRules.filter((rule) => {
          const cleaned = cleanCustomRuleValue(rule.type, rule.value)
          if (!cleaned) return true
          rule.value = cleaned
          const key = `${rule.scope ?? 'all'}|${rule.type}|${cleaned.toLowerCase()}|${rule.action}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        const removed = before - currentConfig.customRules.length
        if (removed > 0) {
          setDirty(true)
          renderCustomRules()
          showToast(t.rules.dedupeDone({ count: removed }), 'success')
        } else {
          showToast(t.rules.dedupeNone, 'info')
        }
      })

      addRuleBtn.addEventListener('click', () => {
        if (!currentConfig) return
        const defaultScope: RuleScope =
          activeScopeFilter === 'all-items' ? 'all' : activeScopeFilter
        currentConfig.customRules.push({
          id: generateId(),
          enabled: true,
          scope: defaultScope,
          type: 'DOMAIN-SUFFIX',
          value: '',
          action: 'DIRECT',
        })
        setDirty(true)
        renderCustomRules()
      })

      bulkRuleBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const added = await showBulkRuleModal()
        if (!added || added.length === 0) return
        currentConfig.customRules.push(...added)
        setDirty(true)
        renderCustomRules()
        showToast(t.rules.bulkImportSuccess({ count: added.length }), 'success')
      })

      dnsPolicyAdd.addEventListener('click', () => {
        if (!currentConfig) return
        currentConfig.dns.nameserverPolicy.push({ domain: '', server: '' })
        setDirty(true)
        renderDnsPolicies()
      })

      previewBtn.addEventListener('click', () => {
        const payload = collectConfig()
        if (!payload) return
        void showPreviewModal(api, payload, 'clash')
      })

      previewSbBtn.addEventListener('click', () => {
        const payload = collectConfig()
        if (!payload) return
        void showPreviewModal(api, payload, 'singbox')
      })

      resetBtn.addEventListener('click', async () => {
        if (dirty && !(await showConfirm(t.rules.resetConfirm))) return
        await load()
      })

      saveBtn.addEventListener('click', () => void save())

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
