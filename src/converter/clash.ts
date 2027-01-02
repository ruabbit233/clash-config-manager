import { stringify as stringifyYaml } from 'yaml'
import {
  AI_PROXY_DOMAINS,
  BUILTIN_FAKE_IP_FILTER,
  DEFAULT_RULESET_MIRROR,
  IP_RULE_TYPES,
} from '@shared/schema'
import type { ProxyNode, SubscriptionConfig, TrojanNode, VlessNode, VmessNode } from '../types'
import { dedupeNodeNames } from './shared'

const AUTO_GROUP_NAME = '自动选择'
const FALLBACK_GROUP_NAME = '故障转移'
const TEST_URL = 'http://www.gstatic.com/generate_204'

const extractWsEarlyData = (rawPath?: string): { path?: string; maxEarlyData?: number } => {
  if (!rawPath) return {}
  const match = /^([^?]*)\?(.*)$/.exec(rawPath)
  if (!match) return { path: rawPath }
  const basePath = match[1] || '/'
  const queryParts = match[2].split('&').filter((part) => part.length > 0)
  let maxEarlyData: number | undefined
  const kept: string[] = []
  for (const part of queryParts) {
    const edMatch = /^ed=(\d+)$/i.exec(part)
    if (edMatch) {
      const parsed = Number.parseInt(edMatch[1], 10)
      if (Number.isInteger(parsed) && parsed > 0) maxEarlyData = parsed
      continue
    }
    kept.push(part)
  }
  const path = kept.length > 0 ? `${basePath}?${kept.join('&')}` : basePath
  return { path, ...(maxEarlyData !== undefined ? { maxEarlyData } : {}) }
}

const applyClashTransport = (
  out: Record<string, unknown>,
  node: VlessNode | TrojanNode | VmessNode,
) => {
  if (node.network === 'httpupgrade') {
    out.network = 'ws'
    const wsOpts: Record<string, unknown> = { 'v2ray-http-upgrade': true }
    if (node.httpUpgradePath) wsOpts.path = node.httpUpgradePath
    if (node.httpUpgradeHost) wsOpts.headers = { Host: node.httpUpgradeHost }
    out['ws-opts'] = wsOpts
    return
  }

  out.network = node.network

  if (node.network === 'ws') {
    const wsOpts: Record<string, unknown> = {}
    const { path, maxEarlyData } = extractWsEarlyData(node.wsPath)
    if (path) wsOpts.path = path
    if (node.wsHost) wsOpts.headers = { Host: node.wsHost }
    if (maxEarlyData !== undefined) {
      wsOpts['max-early-data'] = maxEarlyData
      wsOpts['early-data-header-name'] = 'Sec-WebSocket-Protocol'
    }
    if (Object.keys(wsOpts).length > 0) out['ws-opts'] = wsOpts
  } else if (node.network === 'grpc') {
    out['grpc-opts'] = { 'grpc-service-name': node.grpcServiceName ?? '' }
  } else if (node.network === 'xhttp') {
    const xhttpOpts: Record<string, unknown> = {}
    if (node.xhttpPath) xhttpOpts.path = node.xhttpPath
    if (node.xhttpHost) xhttpOpts.host = node.xhttpHost
    if (node.xhttpMode) xhttpOpts.mode = node.xhttpMode
    if (node.xhttpExtra) {
      try {
        const extraParsed: unknown = JSON.parse(node.xhttpExtra)
        if (extraParsed && typeof extraParsed === 'object' && !Array.isArray(extraParsed)) {
          Object.assign(xhttpOpts, extraParsed)
        }
      } catch {
        // Ignore malformed extra JSON rather than failing entire subscription render.
      }
    }
    if (Object.keys(xhttpOpts).length > 0) {
      out['xhttp-opts'] = xhttpOpts
    }
  } else if (node.network === 'h2') {
    const h2Opts: Record<string, unknown> = {}
    if (node.h2Path) h2Opts.path = node.h2Path
    if (node.h2Host) {
      const hosts = node.h2Host
        .split(',')
        .map((h) => h.trim())
        .filter((h) => h.length > 0)
      if (hosts.length > 0) h2Opts.host = hosts
    }
    if (Object.keys(h2Opts).length > 0) {
      out['h2-opts'] = h2Opts
    }
  }
}

