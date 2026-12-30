import type {
  BasicProxySettings,
  CustomRule,
  CustomRuleType,
  DnsPolicyEntry,
  DnsSettings,
  Hysteria2Node,
  ProxyNode,
  ProxyProtocol,
  RuleAction,
  RulePresetSettings,
  RuleScope,
  RuleSetMode,
  ShadowsocksNode,
  SingboxDnsStrategy,
  SingboxRuleSetMode,
  SingboxSettings,
  SubscriptionConfig,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
} from './types'

export const BUILTIN_FAKE_IP_FILTER: readonly string[] = [
  '*.lan',
  '*.local',
  'localhost',
  'localhost.ptlogin2.qq.com',
  '+.srv.nintendo.net',
  '+.stun.playstation.net',
  'xbox.*.microsoft.com',
  '+.xboxlive.com',
  '+.msftconnecttest.com',
  '+.msftncsi.com',
  'time.*.com',
  'time.*.gov',
  'time.*.apple.com',
  'ntp.*.com',
  '+.stun.*.*',
  '+.stun.*.*.*',
  '+.stun.*.*.*.*',
]

export const DEFAULT_RULESET_MIRROR = 'https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release'

export const DEFAULT_SINGBOX_MIRROR = 'https://cdn.jsdelivr.net/gh'

export const SINGBOX_MIRROR_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'jsDelivr CDN（默认）', value: DEFAULT_SINGBOX_MIRROR },
  { label: 'jsDelivr Fastly', value: 'https://fastly.jsdelivr.net/gh' },
  { label: 'jsDelivr TestingCF', value: 'https://testingcf.jsdelivr.net/gh' },
  { label: 'GitHub Raw', value: 'https://raw.githubusercontent.com' },
]

export const RULESET_MIRROR_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'jsDelivr CDN（默认）', value: DEFAULT_RULESET_MIRROR },
  {
    label: 'jsDelivr Fastly',
    value: 'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release',
  },
  {
    label: 'jsDelivr TestingCF',
    value: 'https://testingcf.jsdelivr.net/gh/Loyalsoldier/clash-rules@release',
  },
  {
    label: 'GitHub Raw',
    value: 'https://raw.githubusercontent.com/Loyalsoldier/clash-rules/release',
  },
]

export const AI_PROXY_DOMAINS: readonly string[] = [
  'openai.com',
  'chatgpt.com',
  'oaistatic.com',
  'oaiusercontent.com',
  'anthropic.com',
  'claude.ai',
  'claude.com',
  'gemini.google.com',
  'aistudio.google.com',
  'generativelanguage.googleapis.com',
  'deepmind.com',
  'deepmind.google',
  'copilot.microsoft.com',
  'perplexity.ai',
  'groq.com',
  'x.ai',
  'grok.com',
  'cursor.sh',
  'cursor.com',
  'poe.com',
]

