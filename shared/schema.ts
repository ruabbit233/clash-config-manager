import {
  DEFAULT_RULESET_MIRROR,
  DEFAULT_SINGBOX_MIRROR,
  IP_RULE_TYPES,
  VALID_NETWORKS,
  VALID_PROTOCOLS,
  VALID_RULE_ACTIONS,
  VALID_RULE_MODES,
  VALID_RULE_SCOPES,
  VALID_RULE_TYPES,
} from './constants'
import type {
  AnytlsNode,
  BasicProxySettings,
  CustomRule,
  CustomRuleType,
  DnsPolicyEntry,
  DnsSettings,
  HttpProxyNode,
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
  Socks5Node,
  SubscriptionConfig,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
  WireguardNode,
} from './types'

export * from './constants'
export * from './ruleValidation'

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
    realityX25519Mlkem768: false,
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

  return {
    mixedPort,
    allowLan: asBoolean(raw.allowLan, defaults.allowLan),
    mode,
    proxyGroupName: asOptionalString(raw.proxyGroupName) ?? defaults.proxyGroupName,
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

  return {
    enable: asBoolean(raw.enable, defaults.enable),
    ipv6: asBoolean(raw.ipv6, defaults.ipv6),
    enhancedMode,
    defaultNameserver:
      raw.defaultNameserver !== undefined
        ? asStringArray(raw.defaultNameserver, defaults.defaultNameserver)
        : [...defaults.defaultNameserver],
    nameserver:
      raw.nameserver !== undefined
        ? asStringArray(raw.nameserver, defaults.nameserver)
        : [...defaults.nameserver],
    extraFakeIpFilter:
      raw.extraFakeIpFilter !== undefined
        ? asStringArray(raw.extraFakeIpFilter, [])
        : [...defaults.extraFakeIpFilter],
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
    realityX25519Mlkem768: asBoolean(
      raw.realityX25519Mlkem768,
      Boolean(defaults.realityX25519Mlkem768),
    ),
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
      action: item.action as RuleAction,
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

const normalizeNetwork = (value: unknown): TransportNetwork =>
  typeof value === 'string' && (VALID_NETWORKS as readonly string[]).includes(value)
    ? (value as TransportNetwork)
    : 'tcp'

const asPositiveInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined

const asNonNegativeInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined

const asReservedBytes = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const nums: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
      return undefined
    }
    nums.push(item)
  }
  return nums
}