const translateClashSsPlugin = (
  plugin: string,
  pluginOpts?: string,
): { plugin: string; opts?: Record<string, string | boolean> } => {
  const lower = plugin.trim().toLowerCase()
  const isObfs = lower === 'obfs' || lower === 'obfs-local' || lower === 'simple-obfs'
  const isV2rayPlugin = lower === 'v2ray-plugin'
  const outPlugin = isObfs ? 'obfs' : plugin.trim()

  if (!pluginOpts) return { plugin: outPlugin }

  const opts: Record<string, string | boolean> = {}
  for (const segment of pluginOpts.split(';')) {
    const trimmed = segment.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) {
      const rawKey = trimmed.slice(0, eq).trim()
      const rawVal = trimmed.slice(eq + 1).trim()
      const keyLower = rawKey.toLowerCase()
      if (isObfs) {
        if (keyLower === 'obfs' || keyLower === 'mode') opts.mode = rawVal
        else if (keyLower === 'obfs-host' || keyLower === 'host') opts.host = rawVal
        else opts[rawKey] = rawVal
      } else if (isV2rayPlugin && (keyLower === 'tls' || keyLower === 'mux')) {
        const valLower = rawVal.toLowerCase()
        if (valLower === 'true' || valLower === '1') opts[keyLower] = true
        else if (valLower === 'false' || valLower === '0') opts[keyLower] = false
        else opts[keyLower] = rawVal
      } else {
        opts[rawKey] = rawVal
      }
    } else {
      opts[trimmed] = true
    }
  }
  return Object.keys(opts).length > 0 ? { plugin: outPlugin, opts } : { plugin: outPlugin }
}