export const cleanCustomRuleValue = (type: CustomRuleType, raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
    let value = trimmed.replace(/^https?:\/\//i, '')
    value = value.split(/[/?#]/, 1)[0]
    value = value.replace(/:\d+$/, '')
    value = value.replace(/^(\*\.|\+\.|\.)+/, '')
    return value.toLowerCase()
  }

  if (type === 'DOMAIN-KEYWORD') {
    return trimmed.replace(/\s+/g, '')
  }

  if (type === 'IP-CIDR') {
    const clean = trimmed.replace(/\s+/g, '')
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) {
      return `${clean}/32`
    }
    return clean
  }

  if (type === 'IP-CIDR6') {
    const clean = trimmed.replace(/\s+/g, '').replace(/^\[|\]$/g, '')
    if (clean.includes(':') && !clean.includes('/')) {
      return `${clean}/128`
    }
    return clean
  }

  if (type === 'GEOIP') {
    return trimmed.toUpperCase()
  }

  if (type === 'PROTOCOL') {
    return trimmed.toLowerCase()
  }

  if (type === 'DST-PORT') {
    return trimmed.replace(/\s+/g, '')
  }

  // PROCESS-NAME, RULE-SET
  return trimmed
}

export const validateCustomRuleValue = (type: CustomRuleType, value: string): string | null => {
  if (!value) return '规则值不能为空'
  if (value.includes(',')) return '不能包含逗号'
  if (type !== 'PROCESS-NAME' && /\s/.test(value)) return '不能包含空格'

  if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(value)) {
      return '请输入有效的域名（如 edu.cn）'
    }
    return null
  }

  if (type === 'DOMAIN-KEYWORD' || type === 'PROCESS-NAME' || type === 'RULE-SET') {
    return null
  }

  if (type === 'DST-PORT') {
    if (!/^\d+$/.test(value)) return '请输入 1–65535 之间的端口整数'
    const port = Number.parseInt(value, 10)
    if (port < 1 || port > 65535) return '端口应在 1–65535 之间'
    return null
  }

  if (type === 'PROTOCOL') {
    if (!/^[a-z0-9_-]+$/i.test(value)) return '请输入有效协议名（如 quic、bittorrent、tls）'
    return null
  }

  if (type === 'IP-CIDR') {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(value)
    if (!match) return '格式应为 IPv4/CIDR（如 192.168.1.0/24）'
    const octets = match.slice(1, 5).map((n) => Number.parseInt(n, 10))
    const prefix = Number.parseInt(match[5], 10)
    if (octets.some((n) => n < 0 || n > 255) || prefix < 0 || prefix > 32) {
      return 'IPv4 地址或掩码超出范围'
    }
    return null
  }

  if (type === 'IP-CIDR6') {
    const slashIdx = value.indexOf('/')
    if (slashIdx <= 0) return '格式应为 IPv6/CIDR（如 fe80::/10）'
    const addr = value.slice(0, slashIdx)
    const prefixRaw = value.slice(slashIdx + 1)
    if (!addr.includes(':') || !/^\d{1,3}$/.test(prefixRaw)) {
      return '格式应为 IPv6/CIDR（如 fe80::/10）'
    }
    const prefix = Number.parseInt(prefixRaw, 10)
    if (prefix < 0 || prefix > 128) return 'IPv6 掩码应在 0–128 之间'
    return null
  }

  // GEOIP
  if (!/^[A-Z]{2}$/.test(value) && value !== 'PRIVATE') {
    return '应为两位国家/地区代码（如 CN、US）或 PRIVATE'
  }
  return null
}

export const VALID_PROTOCOLS: readonly ProxyProtocol[] = [
  'vless',
  'ss',
  'trojan',
  'vmess',
  'hysteria2',
  'tuic',
]

export const VALID_NETWORKS: readonly TransportNetwork[] = ['tcp', 'ws', 'grpc', 'httpupgrade']

export const VALID_RULE_SCOPES: readonly RuleScope[] = ['all', 'clash', 'singbox']

export const VALID_RULE_TYPES: readonly CustomRuleType[] = [
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'IP-CIDR',
  'IP-CIDR6',
  'GEOIP',
  'PROCESS-NAME',
  'DST-PORT',
  'PROTOCOL',
  'RULE-SET',
]

export const SINGBOX_ONLY_RULE_TYPES: readonly CustomRuleType[] = ['PROTOCOL']

export const VALID_RULE_ACTIONS: readonly RuleAction[] = ['DIRECT', 'PROXY', 'REJECT']

export const VALID_RULE_MODES: readonly RuleSetMode[] = ['remote-yaml', 'inline-offline']

export const IP_RULE_TYPES: readonly CustomRuleType[] = ['IP-CIDR', 'IP-CIDR6', 'GEOIP']

