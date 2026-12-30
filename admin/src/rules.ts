import {
  DEFAULT_RULESET_MIRROR,
  DEFAULT_SINGBOX_MIRROR,
  RULESET_MIRROR_PRESETS,
  SINGBOX_MIRROR_PRESETS,
  cleanCustomRuleValue,
  createDefaultSubscriptionConfig,
  validateCustomRuleValue,
} from '@shared/schema'
import type {
  CustomRule,
  RuleScope,
  RuleSetMode,
  SingboxDnsStrategy,
  SingboxRuleSetMode,
  SubscriptionConfig,
} from '@shared/types'
import { ApiClient, ApiError } from './api'
import { createCustomRulesEditor, showBulkRuleModal } from './customRulesEditor'
import { getElementById } from './dom'
import { t } from './i18n'
import { iconEye, iconPlus, iconRefresh, iconSave, iconTrash, iconUpload } from './icons'
import { createLoadErrorCard, renderLoadingBar, renderRulesSkeleton } from './loading'
import { showConfirm, showPrompt } from './modal'
import type { Page } from './page'
import { showPreviewModal } from './previewModal'
import { showToast } from './toast'

const CUSTOM_MIRROR_VALUE = '__custom__'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const linesToArray = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

export function createRulesPage(): Page {
  let dirty = false
  let unmounted = false
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  return {
    mount(container: HTMLElement, api: ApiClient): void {
      dirty = false
      unmounted = false
      let loadSeq = 0
      let currentConfig: SubscriptionConfig | null = null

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

          <div id="rules-loading"></div>
          <div id="rules-body" class="rules-body" hidden>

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
            <label class="form-checkbox"><input id="clash-reality-pq" type="checkbox" /><span>${t.rules.clashRealityPqLabel}</span></label>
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
        </div>
      `

      const rulesLoading = getElementById<HTMLDivElement>('rules-loading')
      const rulesBody = getElementById<HTMLDivElement>('rules-body')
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
      const clashRealityPq = getElementById<HTMLInputElement>('clash-reality-pq')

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

      const customRulesEditor = createCustomRulesEditor(
        customList,
        () => currentConfig?.customRules ?? [],
        (rules) => {
          if (currentConfig) currentConfig.customRules = rules
        },
        () => setDirty(true),
      )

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
          domainInput.addEventListener('input', () => {
            entry.domain = domainInput.value
            setDirty(true)
          })

          const serverInput = document.createElement('input')
          serverInput.type = 'text'
          serverInput.value = entry.server
          serverInput.placeholder = t.rules.dnsPolicyServerPlaceholder
          serverInput.addEventListener('input', () => {
            entry.server = serverInput.value
            setDirty(true)
          })

          const delBtn = document.createElement('button')
          delBtn.type = 'button'
          delBtn.className = 'btn-icon node-action-btn'
          delBtn.title = t.rules.dnsPolicyDelete
          delBtn.innerHTML = iconTrash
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

      const setMirrorSelect = (
        select: HTMLSelectElement,
        customInput: HTMLInputElement,
        raw: string | undefined,
        fallback: string,
        presets: ReadonlyArray<{ value: string }>,
      ) => {
        const normalized = (raw || fallback).replace(/\/+$/, '')
        if (presets.some((item) => item.value === normalized)) {
          select.value = normalized
          customInput.value = ''
        } else {
          select.value = CUSTOM_MIRROR_VALUE
          customInput.value = normalized
        }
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
        clashRealityPq.checked = Boolean(currentConfig.rulePresets.realityX25519Mlkem768)
        presetApple.checked = currentConfig.rulePresets.appleDirect
        presetCnDirect.checked = currentConfig.rulePresets.cnDirect
        presetProxyDomains.checked = currentConfig.rulePresets.proxyDomains
        presetTelegram.checked = currentConfig.rulePresets.telegramProxy
        presetCnIp.checked = currentConfig.rulePresets.cnIpDirect

        presetMode.value = currentConfig.rulePresets.mode
        setMirrorSelect(
          presetMirror,
          presetMirrorCustom,
          currentConfig.rulePresets.ruleSetMirror,
          DEFAULT_RULESET_MIRROR,
          RULESET_MIRROR_PRESETS,
        )

        sbRuleMode.value = currentConfig.singbox.ruleSetMode
        setMirrorSelect(
          sbMirror,
          sbMirrorCustom,
          currentConfig.singbox.ruleSetMirror,
          DEFAULT_SINGBOX_MIRROR,
          SINGBOX_MIRROR_PRESETS,
        )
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
        customRulesEditor.render()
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
          realityX25519Mlkem768: clashRealityPq.checked,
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

      const setLoading = (loading: boolean) => {
        const hasConfig = currentConfig !== null
        previewBtn.disabled = loading || !hasConfig
        previewSbBtn.disabled = loading || !hasConfig
        resetBtn.disabled = loading
        saveBtn.disabled = loading || !hasConfig
      }

      const load = async () => {
        const seq = ++loadSeq
        currentConfig = null
        setLoading(true)
        rulesBody.hidden = true
        rulesBody.classList.remove('fade-in-panel')
        rulesLoading.hidden = false
        rulesLoading.innerHTML = `${renderLoadingBar(t.app.loadingConfig)}${renderRulesSkeleton()}`

        try {
          const res = await api.getConfig()
          if (unmounted || seq !== loadSeq) return
          currentConfig = cloneConfig(res.config)
          populateForm()
          setDirty(false)
          rulesLoading.hidden = true
          rulesLoading.innerHTML = ''
          rulesBody.hidden = false
          rulesBody.classList.add('fade-in-panel')
          setLoading(false)
        } catch (error) {
          if (unmounted || seq !== loadSeq) return
          if (error instanceof ApiError && error.status === 404) {
            currentConfig = createDefaultSubscriptionConfig()
            populateForm()
            setDirty(false)
            rulesLoading.hidden = true
            rulesLoading.innerHTML = ''
            rulesBody.hidden = false
            rulesBody.classList.add('fade-in-panel')
            setLoading(false)
            return
          }
          const message = error instanceof Error ? error.message : String(error)
          rulesLoading.innerHTML = ''
          rulesLoading.appendChild(createLoadErrorCard(message, () => void load()))
          setLoading(false)
          showToast(message, 'error')
        }
      }

      const save = async () => {
        const payload = collectConfig()
        if (!payload) return
        const message = await showPrompt(
          t.rules.saveDialogMessageLabel,
          `更新规则设置（${payload.customRules.length} 条自定义规则）`,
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
        clashRealityPq,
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
          const scope = btn.dataset.scope as 'all-items' | RuleScope
          scopeFilterTabs
            .querySelectorAll<HTMLButtonElement>('button[data-scope]')
            .forEach((other) => other.classList.toggle('is-active', other === btn))
          customRulesEditor.setScopeFilter(scope)
        })
      })

      dedupeRuleBtn.addEventListener('click', () => {
        if (!currentConfig) return
        customRulesEditor.dedupe()
      })

      addRuleBtn.addEventListener('click', () => {
        if (!currentConfig) return
        customRulesEditor.addRule()
      })

      bulkRuleBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const added = await showBulkRuleModal()
        if (!added || added.length === 0) return
        currentConfig.customRules.push(...added)
        setDirty(true)
        customRulesEditor.render()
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
      unmounted = true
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