const serializeClashProxy = (
  name: string,
  node: ProxyNode,
  globalRealityPq: boolean,
): Record<string, unknown> => {
  const out: Record<string, unknown> = {
    name,
    type: node.type,
    server: node.server,
    port: node.port,
  }
  if (node.type !== 'http') {
    out.udp = node.udp ?? true
  }

  switch (node.type) {
    case 'vless': {
      const useTls = node.tls || Boolean(node.realityPublicKey)
      out.uuid = node.uuid
      out.tls = useTls
      if (node.network === 'tcp' && node.flow) out.flow = node.flow
      if (node.servername) out.servername = node.servername
      if (useTls) {
        out['skip-cert-verify'] = Boolean(node.skipCertVerify)
        if (node.fingerprint) out.fingerprint = node.fingerprint
      }
      if (node.clientFingerprint) out['client-fingerprint'] = node.clientFingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      if (node.encryption && node.encryption.toLowerCase() !== 'none') {
        out.encryption = node.encryption
      }
      if (node.realityPublicKey) {
        const reality: Record<string, string | boolean> = { 'public-key': node.realityPublicKey }
        if (node.realityShortId) reality['short-id'] = node.realityShortId
        if (
          node.supportX25519Mlkem768 === true ||
          (globalRealityPq && node.supportX25519Mlkem768 !== false)
        ) {
          reality['support-x25519mlkem768'] = true
        }
        out['reality-opts'] = reality
      }
      applyClashTransport(out, node)
      if (node.packetEncoding) out['packet-encoding'] = node.packetEncoding
      return out
    }

    case 'ss': {
      out.cipher = node.cipher
      out.password = node.password
      if (node.plugin) {
        const translated = translateClashSsPlugin(node.plugin, node.pluginOpts)
        out.plugin = translated.plugin
        if (translated.opts) out['plugin-opts'] = translated.opts
      }
      return out
    }

    case 'trojan': {
      out.password = node.password
      if (node.sni) out.sni = node.sni
      out['skip-cert-verify'] = Boolean(node.skipCertVerify)
      if (node.fingerprint) out.fingerprint = node.fingerprint
      if (node.clientFingerprint) out['client-fingerprint'] = node.clientFingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      applyClashTransport(out, node)
      return out
    }

    case 'vmess': {
      out.uuid = node.uuid
      out.alterId = node.alterId
      out.cipher = node.cipher
      out.tls = node.tls
      if (node.servername) out.servername = node.servername
      if (node.tls) {
        out['skip-cert-verify'] = Boolean(node.skipCertVerify)
        if (node.fingerprint) out.fingerprint = node.fingerprint
      }
      if (node.clientFingerprint) out['client-fingerprint'] = node.clientFingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      applyClashTransport(out, node)
      return out
    }

    case 'hysteria2': {
      out.password = node.password
      if (node.sni) out.sni = node.sni
      out['skip-cert-verify'] = Boolean(node.skipCertVerify)
      if (node.fingerprint) out.fingerprint = node.fingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      if (node.obfs) out.obfs = node.obfs
      if (node.obfsPassword) out['obfs-password'] = node.obfsPassword
      if (node.up) out.up = node.up
      if (node.down) out.down = node.down
      if (node.ports) out.ports = node.ports.replace(/:/g, '-')
      if (node.hopInterval !== undefined) out['hop-interval'] = node.hopInterval
      return out
    }

    case 'tuic': {
      out.uuid = node.uuid
      out.password = node.password
      if (node.sni) out.sni = node.sni
      out['skip-cert-verify'] = Boolean(node.skipCertVerify)
      if (node.fingerprint) out.fingerprint = node.fingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      if (node.congestionController) out['congestion-controller'] = node.congestionController
      if (node.udpRelayMode) out['udp-relay-mode'] = node.udpRelayMode
      if (node.reduceRtt !== undefined) out['reduce-rtt'] = node.reduceRtt
      return out
    }

    case 'anytls': {
      out.password = node.password
      if (node.sni) out.sni = node.sni
      out['skip-cert-verify'] = Boolean(node.skipCertVerify)
      if (node.fingerprint) out.fingerprint = node.fingerprint
      if (node.clientFingerprint) out['client-fingerprint'] = node.clientFingerprint
      if (node.alpn?.length) out.alpn = [...node.alpn]
      if (node.idleSessionCheckInterval !== undefined) {
        out['idle-session-check-interval'] = node.idleSessionCheckInterval
      }
      if (node.idleSessionTimeout !== undefined) {
        out['idle-session-timeout'] = node.idleSessionTimeout
      }
      if (node.minIdleSession !== undefined) out['min-idle-session'] = node.minIdleSession
      return out
    }

    case 'wireguard': {
      out.ip = node.ip
      if (node.ipv6) out.ipv6 = node.ipv6
      out['private-key'] = node.privateKey
      out['public-key'] = node.publicKey
      if (node.preSharedKey) out['pre-shared-key'] = node.preSharedKey
      if (node.reserved?.length) out.reserved = [...node.reserved]
      if (node.mtu !== undefined) out.mtu = node.mtu
      out.udp = true
      return out
    }

    case 'socks5': {
      if (node.username) out.username = node.username
      if (node.password) out.password = node.password
      if (node.tls) {
        out.tls = true
        out['skip-cert-verify'] = Boolean(node.skipCertVerify)
        if (node.fingerprint) out.fingerprint = node.fingerprint
      }
      return out
    }

    case 'http': {
      if (node.username) out.username = node.username
      if (node.password) out.password = node.password
      if (node.tls) {
        out.tls = true
        if (node.sni) out.sni = node.sni
        out['skip-cert-verify'] = Boolean(node.skipCertVerify)
        if (node.fingerprint) out.fingerprint = node.fingerprint
      }
      return out
    }
  }
}

interface RuleProviderSpec {
  key: string
  behavior: 'domain' | 'ipcidr' | 'classical'
  file: string
}

const PROVIDER_SPECS: Record<string, RuleProviderSpec> = {
  private: { key: 'private', behavior: 'domain', file: 'private.txt' },
  reject: { key: 'reject', behavior: 'domain', file: 'reject.txt' },
  applications: { key: 'applications', behavior: 'classical', file: 'applications.txt' },
  icloud: { key: 'icloud', behavior: 'domain', file: 'icloud.txt' },
  apple: { key: 'apple', behavior: 'domain', file: 'apple.txt' },
  direct: { key: 'direct', behavior: 'domain', file: 'direct.txt' },
  proxy: { key: 'proxy', behavior: 'domain', file: 'proxy.txt' },
  tldNotCn: { key: 'tld-not-cn', behavior: 'domain', file: 'tld-not-cn.txt' },
  lancidr: { key: 'lancidr', behavior: 'ipcidr', file: 'lancidr.txt' },
  telegramcidr: { key: 'telegramcidr', behavior: 'ipcidr', file: 'telegramcidr.txt' },
  cncidr: { key: 'cncidr', behavior: 'ipcidr', file: 'cncidr.txt' },
}