export const generateId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export const createDefaultSubscriptionConfig = (): SubscriptionConfig => ({
  schemaVersion: 1,
  settings: {
    mixedPort: 7890,
    allowLan: false,
    mode: 'rule',
    proxyGroupName: 'PROXY',
    enableAutoSelect: false,
    enableFallback: false,
  },
  dns: {
    enable: true,
    ipv6: false,
    enhancedMode: 'fake-ip',
    defaultNameserver: ['119.29.29.29', '223.5.5.5'],
    nameserver: ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
    extraFakeIpFilter: ['+.edu.cn'],
    nameserverPolicy: [],
  },
  singbox: {
    ruleSetMode: 'remote-srs',
    ruleSetMirror: DEFAULT_SINGBOX_MIRROR,
    enableTun: false,
    enableFakeIp: true,
    blockQuic: false,
    dnsStrategy: 'prefer_ipv4',
    cnDns: 'https://dns.alidns.com/dns-query',
    remoteDns: 'https://1.1.1.1/dns-query',
    clashApiPort: 9090,
  },
  rulePresets: {
    mode: 'remote-yaml',
    privateDirect: true,
    applicationsDirect: true,
    appleDirect: true,
    cnDirect: true,
    proxyDomains: true,
    telegramProxy: true,
    cnIpDirect: true,
    aiProxy: true,
    rejectAds: false,
    ruleSetMirror: DEFAULT_RULESET_MIRROR,
  },
  customRules: [],
  nodes: [],
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asOptionalString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const asOptionalStringArray = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const asBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

const isValidPort = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535

const asStringArray = (value: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(value)) return [...fallback]
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

const validateSettings = (raw: unknown, errors: string[]): BasicProxySettings => {
  const defaults = createDefaultSubscriptionConfig().settings
  if (!isRecord(raw)) return defaults

  let mixedPort = defaults.mixedPort
  if (raw.mixedPort !== undefined) {
    if (!isValidPort(raw.mixedPort)) {
      errors.push('settings.mixedPort must be an integer between 1 and 65535')
    } else {
      mixedPort = raw.mixedPort
    }
  }

  let mode: BasicProxySettings['mode'] = defaults.mode
  if (raw.mode !== undefined) {
    if (raw.mode === 'rule' || raw.mode === 'global' || raw.mode === 'direct') {
      mode = raw.mode
    } else {
      errors.push('settings.mode must be one of: rule, global, direct')
    }
  }

  const proxyGroupName = asOptionalString(raw.proxyGroupName) ?? defaults.proxyGroupName

  return {
    mixedPort,
    allowLan: asBoolean(raw.allowLan, defaults.allowLan),
    mode,
    proxyGroupName,
    enableAutoSelect: asBoolean(raw.enableAutoSelect, defaults.enableAutoSelect),
    enableFallback: asBoolean(raw.enableFallback, defaults.enableFallback),
  }
}

const validateDns = (raw: unknown, errors: string[]): DnsSettings => {
  const defaults = createDefaultSubscriptionConfig().dns
  if (!isRecord(raw)) return defaults

  let enhancedMode: DnsSettings['enhancedMode'] = defaults.enhancedMode
  if (raw.enhancedMode !== undefined) {
    if (raw.enhancedMode === 'fake-ip' || raw.enhancedMode === 'redir-host') {
      enhancedMode = raw.enhancedMode
    } else {
      errors.push('dns.enhancedMode must be fake-ip or redir-host')
    }
  }

  const nameserverPolicy: DnsPolicyEntry[] = []
  if (raw.nameserverPolicy !== undefined) {
    if (!Array.isArray(raw.nameserverPolicy)) {
      errors.push('dns.nameserverPolicy must be an array')
    } else {
      raw.nameserverPolicy.forEach((entry, idx) => {
        if (!isRecord(entry)) {
          errors.push(`dns.nameserverPolicy[${idx}] must be an object`)
          return
        }
        const domain = asOptionalString(entry.domain)
        const server = asOptionalString(entry.server)
        if (!domain || !server) {
          errors.push(`dns.nameserverPolicy[${idx}] requires domain and server`)
          return
        }
        nameserverPolicy.push({ domain, server })
      })
    }
  }

  const defaultNameserver =
    raw.defaultNameserver !== undefined
      ? asStringArray(raw.defaultNameserver, defaults.defaultNameserver)
      : [...defaults.defaultNameserver]

  const nameserver =
    raw.nameserver !== undefined
      ? asStringArray(raw.nameserver, defaults.nameserver)
      : [...defaults.nameserver]

  const extraFakeIpFilter =
    raw.extraFakeIpFilter !== undefined
      ? asStringArray(raw.extraFakeIpFilter, [])
      : [...defaults.extraFakeIpFilter]

  return {
    enable: asBoolean(raw.enable, defaults.enable),
    ipv6: asBoolean(raw.ipv6, defaults.ipv6),
    enhancedMode,
    defaultNameserver,
    nameserver,
    extraFakeIpFilter,
    nameserverPolicy,
  }
}

const validateSingboxSettings = (raw: unknown, errors: string[]): SingboxSettings => {
  const defaults = createDefaultSubscriptionConfig().singbox
  if (!isRecord(raw)) return defaults

  let ruleSetMode: SingboxRuleSetMode = defaults.ruleSetMode
  if (raw.ruleSetMode !== undefined) {
    if (raw.ruleSetMode === 'remote-srs' || raw.ruleSetMode === 'inline-offline') {
      ruleSetMode = raw.ruleSetMode
    } else {
      errors.push('singbox.ruleSetMode must be remote-srs or inline-offline')
    }
  }

  let ruleSetMirror = defaults.ruleSetMirror
  if (raw.ruleSetMirror !== undefined && raw.ruleSetMirror !== '') {
    const mirror = asOptionalString(raw.ruleSetMirror)
    if (!mirror || !/^https?:\/\//i.test(mirror)) {
      errors.push('singbox.ruleSetMirror must start with http:// or https://')
    } else {
      ruleSetMirror = mirror.replace(/\/+$/, '')
    }
  }

  let dnsStrategy: SingboxDnsStrategy = defaults.dnsStrategy
  if (raw.dnsStrategy !== undefined) {
    if (
      raw.dnsStrategy === 'prefer_ipv4' ||
      raw.dnsStrategy === 'ipv4_only' ||
      raw.dnsStrategy === 'prefer_ipv6' ||
      raw.dnsStrategy === 'ipv6_only'
    ) {
      dnsStrategy = raw.dnsStrategy
    } else {
      errors.push('singbox.dnsStrategy is invalid')
    }
  }

  let clashApiPort: number | undefined = defaults.clashApiPort
  if (raw.clashApiPort === null || raw.clashApiPort === '') {
    clashApiPort = undefined
  } else if (raw.clashApiPort !== undefined) {
    if (!isValidPort(raw.clashApiPort)) {
      errors.push('singbox.clashApiPort must be an integer between 1 and 65535')
    } else {
      clashApiPort = raw.clashApiPort
    }
  }

  return {
    ruleSetMode,
    ruleSetMirror,
    enableTun: asBoolean(raw.enableTun, defaults.enableTun),
    enableFakeIp: asBoolean(raw.enableFakeIp, defaults.enableFakeIp),
    blockQuic: asBoolean(raw.blockQuic, defaults.blockQuic),
    dnsStrategy,
    cnDns: asOptionalString(raw.cnDns) ?? defaults.cnDns,
    remoteDns: asOptionalString(raw.remoteDns) ?? defaults.remoteDns,
    clashApiPort,
  }
}

const validateRulePresets = (raw: unknown, errors: string[]): RulePresetSettings => {
  const defaults = createDefaultSubscriptionConfig().rulePresets
  if (!isRecord(raw)) return defaults

  let mode: RuleSetMode = defaults.mode
  if (raw.mode !== undefined) {
    if (
      typeof raw.mode === 'string' &&
      (VALID_RULE_MODES as readonly string[]).includes(raw.mode)
    ) {
      mode = raw.mode as RuleSetMode
    } else {
      errors.push('rulePresets.mode must be remote-yaml or inline-offline')
    }
  }

  let ruleSetMirror: string | undefined = defaults.ruleSetMirror
  if (raw.ruleSetMirror !== undefined && raw.ruleSetMirror !== '') {
    const mirror = asOptionalString(raw.ruleSetMirror)
    if (!mirror || !/^https?:\/\//i.test(mirror)) {
      errors.push('rulePresets.ruleSetMirror must start with http:// or https://')
    } else {
      ruleSetMirror = mirror.replace(/\/+$/, '')
    }
  }

  return {
    mode,
    privateDirect: asBoolean(raw.privateDirect, defaults.privateDirect),
    applicationsDirect: asBoolean(raw.applicationsDirect, defaults.applicationsDirect),
    appleDirect: asBoolean(raw.appleDirect, defaults.appleDirect),
    cnDirect: asBoolean(raw.cnDirect, defaults.cnDirect),
    proxyDomains: asBoolean(raw.proxyDomains, defaults.proxyDomains),
    telegramProxy: asBoolean(raw.telegramProxy, defaults.telegramProxy),
    cnIpDirect: asBoolean(raw.cnIpDirect, defaults.cnIpDirect),
    aiProxy: asBoolean(raw.aiProxy, defaults.aiProxy),
    rejectAds: asBoolean(raw.rejectAds, defaults.rejectAds),
    ruleSetMirror,
  }
}

const validateCustomRules = (raw: unknown, errors: string[]): CustomRule[] => {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    errors.push('customRules must be an array')
    return []
  }

  const rules: CustomRule[] = []
  raw.forEach((item, idx) => {
    const prefix = `customRules[${idx}]`
    if (!isRecord(item)) {
      errors.push(`${prefix} must be an object`)
      return
    }
    if (
      typeof item.type !== 'string' ||
      !(VALID_RULE_TYPES as readonly string[]).includes(item.type)
    ) {
      errors.push(`${prefix}.type is invalid`)
      return
    }
    const type = item.type as CustomRuleType
    const value = asOptionalString(item.value)
    if (!value) {
      errors.push(`${prefix}.value is required`)
      return
    }
    if (
      typeof item.action !== 'string' ||
      !(VALID_RULE_ACTIONS as readonly string[]).includes(item.action)
    ) {
      errors.push(`${prefix}.action is invalid`)
      return
    }
    const action = item.action as RuleAction
    const rawScope = item.scope
    const scope: RuleScope =
      typeof rawScope === 'string' && (VALID_RULE_SCOPES as readonly string[]).includes(rawScope)
        ? (rawScope as RuleScope)
        : 'all'
    const rule: CustomRule = {
      id: asOptionalString(item.id) ?? generateId(),
      enabled: asBoolean(item.enabled, true),
      scope,
      type,
      value,
      action,
    }
    if (IP_RULE_TYPES.includes(type) && item.noResolve === true) {
      rule.noResolve = true
    }
    const comment = asOptionalString(item.comment)
    if (comment) rule.comment = comment
    rules.push(rule)
  })

  return rules
}

const normalizeNetwork = (value: unknown): TransportNetwork => {
  if (typeof value === 'string' && (VALID_NETWORKS as readonly string[]).includes(value)) {
    return value as TransportNetwork
  }
  return 'tcp'
}

const validateNode = (item: unknown, idx: number, errors: string[]): ProxyNode | null => {
  const prefix = `nodes[${idx}]`
  if (!isRecord(item)) {
    errors.push(`${prefix} must be an object`)
    return null
  }

  const id = asOptionalString(item.id) ?? generateId()
  const name = asOptionalString(item.name)
  const server = asOptionalString(item.server)
  const type = item.type

  if (!name) {
    errors.push(`${prefix}.name is required`)
    return null
  }
  if (!server) {
    errors.push(`${prefix}.server is required`)
    return null
  }
  if (!isValidPort(item.port)) {
    errors.push(`${prefix}.port must be an integer between 1 and 65535`)
    return null
  }
  if (typeof type !== 'string' || !(VALID_PROTOCOLS as readonly string[]).includes(type)) {
    errors.push(`${prefix}.type must be one of: ${VALID_PROTOCOLS.join(', ')}`)
    return null
  }

  const enabled = asBoolean(item.enabled, true)
  const udp = typeof item.udp === 'boolean' ? item.udp : undefined

  switch (type as ProxyProtocol) {
    case 'vless': {
      const uuid = asOptionalString(item.uuid)
      if (!uuid) {
        errors.push(`${prefix}.uuid is required for vless`)
        return null
      }
      const node: VlessNode = {
        id,
        name,
        type: 'vless',
        server,
        port: item.port,
        enabled,
        uuid,
        network: normalizeNetwork(item.network),
        tls: asBoolean(item.tls, false),
      }
      if (udp !== undefined) node.udp = udp
      const flow = asOptionalString(item.flow)
      if (flow) node.flow = flow
      const servername = asOptionalString(item.servername)
      if (servername) node.servername = servername
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const pk = asOptionalString(item.realityPublicKey)
      if (pk) node.realityPublicKey = pk
      const sid = asOptionalString(item.realityShortId)
      if (sid) node.realityShortId = sid
      const wsPath = asOptionalString(item.wsPath)
      if (wsPath) node.wsPath = wsPath
      const wsHost = asOptionalString(item.wsHost)
      if (wsHost) node.wsHost = wsHost
      const grpcServiceName = asOptionalString(item.grpcServiceName)
      if (grpcServiceName) node.grpcServiceName = grpcServiceName
      const huPath = asOptionalString(item.httpUpgradePath)
      if (huPath) node.httpUpgradePath = huPath
      const huHost = asOptionalString(item.httpUpgradeHost)
      if (huHost) node.httpUpgradeHost = huHost
      const pe = asOptionalString(item.packetEncoding)
      if (pe) node.packetEncoding = pe
      return node
    }

    case 'ss': {
      const cipher = asOptionalString(item.cipher)
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (!cipher) {
        errors.push(`${prefix}.cipher is required for ss`)
        return null
      }
      if (!password) {
        errors.push(`${prefix}.password is required for ss`)
        return null
      }
      const node: ShadowsocksNode = {
        id,
        name,
        type: 'ss',
        server,
        port: item.port,
        enabled,
        cipher,
        password,
      }
      if (udp !== undefined) node.udp = udp
      const plugin = asOptionalString(item.plugin)
      if (plugin) node.plugin = plugin
      const pluginOpts = asOptionalString(item.pluginOpts)
      if (pluginOpts) node.pluginOpts = pluginOpts
      return node
    }

    case 'trojan': {
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (!password) {
        errors.push(`${prefix}.password is required for trojan`)
        return null
      }
      const rawNet = normalizeNetwork(item.network)
      const network: TrojanNode['network'] = rawNet === 'httpupgrade' ? 'tcp' : rawNet
      const node: TrojanNode = {
        id,
        name,
        type: 'trojan',
        server,
        port: item.port,
        enabled,
        password,
        network,
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const wsPath = asOptionalString(item.wsPath)
      if (wsPath) node.wsPath = wsPath
      const wsHost = asOptionalString(item.wsHost)
      if (wsHost) node.wsHost = wsHost
      const grpcServiceName = asOptionalString(item.grpcServiceName)
      if (grpcServiceName) node.grpcServiceName = grpcServiceName
      return node
    }

    case 'vmess': {
      const uuid = asOptionalString(item.uuid)
      if (!uuid) {
        errors.push(`${prefix}.uuid is required for vmess`)
        return null
      }
      const alterId =
        typeof item.alterId === 'number' && Number.isInteger(item.alterId) && item.alterId >= 0
          ? item.alterId
          : 0
      const cipher = asOptionalString(item.cipher) ?? 'auto'
      const node: VmessNode = {
        id,
        name,
        type: 'vmess',
        server,
        port: item.port,
        enabled,
        uuid,
        alterId,
        cipher,
        network: normalizeNetwork(item.network),
        tls: asBoolean(item.tls, false),
      }
      if (udp !== undefined) node.udp = udp
      const servername = asOptionalString(item.servername)
      if (servername) node.servername = servername
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const wsPath = asOptionalString(item.wsPath)
      if (wsPath) node.wsPath = wsPath
      const wsHost = asOptionalString(item.wsHost)
      if (wsHost) node.wsHost = wsHost
      const grpcServiceName = asOptionalString(item.grpcServiceName)
      if (grpcServiceName) node.grpcServiceName = grpcServiceName
      const huPath = asOptionalString(item.httpUpgradePath)
      if (huPath) node.httpUpgradePath = huPath
      const huHost = asOptionalString(item.httpUpgradeHost)
      if (huHost) node.httpUpgradeHost = huHost
      return node
    }

    case 'hysteria2': {
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (!password) {
        errors.push(`${prefix}.password is required for hysteria2`)
        return null
      }
      const node: Hysteria2Node = {
        id,
        name,
        type: 'hysteria2',
        server,
        port: item.port,
        enabled,
        password,
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const obfs = asOptionalString(item.obfs)
      if (obfs) node.obfs = obfs
      const obfsPassword = asOptionalString(item.obfsPassword)
      if (obfsPassword) node.obfsPassword = obfsPassword
      const up = asOptionalString(item.up)
      if (up) node.up = up
      const down = asOptionalString(item.down)
      if (down) node.down = down
      const ports = asOptionalString(item.ports)
      if (ports) node.ports = ports
      return node
    }

    case 'tuic': {
      const uuid = asOptionalString(item.uuid)
      const password = typeof item.password === 'string' ? item.password : ''
      if (!uuid) {
        errors.push(`${prefix}.uuid is required for tuic`)
        return null
      }
      const node: TuicNode = {
        id,
        name,
        type: 'tuic',
        server,
        port: item.port,
        enabled,
        uuid,
        password,
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const cc = asOptionalString(item.congestionController)
      if (cc) node.congestionController = cc
      const mode = asOptionalString(item.udpRelayMode)
      if (mode) node.udpRelayMode = mode
      if (typeof item.reduceRtt === 'boolean') node.reduceRtt = item.reduceRtt
      return node
    }
  }
}

export const validateSubscriptionConfig = (
  input: unknown,
): { ok: true; data: SubscriptionConfig } | { ok: false; errors: string[] } => {
  if (!isRecord(input)) {
    return { ok: false, errors: ['Config must be a JSON object'] }
  }

  const errors: string[] = []
  const settings = validateSettings(input.settings, errors)
  const dns = validateDns(input.dns, errors)
  const singbox = validateSingboxSettings(input.singbox, errors)
  const rulePresets = validateRulePresets(input.rulePresets, errors)
  const customRules = validateCustomRules(input.customRules, errors)

  const nodes: ProxyNode[] = []
  if (input.nodes !== undefined) {
    if (!Array.isArray(input.nodes)) {
      errors.push('nodes must be an array')
    } else {
      input.nodes.forEach((rawNode, idx) => {
        const validated = validateNode(rawNode, idx, errors)
        if (validated) nodes.push(validated)
      })
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      settings,
      dns,
      singbox,
      rulePresets,
      customRules,
      nodes,
    },
  }
}