const copyOptionalTransport = (
  target: {
    wsPath?: string
    wsHost?: string
    grpcServiceName?: string
    httpUpgradePath?: string
    httpUpgradeHost?: string
    xhttpPath?: string
    xhttpHost?: string
    xhttpMode?: string
    xhttpExtra?: string
    h2Path?: string
    h2Host?: string
  },
  raw: Record<string, unknown>,
) => {
  const wsPath = asOptionalString(raw.wsPath)
  if (wsPath) target.wsPath = wsPath
  const wsHost = asOptionalString(raw.wsHost)
  if (wsHost) target.wsHost = wsHost
  const grpcServiceName = asOptionalString(raw.grpcServiceName)
  if (grpcServiceName) target.grpcServiceName = grpcServiceName
  const huPath = asOptionalString(raw.httpUpgradePath)
  if (huPath) target.httpUpgradePath = huPath
  const huHost = asOptionalString(raw.httpUpgradeHost)
  if (huHost) target.httpUpgradeHost = huHost
  const xhttpPath = asOptionalString(raw.xhttpPath)
  if (xhttpPath) target.xhttpPath = xhttpPath
  const xhttpHost = asOptionalString(raw.xhttpHost)
  if (xhttpHost) target.xhttpHost = xhttpHost
  const xhttpMode = asOptionalString(raw.xhttpMode)
  if (xhttpMode) target.xhttpMode = xhttpMode
  const xhttpExtra = asOptionalString(raw.xhttpExtra)
  if (xhttpExtra) target.xhttpExtra = xhttpExtra
  const h2Path = asOptionalString(raw.h2Path)
  if (h2Path) target.h2Path = h2Path
  const h2Host = asOptionalString(raw.h2Host)
  if (h2Host) target.h2Host = h2Host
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
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const pk = asOptionalString(item.realityPublicKey)
      if (pk) node.realityPublicKey = pk
      const sid = asOptionalString(item.realityShortId)
      if (sid) node.realityShortId = sid
      if (typeof item.supportX25519Mlkem768 === 'boolean') {
        node.supportX25519Mlkem768 = item.supportX25519Mlkem768
      }
      const encryption = asOptionalString(item.encryption)
      if (encryption && encryption.toLowerCase() !== 'none') {
        node.encryption = encryption
      }
      copyOptionalTransport(node, item)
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
      const node: TrojanNode = {
        id,
        name,
        type: 'trojan',
        server,
        port: item.port,
        enabled,
        password,
        network: normalizeNetwork(item.network),
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      copyOptionalTransport(node, item)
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
      const node: VmessNode = {
        id,
        name,
        type: 'vmess',
        server,
        port: item.port,
        enabled,
        uuid,
        alterId,
        cipher: asOptionalString(item.cipher) ?? 'auto',
        network: normalizeNetwork(item.network),
        tls: asBoolean(item.tls, false),
      }
      if (udp !== undefined) node.udp = udp
      const servername = asOptionalString(item.servername)
      if (servername) node.servername = servername
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      copyOptionalTransport(node, item)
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
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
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
      const hopInterval = asPositiveInt(item.hopInterval)
      if (hopInterval !== undefined) node.hopInterval = hopInterval
      return node
    }

    case 'tuic': {
      const uuid = asOptionalString(item.uuid)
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
        password: typeof item.password === 'string' ? item.password : '',
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const cc = asOptionalString(item.congestionController)
      if (cc) node.congestionController = cc
      const mode = asOptionalString(item.udpRelayMode)
      if (mode) node.udpRelayMode = mode
      if (typeof item.reduceRtt === 'boolean') node.reduceRtt = item.reduceRtt
      return node
    }

    case 'anytls': {
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (!password) {
        errors.push(`${prefix}.password is required for anytls`)
        return null
      }
      const node: AnytlsNode = {
        id,
        name,
        type: 'anytls',
        server,
        port: item.port,
        enabled,
        password,
      }
      if (udp !== undefined) node.udp = udp
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      const fp = asOptionalString(item.clientFingerprint)
      if (fp) node.clientFingerprint = fp
      const alpn = asOptionalStringArray(item.alpn)
      if (alpn) node.alpn = alpn
      const idleCheck = asPositiveInt(item.idleSessionCheckInterval)
      if (idleCheck !== undefined) node.idleSessionCheckInterval = idleCheck
      const idleTimeout = asPositiveInt(item.idleSessionTimeout)
      if (idleTimeout !== undefined) node.idleSessionTimeout = idleTimeout
      const minIdle = asNonNegativeInt(item.minIdleSession)
      if (minIdle !== undefined) node.minIdleSession = minIdle
      return node
    }

    case 'wireguard': {
      const privateKey = asOptionalString(item.privateKey)
      const publicKey = asOptionalString(item.publicKey)
      const ip = asOptionalString(item.ip)
      if (!privateKey) {
        errors.push(`${prefix}.privateKey is required for wireguard`)
        return null
      }
      if (!publicKey) {
        errors.push(`${prefix}.publicKey is required for wireguard`)
        return null
      }
      if (!ip) {
        errors.push(`${prefix}.ip is required for wireguard`)
        return null
      }
      const node: WireguardNode = {
        id,
        name,
        type: 'wireguard',
        server,
        port: item.port,
        enabled,
        privateKey,
        publicKey,
        ip,
      }
      if (udp !== undefined) node.udp = udp
      const ipv6 = asOptionalString(item.ipv6)
      if (ipv6) node.ipv6 = ipv6
      const psk = asOptionalString(item.preSharedKey)
      if (psk) node.preSharedKey = psk
      const reserved = asReservedBytes(item.reserved)
      if (reserved) node.reserved = reserved
      if (
        typeof item.mtu === 'number' &&
        Number.isInteger(item.mtu) &&
        item.mtu >= 576 &&
        item.mtu <= 65535
      ) {
        node.mtu = item.mtu
      }
      return node
    }

    case 'socks5': {
      const node: Socks5Node = {
        id,
        name,
        type: 'socks5',
        server,
        port: item.port,
        enabled,
      }
      if (udp !== undefined) node.udp = udp
      const username = asOptionalString(item.username)
      if (username) node.username = username
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (password) node.password = password
      if (typeof item.tls === 'boolean') node.tls = item.tls
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
      return node
    }

    case 'http': {
      const node: HttpProxyNode = {
        id,
        name,
        type: 'http',
        server,
        port: item.port,
        enabled,
      }
      if (udp !== undefined) node.udp = udp
      const username = asOptionalString(item.username)
      if (username) node.username = username
      const password =
        typeof item.password === 'string' && item.password.length > 0 ? item.password : undefined
      if (password) node.password = password
      if (typeof item.tls === 'boolean') node.tls = item.tls
      const sni = asOptionalString(item.sni)
      if (sni) node.sni = sni
      if (typeof item.skipCertVerify === 'boolean') node.skipCertVerify = item.skipCertVerify
      const certFp = asOptionalString(item.fingerprint)
      if (certFp) node.fingerprint = certFp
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

export const parseStoredConfig = (raw: string): SubscriptionConfig => {
  const trimmed = raw.trim()
  if (!trimmed) return createDefaultSubscriptionConfig()
  try {
    const parsed: unknown = JSON.parse(trimmed)
    const validated = validateSubscriptionConfig(parsed)
    if (validated.ok) return validated.data
  } catch {
    // Fall back to default structured config when stored bytes are not valid JSON.
  }
  return createDefaultSubscriptionConfig()
}
