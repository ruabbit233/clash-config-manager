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
  RuleAction,
  RuleScope,
  RuleSetMode,
  SingboxDnsStrategy,
  SingboxRuleSetMode,
  SubscriptionConfig,
} from '@shared/types'
import { ApiClient, ApiError } from './api'
import {
  createCustomRulesEditor,
  showBulkRuleModal,
  type CustomRulesFilterState,
} from './customRulesEditor'
import { getElementById } from './dom'
import { t } from './i18n'
import {
  iconCpu,
  iconEye,
  iconFilter,
  iconGlobe,
  iconLayers,
  iconPlus,
  iconRefresh,
  iconSave,
  iconSearch,
  iconTrash,
  iconUpload,
} from './icons'
import { createLoadErrorCard, renderLoadingBar, renderRulesSkeleton } from './loading'
import { showConfirm, showPrompt } from './modal'
import type { Page } from './page'
import { showPreviewModal } from './previewModal'
import { showToast } from './toast'

type RulesTab = 'general' | 'custom' | 'clash' | 'singbox'

const CUSTOM_MIRROR_VALUE = '__custom__'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const linesToArray = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

const renderSwitch = (id: string, compact = false): string => `
  <span class="switch-control${compact ? ' switch-control--sm' : ''}">
    <input id="${id}" type="checkbox" />
    <span class="switch-track"><span class="switch-thumb"></span></span>
  </span>
`

const renderToggleRow = (id: string, title: string, desc: string): string => `
  <label class="setting-toggle-row" for="${id}">
    <div class="setting-toggle-info">
      <span class="setting-toggle-title">${title}</span>
      <span class="setting-toggle-desc">${desc}</span>
    </div>
    ${renderSwitch(id)}
  </label>
`

interface PresetCardMeta {
  id: string
  action: 'DIRECT' | 'PROXY' | 'REJECT'
  modeTag: string
  title: string
  desc: string
  offlineDependent?: boolean
}

const renderPresetCard = (meta: PresetCardMeta): string => {
  const actionClass = meta.action.toLowerCase()
  return `
    <label class="preset-card" for="${meta.id}" data-preset-card="${meta.id}">
      <div class="preset-card-top">
        <div class="preset-card-badges">
          <span class="action-pill action-pill--${actionClass}">${meta.action}</span>
          <span class="mode-micro-tag">${meta.modeTag}</span>
          ${
            meta.offlineDependent
              ? `<span class="preset-offline-note">${t.rules.presetOfflineBadge}</span>`
              : ''
          }
        </div>
        ${renderSwitch(meta.id, true)}
      </div>
      <div class="preset-card-title">${meta.title}</div>
      <div class="preset-card-desc">${meta.desc}</div>
    </label>
  `
}