const makeProvider = (spec: RuleProviderSpec, mirrorBase: string): Record<string, unknown> => ({
  type: 'http',
  behavior: spec.behavior,
  url: `${mirrorBase}/${spec.file}`,
  path: `./ruleset/${spec.key}.yaml`,
  interval: 86400,
})

const dedupeStrings = (items: readonly string[]): string[] => {
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

export const renderClashYaml = (config: SubscriptionConfig): string => {
  const groupName = config.settings.proxyGroupName.trim() || 'PROXY'
  const enabledNodes = config.nodes.filter((node) => node.enabled !== false)
  const namedNodes = dedupeNodeNames(enabledNodes)
  const nodeNames = namedNodes.map((entry) => entry.name)

  const doc: Record<string, unknown> = {
    'mixed-port': config.settings.mixedPort,
    'allow-lan': config.settings.allowLan,
    'bind-address': '*',
    mode: config.settings.mode,
    'log-level': 'info',
    'external-controller': '127.0.0.1:9090',
  }

  if (config.dns.enable) {
    const fakeIpFilter = dedupeStrings([
      ...BUILTIN_FAKE_IP_FILTER,
      ...config.dns.extraFakeIpFilter.filter((item) => !item.toLowerCase().startsWith('rule-set:')),
    ])
    const dns: Record<string, unknown> = {
      enable: true,
      ipv6: config.dns.ipv6,
      'enhanced-mode': config.dns.enhancedMode,
      'fake-ip-range': '198.18.0.1/16',
      'fake-ip-filter': fakeIpFilter,
      'default-nameserver':
        config.dns.defaultNameserver.length > 0
          ? config.dns.defaultNameserver
          : ['119.29.29.29', '223.5.5.5'],
      nameserver:
        config.dns.nameserver.length > 0
          ? config.dns.nameserver
          : ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
    }
    const policyMap: Record<string, string> = {}
    for (const entry of config.dns.nameserverPolicy) {
      const domain = entry.domain.trim()
      const server = entry.server.trim()
      if (!domain || !server || server.toLowerCase() === 'system') continue
      policyMap[domain] = server
    }
    if (Object.keys(policyMap).length > 0) {
      dns['nameserver-policy'] = policyMap
    }
    doc.dns = dns
  }

  const globalRealityPq = Boolean(config.rulePresets.realityX25519Mlkem768)
  doc.proxies = namedNodes.map(({ name, node }) => serializeClashProxy(name, node, globalRealityPq))

  const mainGroupProxies: string[] = []
  const extraGroups: Array<Record<string, unknown>> = []
  if (nodeNames.length > 0) {
    if (config.settings.enableAutoSelect) {
      mainGroupProxies.push(AUTO_GROUP_NAME)
      extraGroups.push({
        name: AUTO_GROUP_NAME,
        type: 'url-test',
        proxies: nodeNames,
        url: TEST_URL,
        interval: 300,
        tolerance: 50,
      })
    }
    if (config.settings.enableFallback) {
      mainGroupProxies.push(FALLBACK_GROUP_NAME)
      extraGroups.push({
        name: FALLBACK_GROUP_NAME,
        type: 'fallback',
        proxies: nodeNames,
        url: TEST_URL,
        interval: 300,
      })
    }
    mainGroupProxies.push(...nodeNames)
  } else {
    mainGroupProxies.push('DIRECT')
  }

  doc['proxy-groups'] = [
    { name: groupName, type: 'select', proxies: mainGroupProxies },
    ...extraGroups,
  ]

  const rules: string[] = []
  for (const rule of config.customRules) {
    if (!rule.enabled) continue
    if (rule.scope === 'singbox' || rule.type === 'PROTOCOL') continue
    const action = rule.action === 'PROXY' ? groupName : rule.action
    const suffix = rule.noResolve && IP_RULE_TYPES.includes(rule.type) ? ',no-resolve' : ''
    rules.push(`${rule.type},${rule.value},${action}${suffix}`)
  }

  const presets = config.rulePresets
  const mirrorBase = (presets.ruleSetMirror?.trim() || DEFAULT_RULESET_MIRROR).replace(/\/+$/, '')

  const pushAiRules = () => {
    if (!presets.aiProxy) return
    for (const domain of AI_PROXY_DOMAINS) {
      rules.push(`DOMAIN-SUFFIX,${domain},${groupName}`)
    }
  }

  if (presets.mode === 'remote-yaml') {
    const providers: Record<string, unknown> = {}
    const addProvider = (spec: RuleProviderSpec) => {
      providers[spec.key] = makeProvider(spec, mirrorBase)
    }

    if (presets.privateDirect) {
      addProvider(PROVIDER_SPECS.private)
      rules.push(`RULE-SET,${PROVIDER_SPECS.private.key},DIRECT`)
    }
    if (presets.rejectAds) {
      addProvider(PROVIDER_SPECS.reject)
      rules.push(`RULE-SET,${PROVIDER_SPECS.reject.key},REJECT`)
    }
    pushAiRules()
    if (presets.applicationsDirect) {
      addProvider(PROVIDER_SPECS.applications)
      rules.push(`RULE-SET,${PROVIDER_SPECS.applications.key},DIRECT`)
    }
    if (presets.appleDirect) {
      addProvider(PROVIDER_SPECS.icloud)
      addProvider(PROVIDER_SPECS.apple)
      rules.push(`RULE-SET,${PROVIDER_SPECS.icloud.key},DIRECT`)
      rules.push(`RULE-SET,${PROVIDER_SPECS.apple.key},DIRECT`)
    }
    if (presets.cnDirect) {
      addProvider(PROVIDER_SPECS.direct)
      rules.push(`RULE-SET,${PROVIDER_SPECS.direct.key},DIRECT`)
    }
    if (presets.proxyDomains) {
      addProvider(PROVIDER_SPECS.proxy)
      addProvider(PROVIDER_SPECS.tldNotCn)
      rules.push(`RULE-SET,${PROVIDER_SPECS.proxy.key},${groupName}`)
      rules.push(`RULE-SET,${PROVIDER_SPECS.tldNotCn.key},${groupName}`)
    }
    if (presets.privateDirect) {
      addProvider(PROVIDER_SPECS.lancidr)
      rules.push(`RULE-SET,${PROVIDER_SPECS.lancidr.key},DIRECT,no-resolve`)
    }
    if (presets.telegramProxy) {
      addProvider(PROVIDER_SPECS.telegramcidr)
      rules.push(`RULE-SET,${PROVIDER_SPECS.telegramcidr.key},${groupName},no-resolve`)
    }
    if (presets.cnIpDirect) {
      addProvider(PROVIDER_SPECS.cncidr)
      rules.push(`RULE-SET,${PROVIDER_SPECS.cncidr.key},DIRECT`)
    }

    if (Object.keys(providers).length > 0) {
      doc['rule-providers'] = providers
    }
  } else {
    // inline-offline: zero external rule-set dependencies
    if (presets.privateDirect) {
      rules.push(
        'DOMAIN-SUFFIX,local,DIRECT',
        'DOMAIN-SUFFIX,lan,DIRECT',
        'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
        'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
        'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve',
        'IP-CIDR,224.0.0.0/4,DIRECT,no-resolve',
        'IP-CIDR6,fe80::/10,DIRECT,no-resolve',
      )
    }
    pushAiRules()
    if (presets.cnDirect) {
      rules.push('DOMAIN-SUFFIX,cn,DIRECT')
    }
  }

  if (presets.cnIpDirect) {
    rules.push('GEOIP,CN,DIRECT')
  }
  rules.push(`MATCH,${groupName}`)

  doc.rules = rules

  return stringifyYaml(doc, { lineWidth: 0 })
}