const QUICK_TEMPLATES: ReadonlyArray<{
  key: string
  label: string
  rule: Omit<CustomRule, 'id' | 'enabled'>
}> = [
  {
    key: 'edu',
    label: t.rules.quickTplEdu,
    rule: {
      scope: 'all',
      type: 'DOMAIN-SUFFIX',
      value: 'edu.cn',
      action: 'DIRECT',
      comment: '校园网直连',
    },
  },
  {
    key: 'quic',
    label: t.rules.quickTplQuic,
    rule: {
      scope: 'singbox',
      type: 'PROTOCOL',
      value: 'quic',
      action: 'REJECT',
      comment: '拦截 QUIC',
    },
  },
  {
    key: 'lan',
    label: t.rules.quickTplLan,
    rule: {
      scope: 'all',
      type: 'IP-CIDR',
      value: '192.168.0.0/16',
      action: 'DIRECT',
      noResolve: true,
      comment: '局域网段',
    },
  },
  {
    key: 'proxy',
    label: t.rules.quickTplProxy,
    rule: {
      scope: 'all',
      type: 'DOMAIN-SUFFIX',
      value: 'example.com',
      action: 'PROXY',
      comment: '指定代理域名',
    },
  },
]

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
      let activeTab: RulesTab = 'general'

      const presetCards: PresetCardMeta[] = [
        {
          id: 'preset-private',
          action: 'DIRECT',
          modeTag: t.rules.presetInlineTag,
          title: t.rules.presetPrivateTitle,
          desc: t.rules.presetPrivateDesc,
        },
        {
          id: 'preset-ai',
          action: 'PROXY',
          modeTag: t.rules.presetInlineTag,
          title: t.rules.presetAiTitle,
          desc: t.rules.presetAiDesc,
        },
        {
          id: 'preset-reject-ads',
          action: 'REJECT',
          modeTag: t.rules.presetRulesetTag,
          title: t.rules.presetRejectAdsTitle,
          desc: t.rules.presetRejectAdsDesc,
          offlineDependent: true,
        },
        {
          id: 'preset-apple',
          action: 'DIRECT',
          modeTag: t.rules.presetRulesetTag,
          title: t.rules.presetAppleTitle,
          desc: t.rules.presetAppleDesc,
          offlineDependent: true,
        },
        {
          id: 'preset-cn-direct',
          action: 'DIRECT',
          modeTag: t.rules.presetDualTag,
          title: t.rules.presetCnDirectTitle,
          desc: t.rules.presetCnDirectDesc,
        },
        {
          id: 'preset-proxy-domains',
          action: 'PROXY',
          modeTag: t.rules.presetRulesetTag,
          title: t.rules.presetProxyDomainsTitle,
          desc: t.rules.presetProxyDomainsDesc,
          offlineDependent: true,
        },
        {
          id: 'preset-telegram',
          action: 'PROXY',
          modeTag: t.rules.presetRulesetTag,
          title: t.rules.presetTelegramTitle,
          desc: t.rules.presetTelegramDesc,
          offlineDependent: true,
        },
        {
          id: 'preset-cn-ip',
          action: 'DIRECT',
          modeTag: t.rules.presetDualTag,
          title: t.rules.presetCnIpTitle,
          desc: t.rules.presetCnIpDesc,
        },
      ]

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

            <section id="rules-overview" class="rules-overview-grid" aria-label="规则配置概览">
              <div class="rules-stat-card card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.rules.overviewProxyLabel}</span>
                  <span class="rules-stat-icon">${iconCpu}</span>
                </div>
                <div id="stat-proxy-main" class="rules-stat-value">PROXY · rule</div>
                <div id="stat-proxy-sub" class="rules-stat-sub">端口 7890</div>
              </div>

              <div class="rules-stat-card card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.rules.overviewPresetsLabel}</span>
                  <span class="rules-stat-icon">${iconLayers}</span>
                </div>
                <div id="stat-presets-main" class="rules-stat-value">0 / 8</div>
                <div class="rules-stat-bar">
                  <div id="stat-presets-bar" class="rules-stat-bar-fill" style="width: 0%"></div>
                </div>
              </div>

              <button id="stat-custom-card" type="button" class="rules-stat-card rules-stat-card--clickable card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.rules.overviewCustomLabel}</span>
                  <span class="rules-stat-icon">${iconFilter}</span>
                </div>
                <div id="stat-custom-main" class="rules-stat-value">0 条</div>
                <div id="stat-custom-sub" class="rules-stat-sub">双端 0 · Clash 0 · sing-box 0</div>
              </button>

              <button id="stat-engines-card" type="button" class="rules-stat-card rules-stat-card--clickable card">
                <div class="rules-stat-head">
                  <span class="rules-stat-label">${t.rules.overviewEnginesLabel}</span>
                  <span class="rules-stat-icon">${iconGlobe}</span>
                </div>
                <div id="stat-engines-main" class="rules-stat-engines">
                  <span id="stat-clash-engine" class="engine-pill engine-pill--clash">Clash: YAML</span>
                  <span id="stat-sb-engine" class="engine-pill engine-pill--singbox">sing-box: SRS</span>
                </div>
              </button>
            </section>

            <nav id="rules-nav-tabs" class="rules-tabs-bar" role="tablist">
              <button type="button" class="rules-tab-btn is-active" role="tab" aria-selected="true" data-tab="general">
                <span class="rules-tab-icon">${iconLayers}</span>
                <span>${t.rules.tabGeneral}</span>
              </button>
              <button type="button" class="rules-tab-btn" role="tab" aria-selected="false" data-tab="custom">
                <span class="rules-tab-icon">${iconFilter}</span>
                <span>${t.rules.tabCustom}</span>
                <span id="rules-tab-custom-count" class="tab-count-badge">0</span>
              </button>
              <button type="button" class="rules-tab-btn" role="tab" aria-selected="false" data-tab="clash">
                <span class="tab-dot tab-dot--clash"></span>
                <span>${t.rules.tabClash}</span>
              </button>
              <button type="button" class="rules-tab-btn" role="tab" aria-selected="false" data-tab="singbox">
                <span class="tab-dot tab-dot--singbox"></span>
                <span>${t.rules.tabSingbox}</span>
              </button>
            </nav>

            <!-- Panel: General -->
            <div class="rules-tab-panel" data-panel="general">
              <section class="rules-card card">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">
                      <span class="section-icon">${iconCpu}</span>
                      ${t.rules.basicTitle}
                    </h3>
                    <p class="rules-card-desc">${t.rules.basicDesc}</p>
                  </div>
                </div>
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
                <div class="setting-toggle-list">
                  ${renderToggleRow('basic-allow-lan', t.rules.allowLanLabel, t.rules.allowLanDesc)}
                  ${renderToggleRow('basic-auto-select', t.rules.enableAutoSelectLabel, t.rules.enableAutoSelectDesc)}
                  ${renderToggleRow('basic-fallback', t.rules.enableFallbackLabel, t.rules.enableFallbackDesc)}
                </div>
              </section>

              <section class="rules-card card">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">
                      <span class="section-icon">${iconLayers}</span>
                      ${t.rules.presetsTitle}
                    </h3>
                    <p class="rules-card-desc">${t.rules.presetsDesc}</p>
                  </div>
                  <span id="presets-enabled-badge" class="presets-count-pill">0 / 8</span>
                </div>
                <div class="rules-presets-grid">
                  ${presetCards.map(renderPresetCard).join('')}
                </div>
              </section>
            </div>

            <!-- Panel: Custom Rules -->
            <div class="rules-tab-panel" data-panel="custom" hidden>
              <section class="rules-card card">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">
                      <span class="section-icon">${iconFilter}</span>
                      ${t.rules.customTitle}
                    </h3>
                    <p class="rules-card-desc">${t.rules.customDesc}</p>
                  </div>
                  <div class="page-toolbar-group">
                    <button id="rules-dedupe-btn" type="button" class="btn btn-ghost btn-sm">${t.rules.dedupeBtn}</button>
                    <button id="rules-bulk-btn" type="button" class="btn btn-secondary btn-sm">${iconUpload} ${t.rules.bulkImportBtn}</button>
                    <button id="rules-add-btn" type="button" class="btn btn-primary btn-sm">${iconPlus} ${t.rules.addRuleBtn}</button>
                  </div>
                </div>

                <div class="rules-filter-toolbar">
                  <div class="scope-filter-tabs" id="scope-filter-tabs">
                    <button type="button" class="btn btn-secondary btn-sm is-active" data-scope="all-items">
                      ${t.rules.scopeFilterAll} <span id="scope-count-all-items" class="scope-tab-count">0</span>
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" data-scope="all">
                      ${t.rules.scopeAll} <span id="scope-count-all" class="scope-tab-count">0</span>
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" data-scope="clash">
                      ${t.rules.scopeClash} <span id="scope-count-clash" class="scope-tab-count">0</span>
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" data-scope="singbox">
                      ${t.rules.scopeSingbox} <span id="scope-count-singbox" class="scope-tab-count">0</span>
                    </button>
                  </div>

                  <div class="rules-filter-right">
                    <select id="rules-action-filter" class="rules-action-filter" aria-label="按动作筛选">
                      <option value="all">${t.rules.actionFilterAll}</option>
                      <option value="DIRECT">DIRECT</option>
                      <option value="PROXY">PROXY</option>
                      <option value="REJECT">REJECT</option>
                    </select>
                    <div class="rules-search-wrap">
                      <span class="rules-search-icon">${iconSearch}</span>
                      <input id="rules-search-input" class="rules-search-input" type="search" placeholder="${t.rules.customSearchPlaceholder}" />
                    </div>
                  </div>
                </div>

                <div class="rules-quick-bar">
                  <span class="rules-quick-label">${t.rules.quickAddLabel}</span>
                  ${QUICK_TEMPLATES.map(
                    (tpl) =>
                      `<button type="button" class="quick-chip-btn" data-quick-tpl="${tpl.key}">${tpl.label}</button>`,
                  ).join('')}
                </div>

                <div id="custom-rules-list" class="custom-rules-list"></div>
              </section>
            </div>

            <!-- Panel: Clash -->
            <div class="rules-tab-panel" data-panel="clash" hidden>
              <section class="rules-card card rules-card--clash">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">${t.rules.clashSectionTitle}</h3>
                    <p class="rules-card-desc">${t.rules.clashRuleSectionDesc}</p>
                  </div>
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
                <div class="setting-toggle-list">
                  ${renderToggleRow(
                    'preset-applications',
                    t.rules.presetApplicationsTitle,
                    t.rules.presetApplicationsDesc,
                  )}
                  ${renderToggleRow(
                    'clash-reality-pq',
                    t.rules.clashRealityPqTitle,
                    t.rules.clashRealityPqDesc,
                  )}
                </div>
              </section>

              <section class="rules-card card">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">
                      <span class="section-icon">${iconGlobe}</span>
                      ${t.rules.dnsTitle}
                    </h3>
                  </div>
                </div>
                <div class="setting-toggle-list">
                  ${renderToggleRow('dns-enable', t.rules.dnsEnableLabel, t.rules.dnsEnableDesc)}
                  ${renderToggleRow('dns-ipv6', t.rules.dnsIpv6Label, t.rules.dnsIpv6Desc)}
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
                <div class="rules-divider"></div>
                <div class="rules-card-head rules-subhead">
                  <span class="form-label">${t.rules.dnsPolicyLabel}</span>
                  <button id="dns-policy-add" type="button" class="btn btn-secondary btn-sm">${iconPlus} ${t.rules.dnsPolicyAdd}</button>
                </div>
                <div id="dns-policy-list" class="dns-policy-list"></div>
              </section>
            </div>

            <!-- Panel: sing-box -->
            <div class="rules-tab-panel" data-panel="singbox" hidden>
              <section class="rules-card card rules-card--singbox">
                <div class="rules-card-head">
                  <div class="rules-title-group">
                    <h3 class="rules-section-title">${t.rules.singboxSectionTitle}</h3>
                    <p class="rules-card-desc">${t.rules.singboxHint}</p>
                  </div>
                  <span class="scope-chip scope-singbox">sing-box</span>
                </div>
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
                <div class="setting-toggle-list">
                  ${renderToggleRow(
                    'sb-enable-fakeip',
                    t.rules.singboxEnableFakeIpTitle,
                    t.rules.singboxEnableFakeIpDesc,
                  )}
                  ${renderToggleRow(
                    'sb-enable-tun',
                    t.rules.singboxEnableTunLabel,
                    t.rules.singboxEnableTunDesc,
                  )}
                  ${renderToggleRow(
                    'sb-block-quic',
                    t.rules.singboxBlockQuicTitle,
                    t.rules.singboxBlockQuicDesc,
                  )}
                </div>
              </section>

              <section class="rules-card card">
                <div class="rules-card-head">
                  <h3 class="rules-section-title">
                    <span class="section-icon">${iconGlobe}</span>
                    ${t.rules.singboxDnsTitle}
                  </h3>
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
        </div>
      `

      const rulesLoading = getElementById<HTMLDivElement>('rules-loading')
      const rulesBody = getElementById<HTMLDivElement>('rules-body')
      const dirtyBadge = getElementById<HTMLSpanElement>('rules-dirty-badge')
      const previewBtn = getElementById<HTMLButtonElement>('rules-preview')
      const previewSbBtn = getElementById<HTMLButtonElement>('rules-preview-sb')
      const resetBtn = getElementById<HTMLButtonElement>('rules-reset')
      const saveBtn = getElementById<HTMLButtonElement>('rules-save')

      const statProxyMain = getElementById<HTMLDivElement>('stat-proxy-main')
      const statProxySub = getElementById<HTMLDivElement>('stat-proxy-sub')
      const statPresetsMain = getElementById<HTMLDivElement>('stat-presets-main')
      const statPresetsBar = getElementById<HTMLDivElement>('stat-presets-bar')
      const statCustomCard = getElementById<HTMLButtonElement>('stat-custom-card')
      const statCustomMain = getElementById<HTMLDivElement>('stat-custom-main')
      const statCustomSub = getElementById<HTMLDivElement>('stat-custom-sub')
      const statEnginesCard = getElementById<HTMLButtonElement>('stat-engines-card')
      const statClashEngine = getElementById<HTMLSpanElement>('stat-clash-engine')
      const statSbEngine = getElementById<HTMLSpanElement>('stat-sb-engine')

      const navTabs = getElementById<HTMLElement>('rules-nav-tabs')
      const tabCustomCount = getElementById<HTMLSpanElement>('rules-tab-custom-count')
      const presetsEnabledBadge = getElementById<HTMLSpanElement>('presets-enabled-badge')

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
      const scopeCountAllItems = getElementById<HTMLSpanElement>('scope-count-all-items')
      const scopeCountAll = getElementById<HTMLSpanElement>('scope-count-all')
      const scopeCountClash = getElementById<HTMLSpanElement>('scope-count-clash')
      const scopeCountSingbox = getElementById<HTMLSpanElement>('scope-count-singbox')
      const actionFilterSelect = getElementById<HTMLSelectElement>('rules-action-filter')
      const searchInput = getElementById<HTMLInputElement>('rules-search-input')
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

      const presetInputs: HTMLInputElement[] = [
        presetPrivate,
        presetAi,
        presetRejectAds,
        presetApple,
        presetCnDirect,
        presetProxyDomains,
        presetTelegram,
        presetCnIp,
      ]

      const toggleInputs: HTMLInputElement[] = [
        basicAllowLan,
        basicAutoSelect,
        basicFallback,
        presetApplications,
        clashRealityPq,
        dnsEnable,
        dnsIpv6,
        sbEnableFakeIp,
        sbEnableTun,
        sbBlockQuic,
      ]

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

      const switchTab = (tab: RulesTab) => {
        activeTab = tab
        navTabs.querySelectorAll<HTMLButtonElement>('button[data-tab]').forEach((btn) => {
          const isActive = btn.dataset.tab === tab
          btn.classList.toggle('is-active', isActive)
          btn.setAttribute('aria-selected', String(isActive))
        })
        rulesBody.querySelectorAll<HTMLDivElement>('.rules-tab-panel').forEach((panel) => {
          const isCurrent = panel.dataset.panel === tab
          panel.hidden = !isCurrent
          if (isCurrent) {
            panel.classList.remove('fade-in-panel')
            void panel.offsetWidth
            panel.classList.add('fade-in-panel')
          }
        })
      }

      const syncFilterControls = (state: CustomRulesFilterState) => {
        scopeFilterTabs
          .querySelectorAll<HTMLButtonElement>('button[data-scope]')
          .forEach((btn) => btn.classList.toggle('is-active', btn.dataset.scope === state.scope))
        actionFilterSelect.value = state.action
        searchInput.value = state.query
      }

      const syncToggleVisuals = () => {
        for (const input of presetInputs) {
          const card = input.closest<HTMLElement>('.preset-card')
          if (!card) continue
          card.classList.toggle('is-checked', input.checked && !input.disabled)
          card.classList.toggle('is-disabled', input.disabled)
        }
        for (const input of toggleInputs) {
          const row = input.closest<HTMLElement>('.setting-toggle-row')
          if (!row) continue
          row.classList.toggle('is-disabled', input.disabled)
        }
      }

      const updateOverview = () => {
        const groupName = basicGroup.value.trim() || 'PROXY'
        const mode = basicMode.value || 'rule'
        const portText = basicPort.value.trim() || '7890'
        const extras: string[] = [`端口 ${portText}`]
        if (basicAutoSelect.checked) extras.push('自动选择')
        if (basicFallback.checked) extras.push('故障转移')
        statProxyMain.textContent = `${groupName} · ${mode}`
        statProxySub.textContent = extras.join(' · ')

        const enabledPresets = presetInputs.filter((el) => el.checked && !el.disabled).length
        const totalPresets = presetInputs.length
        statPresetsMain.textContent = `${enabledPresets} / ${totalPresets}`
        statPresetsBar.style.width = `${Math.round((enabledPresets / totalPresets) * 100)}%`
        presetsEnabledBadge.textContent = `${enabledPresets} / ${totalPresets}`

        const rules = currentConfig?.customRules ?? []
        let cntAll = 0
        let cntClash = 0
        let cntSingbox = 0
        for (const r of rules) {
          const sc = r.scope ?? 'all'
          if (sc === 'clash') cntClash += 1
          else if (sc === 'singbox') cntSingbox += 1
          else cntAll += 1
        }
        statCustomMain.textContent = `${rules.length} 条`
        statCustomSub.textContent = `双端 ${cntAll} · Clash ${cntClash} · sing-box ${cntSingbox}`
        tabCustomCount.textContent = String(rules.length)
        scopeCountAllItems.textContent = String(rules.length)
        scopeCountAll.textContent = String(cntAll)
        scopeCountClash.textContent = String(cntClash)
        scopeCountSingbox.textContent = String(cntSingbox)

        const clashOffline = presetMode.value === 'inline-offline'
        const sbOffline = sbRuleMode.value === 'inline-offline'
        statClashEngine.textContent = `Clash: ${clashOffline ? t.rules.overviewOfflineTag : t.rules.overviewYamlTag}`
        statClashEngine.classList.toggle('is-offline', clashOffline)
        statSbEngine.textContent = `sing-box: ${sbOffline ? t.rules.overviewOfflineTag : t.rules.overviewSrsTag}`
        statSbEngine.classList.toggle('is-offline', sbOffline)
      }

      const customRulesEditor = createCustomRulesEditor(
        customList,
        () => currentConfig?.customRules ?? [],
        (rules) => {
          if (currentConfig) currentConfig.customRules = rules
        },
        () => setDirty(true),
        {
          onStatsChange: updateOverview,
          onFiltersChange: syncFilterControls,
        },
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

        syncToggleVisuals()
        updateOverview()
      }

      const renderDnsPolicies = () => {
        if (!currentConfig) return
        dnsPolicyList.innerHTML = ''
        if (currentConfig.dns.nameserverPolicy.length === 0) {
          dnsPolicyList.innerHTML = `<div class="rules-empty-inline">${t.rules.dnsPolicyEmpty}</div>`
          return
        }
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
        updateOverview()
      }

      const collectConfig = (): SubscriptionConfig | null => {
        if (!currentConfig) return null
        const port = Number.parseInt(basicPort.value, 10)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          switchTab('general')
          basicPort.focus()
          showToast('mixed-port 必须是 1–65535 的整数', 'error')
          return null
        }

        const mirrorValue =
          presetMirror.value === CUSTOM_MIRROR_VALUE
            ? presetMirrorCustom.value.trim().replace(/\/+$/, '')
            : presetMirror.value
        if (mirrorValue && !/^https?:\/\//i.test(mirrorValue)) {
          switchTab('clash')
          presetMirrorCustom.focus()
          showToast(t.rules.ruleSetMirrorInvalid, 'error')
          return null
        }

        const sbMirrorValue =
          sbMirror.value === CUSTOM_MIRROR_VALUE
            ? sbMirrorCustom.value.trim().replace(/\/+$/, '')
            : sbMirror.value
        if (sbMirrorValue && !/^https?:\/\//i.test(sbMirrorValue)) {
          switchTab('singbox')
          sbMirrorCustom.focus()
          showToast(t.rules.ruleSetMirrorInvalid, 'error')
          return null
        }

        let clashApiPort: number | undefined
        if (sbClashApiPort.value.trim()) {
          const parsedApiPort = Number.parseInt(sbClashApiPort.value.trim(), 10)
          if (!Number.isInteger(parsedApiPort) || parsedApiPort < 1 || parsedApiPort > 65535) {
            switchTab('singbox')
            sbClashApiPort.focus()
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
            switchTab('custom')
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
          switchTab(activeTab)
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
            switchTab(activeTab)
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
        el.addEventListener('change', () => {
          setDirty(true)
          syncToggleVisuals()
          updateOverview()
        })
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          el.addEventListener('input', () => {
            setDirty(true)
            updateOverview()
          })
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

      navTabs.querySelectorAll<HTMLButtonElement>('button[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          switchTab(btn.dataset.tab as RulesTab)
        })
      })

      statCustomCard.addEventListener('click', () => switchTab('custom'))
      statEnginesCard.addEventListener('click', () => switchTab('clash'))

      scopeFilterTabs.querySelectorAll<HTMLButtonElement>('button[data-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const scope = btn.dataset.scope as 'all-items' | RuleScope
          scopeFilterTabs
            .querySelectorAll<HTMLButtonElement>('button[data-scope]')
            .forEach((other) => other.classList.toggle('is-active', other === btn))
          customRulesEditor.setScopeFilter(scope)
        })
      })

      actionFilterSelect.addEventListener('change', () => {
        customRulesEditor.setActionFilter(actionFilterSelect.value as 'all' | RuleAction)
      })

      searchInput.addEventListener('input', () => {
        customRulesEditor.setSearchQuery(searchInput.value)
      })

      rulesBody.querySelectorAll<HTMLButtonElement>('button[data-quick-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!currentConfig) return
          const tpl = QUICK_TEMPLATES.find((item) => item.key === btn.dataset.quickTpl)
          if (!tpl) return
          customRulesEditor.addPresetRule(tpl.rule)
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
          if (document.querySelector('.modal-overlay')) return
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
