import { AI_PROXY_DOMAINS, DEFAULT_SINGBOX_MIRROR } from '@shared/schema'
import type { CustomRule, ProxyNode, SubscriptionConfig, WireguardNode } from '../types'
import { dedupeNodeNames } from './shared'

const AUTO_GROUP_TAG = '自动选择'
const DIRECT_TAG = 'direct'
const BOOTSTRAP_DNS_TAG = 'bootstrap-dns'
const CN_DNS_TAG = 'cn-dns'
const REMOTE_DNS_TAG = 'remote-dns'
const FAKEIP_DNS_TAG = 'fakeip-dns'
const TEST_URL = 'http://www.gstatic.com/generate_204'

const isIpLiteral = (host: string): boolean => {
  const clean = host.trim().replace(/^\[|\]$/g, '')
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) return true
  if (clean.includes(':')) return true
  return false
}

const ensureCidr = (addr: string, defaultPrefix: number): string => {
  const clean = addr.trim()
  return clean.includes('/') ? clean : `${clean}/${defaultPrefix}`
}

const parseBandwidthMbps = (raw?: string): number | undefined => {
  if (!raw) return undefined
  const match = /^\s*(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?/i.exec(raw)
  if (!match) return undefined
  const num = Number.parseFloat(match[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  const unit = (match[2] ?? 'mbps').toLowerCase()
  if (unit === 'gbps') return Math.round(num * 1000)
  if (unit === 'kbps') return Math.max(1, Math.round(num / 1000))
  return Math.round(num)
}

const parseServerPorts = (raw?: string): string[] | undefined => {
  if (!raw) return undefined
  const items = raw
    .split(',')
    .map((segment) => {
      const normalized = segment.trim().replace(/-/g, ':')
      if (!normalized) return ''
      return /^\d+$/.test(normalized) ? `${normalized}:${normalized}` : normalized
    })
    .filter((segment) => segment.length > 0)
  return items.length > 0 ? items : undefined
}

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

const translateSingboxSsPlugin = (
  plugin: string,
  pluginOpts?: string,
): { plugin: string; pluginOpts?: string } => {
  const lower = plugin.trim().toLowerCase()
  const isObfs = lower === 'obfs' || lower === 'obfs-local' || lower === 'simple-obfs'
  const outPlugin = isObfs ? 'obfs-local' : plugin.trim()
  if (!pluginOpts) return { plugin: outPlugin }

  if (!isObfs) return { plugin: outPlugin, pluginOpts }

  const mapped: string[] = []
  for (const segment of pluginOpts.split(';')) {
    const trimmed = segment.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) {
      const rawKey = trimmed.slice(0, eq).trim()
      const rawVal = trimmed.slice(eq + 1).trim()
      const keyLower = rawKey.toLowerCase()
      if (keyLower === 'mode' || keyLower === 'obfs') mapped.push(`obfs=${rawVal}`)
      else if (keyLower === 'host' || keyLower === 'obfs-host') mapped.push(`obfs-host=${rawVal}`)
      else mapped.push(`${rawKey}=${rawVal}`)
    } else {
      mapped.push(trimmed)
    }
  }
  return mapped.length > 0
    ? { plugin: outPlugin, pluginOpts: mapped.join(';') }
    : { plugin: outPlugin }
}

const mapUtlsFingerprint = (raw?: string): string | undefined => {
  if (!raw) return undefined
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return undefined
  return trimmed === 'random' ? 'randomized' : trimmed
}

const buildTlsBlock = (opts: {
  enabled: boolean
  serverName?: string
  insecure?: boolean
  alpn?: string[]
  fingerprint?: string
  realityPublicKey?: string
  realityShortId?: string
}): Record<string, unknown> => {
  const tls: Record<string, unknown> = { enabled: opts.enabled }
  if (opts.serverName) tls.server_name = opts.serverName
  if (opts.insecure) tls.insecure = true
  if (opts.alpn?.length) tls.alpn = [...opts.alpn]

  const fp = mapUtlsFingerprint(opts.fingerprint)
  if (fp) {
    tls.utls = { enabled: true, fingerprint: fp }
  }
  if (opts.realityPublicKey) {
    tls.reality = {
      enabled: true,
      public_key: opts.realityPublicKey,
      ...(opts.realityShortId ? { short_id: opts.realityShortId } : {}),
    }
  }
  return tls
}

const buildTransportBlock = (node: ProxyNode): Record<string, unknown> | undefined => {
  if (node.type !== 'vless' && node.type !== 'trojan' && node.type !== 'vmess') return undefined

  if (node.network === 'ws') {
    const transport: Record<string, unknown> = { type: 'ws' }
    const { path, maxEarlyData } = extractWsEarlyData(node.wsPath)
    if (path) transport.path = path
    if (node.wsHost) transport.headers = { Host: node.wsHost }
    if (maxEarlyData !== undefined) {
      transport.max_early_data = maxEarlyData
      transport.early_data_header_name = 'Sec-WebSocket-Protocol'
    }
    return transport
  }

  if (node.network === 'grpc') {
    const transport: Record<string, unknown> = { type: 'grpc' }
    if (node.grpcServiceName) transport.service_name = node.grpcServiceName
    return transport
  }

  if (node.network === 'httpupgrade') {
    const transport: Record<string, unknown> = { type: 'httpupgrade' }
    if (node.httpUpgradePath) transport.path = node.httpUpgradePath
    if (node.httpUpgradeHost) transport.host = node.httpUpgradeHost
    return transport
  }

  if (node.network === 'xhttp') {
    const transport: Record<string, unknown> = { type: 'xhttp' }
    if (node.xhttpPath) transport.path = node.xhttpPath
    if (node.xhttpHost) transport.host = node.xhttpHost
    if (node.xhttpMode) transport.mode = node.xhttpMode
    return transport
  }

  if (node.network === 'h2') {
    const transport: Record<string, unknown> = { type: 'http' }
    if (node.h2Path) transport.path = node.h2Path
    if (node.h2Host) {
      const hosts = node.h2Host
        .split(',')
        .map((h) => h.trim())
        .filter((h) => h.length > 0)
      if (hosts.length > 0) transport.host = hosts
    }
    return transport
  }

  return undefined
}

const serializeWireguardEndpoint = (tag: string, node: WireguardNode): Record<string, unknown> => {
  const address: string[] = [ensureCidr(node.ip, 32)]
  if (node.ipv6) address.push(ensureCidr(node.ipv6, 128))
  const peer: Record<string, unknown> = {
    address: node.server,
    port: node.port,
    public_key: node.publicKey,
    allowed_ips: ['0.0.0.0/0', '::/0'],
  }
  if (node.preSharedKey) peer.pre_shared_key = node.preSharedKey
  if (node.reserved?.length) peer.reserved = [...node.reserved]

  const endpoint: Record<string, unknown> = {
    type: 'wireguard',
    tag,
    address,
    private_key: node.privateKey,
    peers: [peer],
  }
  if (node.mtu !== undefined) endpoint.mtu = node.mtu
  return endpoint
}

const serializeSingboxOutbound = (
  tag: string,
  node: Exclude<ProxyNode, WireguardNode>,
): Record<string, unknown> => {
  switch (node.type) {
    case 'vless': {
      const out: Record<string, unknown> = {
        type: 'vless',
        tag,
        server: node.server,
        server_port: node.port,
        uuid: node.uuid,
      }
      if (node.network === 'tcp' && node.flow) out.flow = node.flow
      if (node.packetEncoding) {
        const peLower = node.packetEncoding.trim().toLowerCase()
        if (peLower === 'xudp' || peLower === 'packetaddr') {
          out.packet_encoding = peLower
        }
      }
      if (node.tls || node.realityPublicKey) {
        out.tls = buildTlsBlock({
          enabled: true,
          serverName: node.servername,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
          fingerprint: node.clientFingerprint ?? (node.realityPublicKey ? 'chrome' : undefined),
          realityPublicKey: node.realityPublicKey,
          realityShortId: node.realityShortId,
        })
      }
      const transport = buildTransportBlock(node)
      if (transport) out.transport = transport
      return out
    }

    case 'ss': {
      const out: Record<string, unknown> = {
        type: 'shadowsocks',
        tag,
        server: node.server,
        server_port: node.port,
        method: node.cipher,
        password: node.password,
      }
      if (node.udp === false) out.network = 'tcp'
      if (node.plugin) {
        const translated = translateSingboxSsPlugin(node.plugin, node.pluginOpts)
        out.plugin = translated.plugin
        if (translated.pluginOpts) out.plugin_opts = translated.pluginOpts
      }
      return out
    }

    case 'trojan': {
      const out: Record<string, unknown> = {
        type: 'trojan',
        tag,
        server: node.server,
        server_port: node.port,
        password: node.password,
        tls: buildTlsBlock({
          enabled: true,
          serverName: node.sni,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
          fingerprint: node.clientFingerprint,
        }),
      }
      const transport = buildTransportBlock(node)
      if (transport) out.transport = transport
      return out
    }

    case 'vmess': {
      const out: Record<string, unknown> = {
        type: 'vmess',
        tag,
        server: node.server,
        server_port: node.port,
        uuid: node.uuid,
        security: node.cipher || 'auto',
        alter_id: node.alterId,
      }
      if (node.tls) {
        out.tls = buildTlsBlock({
          enabled: true,
          serverName: node.servername,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
          fingerprint: node.clientFingerprint,
        })
      }
      const transport = buildTransportBlock(node)
      if (transport) out.transport = transport
      return out
    }

    case 'hysteria2': {
      const serverPorts = parseServerPorts(node.ports)
      const out: Record<string, unknown> = {
        type: 'hysteria2',
        tag,
        server: node.server,
        ...(serverPorts ? { server_ports: serverPorts } : { server_port: node.port }),
        password: node.password,
        tls: buildTlsBlock({
          enabled: true,
          serverName: node.sni,
          // sing-box 1.13 does not support certificate_sha256 (added in 1.15-alpha),
          // so pinSHA256 self-signed nodes fall back to insecure=true for compatibility.
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
        }),
      }
      if (serverPorts && node.hopInterval !== undefined) {
        out.hop_interval = `${node.hopInterval}s`
      }
      const upMbps = parseBandwidthMbps(node.up)
      const downMbps = parseBandwidthMbps(node.down)
      if (upMbps) out.up_mbps = upMbps
      if (downMbps) out.down_mbps = downMbps
      if (node.obfs && node.obfs !== 'none') {
        out.obfs = {
          type: node.obfs,
          ...(node.obfsPassword ? { password: node.obfsPassword } : {}),
        }
      }
      return out
    }

    case 'tuic': {
      const out: Record<string, unknown> = {
        type: 'tuic',
        tag,
        server: node.server,
        server_port: node.port,
        uuid: node.uuid,
        password: node.password,
        tls: buildTlsBlock({
          enabled: true,
          serverName: node.sni,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
        }),
      }
      if (node.congestionController) out.congestion_control = node.congestionController
      if (node.udpRelayMode) out.udp_relay_mode = node.udpRelayMode
      if (node.reduceRtt !== undefined) out.zero_rtt_handshake = node.reduceRtt
      return out
    }

    case 'anytls': {
      const out: Record<string, unknown> = {
        type: 'anytls',
        tag,
        server: node.server,
        server_port: node.port,
        password: node.password,
        tls: buildTlsBlock({
          enabled: true,
          serverName: node.sni,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
          alpn: node.alpn,
          fingerprint: node.clientFingerprint,
        }),
      }
      if (node.idleSessionCheckInterval !== undefined) {
        out.idle_session_check_interval = `${node.idleSessionCheckInterval}s`
      }
      if (node.idleSessionTimeout !== undefined) {
        out.idle_session_timeout = `${node.idleSessionTimeout}s`
      }
      if (node.minIdleSession !== undefined) {
        out.min_idle_session = node.minIdleSession
      }
      return out
    }

    case 'socks5': {
      const out: Record<string, unknown> = {
        type: 'socks',
        tag,
        server: node.server,
        server_port: node.port,
        version: '5',
      }
      if (node.username) out.username = node.username
      if (node.password) out.password = node.password
      if (node.udp === false) out.network = 'tcp'
      return out
    }

    case 'http': {
      const out: Record<string, unknown> = {
        type: 'http',
        tag,
        server: node.server,
        server_port: node.port,
      }
      if (node.username) out.username = node.username
      if (node.password) out.password = node.password
      if (node.tls) {
        out.tls = buildTlsBlock({
          enabled: true,
          serverName: node.sni,
          insecure: Boolean(node.skipCertVerify || node.fingerprint),
        })
      }
      return out
    }
  }
}

const buildSingboxDnsServer = (
  tag: string,
  raw: string,
  detour?: string,
  domainResolver?: string,
): Record<string, unknown> => {
  const value = raw.trim()
  if (!value || value.toLowerCase() === 'local' || value.toLowerCase() === 'system') {
    return { tag, type: 'local' }
  }

  let serverObj: Record<string, unknown>
  if (/^(https|tls|tcp|udp|quic|h3):\/\//i.test(value)) {
    try {
      const url = new URL(value)
      const scheme = url.protocol.replace(':', '').toLowerCase()
      const server = url.hostname.replace(/^\[|\]$/g, '')
      const defaultPort =
        scheme === 'https' || scheme === 'h3'
          ? 443
          : scheme === 'tls' || scheme === 'quic'
            ? 853
            : 53
      const port = url.port ? Number.parseInt(url.port, 10) : defaultPort
      const type = scheme === 'h3' ? 'h3' : scheme
      serverObj = { tag, type, server, server_port: port }
      if ((type === 'https' || type === 'h3') && url.pathname && url.pathname !== '/') {
        serverObj.path = url.pathname
      } else if (type === 'https' || type === 'h3') {
        serverObj.path = '/dns-query'
      }
      if (!isIpLiteral(server) && domainResolver) {
        serverObj.domain_resolver = domainResolver
      }
    } catch {
      serverObj = { tag, type: 'udp', server: '223.5.5.5' }
    }
  } else {
    serverObj = { tag, type: 'udp', server: value.replace(/^\[|\]$/g, '') }
  }

  if (detour) serverObj.detour = detour
  return serverObj
}

const buildRuleSetUrl = (mirror: string, repo: 'sing-geoip' | 'sing-geosite', file: string) => {
  const base = (mirror.trim() || DEFAULT_SINGBOX_MIRROR).replace(/\/+$/, '')
  if (/raw\.githubusercontent\.com/i.test(base)) {
    return `${base}/SagerNet/${repo}/rule-set/${file}`
  }
  return `${base}/SagerNet/${repo}@rule-set/${file}`
}

const applyRuleAction = (
  match: Record<string, unknown>,
  action: CustomRule['action'],
  groupName: string,
): Record<string, unknown> => {
  if (action === 'REJECT') return { ...match, action: 'reject' }
  if (action === 'DIRECT') return { ...match, outbound: DIRECT_TAG }
  return { ...match, outbound: groupName }
}

const translateCustomRuleMatch = (
  rule: CustomRule,
): { match: Record<string, unknown>; neededGeoipTag?: string } | null => {
  switch (rule.type) {
    case 'DOMAIN':
      return { match: { domain: [rule.value] } }
    case 'DOMAIN-SUFFIX':
      return { match: { domain_suffix: [rule.value] } }
    case 'DOMAIN-KEYWORD':
      return { match: { domain_keyword: [rule.value] } }
    case 'IP-CIDR':
    case 'IP-CIDR6':
      return { match: { ip_cidr: [rule.value] } }
    case 'GEOIP': {
      const code = rule.value.trim().toLowerCase()
      if (code === 'private') {
        return { match: { ip_is_private: true } }
      }
      const tag = `geoip-${code}`
      return { match: { rule_set: [tag] }, neededGeoipTag: tag }
    }
    case 'PROCESS-NAME':
      return { match: { process_name: [rule.value] } }
    case 'DST-PORT': {
      const port = Number.parseInt(rule.value, 10)
      if (!Number.isInteger(port) || port < 1 || port > 65535) return null
      return { match: { port: [port] } }
    }
    case 'PROTOCOL':
      return { match: { protocol: [rule.value.toLowerCase()] } }
    case 'RULE-SET':
      return { match: { rule_set: [rule.value] } }
  }
}

export const renderSingboxJson = (config: SubscriptionConfig): string => {
  const sb = config.singbox
  const groupName = config.settings.proxyGroupName.trim() || 'PROXY'
  const enabledNodes = config.nodes.filter((node) => node.enabled !== false)
  const namedNodes = dedupeNodeNames(enabledNodes)
  const nodeTags = namedNodes.map((entry) => entry.name)
  const hasNodes = nodeTags.length > 0

  const inbounds: Array<Record<string, unknown>> = [
    {
      type: 'mixed',
      tag: 'mixed-in',
      listen: config.settings.allowLan ? '::' : '127.0.0.1',
      listen_port: config.settings.mixedPort,
    },
  ]

  if (sb.enableTun) {
    inbounds.push({
      type: 'tun',
      tag: 'tun-in',
      address: config.dns.ipv6 ? ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'] : ['172.19.0.1/30'],
      auto_route: true,
      strict_route: true,
      stack: 'mixed',
    })
  }

  const selectorMembers: string[] = []
  const outbounds: Array<Record<string, unknown>> = []
  const endpoints: Array<Record<string, unknown>> = []

  if (hasNodes) {
    if (config.settings.enableAutoSelect) {
      selectorMembers.push(AUTO_GROUP_TAG)
    }
    selectorMembers.push(...nodeTags)
  } else {
    selectorMembers.push(DIRECT_TAG)
  }

  outbounds.push({
    type: 'selector',
    tag: groupName,
    outbounds: selectorMembers,
    default: selectorMembers[0],
  })

  if (hasNodes && config.settings.enableAutoSelect) {
    outbounds.push({
      type: 'urltest',
      tag: AUTO_GROUP_TAG,
      outbounds: nodeTags,
      url: TEST_URL,
      interval: '5m',
      tolerance: 50,
    })
  }

  for (const { name, node } of namedNodes) {
    if (node.type === 'wireguard') {
      endpoints.push(serializeWireguardEndpoint(name, node))
    } else {
      outbounds.push(serializeSingboxOutbound(name, node))
    }
  }

  // Note: sing-box 1.13 removed legacy `block` and `dns` special outbounds.
  outbounds.push({ type: 'direct', tag: DIRECT_TAG })

  // DNS (sing-box 1.12/1.13 typed server format)
  const bootstrapIp = config.dns.defaultNameserver.find((item) => isIpLiteral(item)) ?? '223.5.5.5'
  const dnsServers: Array<Record<string, unknown>> = [
    buildSingboxDnsServer(BOOTSTRAP_DNS_TAG, bootstrapIp),
    buildSingboxDnsServer(CN_DNS_TAG, sb.cnDns, undefined, BOOTSTRAP_DNS_TAG),
    buildSingboxDnsServer(
      REMOTE_DNS_TAG,
      sb.remoteDns,
      hasNodes ? groupName : undefined,
      BOOTSTRAP_DNS_TAG,
    ),
  ]

  if (sb.enableFakeIp) {
    const fakeip: Record<string, unknown> = {
      tag: FAKEIP_DNS_TAG,
      type: 'fakeip',
      inet4_range: '198.18.0.0/15',
    }
    if (config.dns.ipv6) fakeip.inet6_range = 'fc00::/18'
    dnsServers.push(fakeip)
  }

  const singboxCustomRules = config.customRules.filter(
    (rule) => rule.enabled && rule.scope !== 'clash',
  )

  const dnsRules: Array<Record<string, unknown>> = []
  for (const rule of singboxCustomRules) {
    if (rule.action !== 'DIRECT') continue
    if (rule.type === 'DOMAIN') {
      dnsRules.push({ domain: [rule.value], server: CN_DNS_TAG })
    } else if (rule.type === 'DOMAIN-SUFFIX') {
      dnsRules.push({ domain_suffix: [rule.value], server: CN_DNS_TAG })
    } else if (rule.type === 'DOMAIN-KEYWORD') {
      dnsRules.push({ domain_keyword: [rule.value], server: CN_DNS_TAG })
    }
  }

  const extraSuffixes = config.dns.extraFakeIpFilter
    .map((item) => item.trim())
    .filter(
      (item) =>
        item.length > 0 && !item.includes('*') && !item.toLowerCase().startsWith('rule-set:'),
    )
    .map((item) => item.replace(/^(\+\.|\.)+/, ''))
    .filter((item) => item.length > 0)

  if (extraSuffixes.length > 0) {
    dnsRules.push({ domain_suffix: extraSuffixes, server: CN_DNS_TAG })
  }

  const useRemoteSrs = sb.ruleSetMode === 'remote-srs'
  const presets = config.rulePresets
  if (useRemoteSrs) {
    const directSiteSets: string[] = []
    if (presets.privateDirect) directSiteSets.push('geosite-private')
    if (presets.cnDirect) directSiteSets.push('geosite-cn')
    if (directSiteSets.length > 0) {
      dnsRules.push({ rule_set: directSiteSets, server: CN_DNS_TAG })
    }
  }

  if (sb.enableFakeIp) {
    dnsRules.push({ query_type: ['A', 'AAAA'], server: FAKEIP_DNS_TAG })
  }

  // Route & rule_set (sing-box 1.13 rule actions)
  const routeRules: Array<Record<string, unknown>> = [
    { action: 'sniff' },
    { protocol: 'dns', action: 'hijack-dns' },
  ]

  if (sb.blockQuic) {
    routeRules.push({ protocol: 'quic', action: 'reject' })
  }

  const ruleSetMap = new Map<string, { repo: 'sing-geoip' | 'sing-geosite'; file: string }>()
  const registerRuleSet = (tag: string, repo: 'sing-geoip' | 'sing-geosite', file: string) => {
    if (!ruleSetMap.has(tag)) ruleSetMap.set(tag, { repo, file })
  }

  for (const rule of singboxCustomRules) {
    const translated = translateCustomRuleMatch(rule)
    if (!translated) continue
    if (translated.neededGeoipTag && useRemoteSrs) {
      const code = translated.neededGeoipTag.slice('geoip-'.length)
      registerRuleSet(translated.neededGeoipTag, 'sing-geoip', `geoip-${code}.srs`)
    }
    routeRules.push(applyRuleAction(translated.match, rule.action, groupName))
  }

  if (presets.privateDirect) {
    if (useRemoteSrs) {
      registerRuleSet('geosite-private', 'sing-geosite', 'geosite-private.srs')
      routeRules.push({ rule_set: ['geosite-private'], outbound: DIRECT_TAG })
    } else {
      routeRules.push({ domain_suffix: ['local', 'lan'], outbound: DIRECT_TAG })
    }
    routeRules.push({ ip_is_private: true, outbound: DIRECT_TAG })
  }

  if (useRemoteSrs && presets.rejectAds) {
    registerRuleSet('geosite-category-ads-all', 'sing-geosite', 'geosite-category-ads-all.srs')
    routeRules.push({ rule_set: ['geosite-category-ads-all'], action: 'reject' })
  }

  if (presets.aiProxy) {
    routeRules.push({ domain_suffix: [...AI_PROXY_DOMAINS], outbound: groupName })
  }

  if (useRemoteSrs && presets.appleDirect) {
    registerRuleSet('geosite-apple', 'sing-geosite', 'geosite-apple.srs')
    routeRules.push({ rule_set: ['geosite-apple'], outbound: DIRECT_TAG })
  }

  if (presets.cnDirect) {
    if (useRemoteSrs) {
      registerRuleSet('geosite-cn', 'sing-geosite', 'geosite-cn.srs')
      routeRules.push({ rule_set: ['geosite-cn'], outbound: DIRECT_TAG })
    } else {
      routeRules.push({ domain_suffix: ['cn'], outbound: DIRECT_TAG })
    }
  }

  if (useRemoteSrs && presets.proxyDomains) {
    registerRuleSet('geosite-geolocation-!cn', 'sing-geosite', 'geosite-geolocation-!cn.srs')
    routeRules.push({ rule_set: ['geosite-geolocation-!cn'], outbound: groupName })
  }

  if (useRemoteSrs && presets.telegramProxy) {
    registerRuleSet('geoip-telegram', 'sing-geoip', 'geoip-telegram.srs')
    routeRules.push({ rule_set: ['geoip-telegram'], outbound: groupName })
  }

  if (useRemoteSrs && presets.cnIpDirect) {
    registerRuleSet('geoip-cn', 'sing-geoip', 'geoip-cn.srs')
    routeRules.push({ rule_set: ['geoip-cn'], outbound: DIRECT_TAG })
  }

  const mirrorIsGitHubRaw = /raw\.githubusercontent\.com/i.test(sb.ruleSetMirror)
  const downloadDetour = mirrorIsGitHubRaw && hasNodes ? groupName : DIRECT_TAG

  const route: Record<string, unknown> = {
    default_domain_resolver: BOOTSTRAP_DNS_TAG,
    auto_detect_interface: true,
    rules: routeRules,
    final: groupName,
  }

  if (useRemoteSrs && ruleSetMap.size > 0) {
    route.rule_set = Array.from(ruleSetMap.entries()).map(([tag, spec]) => ({
      tag,
      type: 'remote',
      format: 'binary',
      url: buildRuleSetUrl(sb.ruleSetMirror, spec.repo, spec.file),
      download_detour: downloadDetour,
      update_interval: '1d',
    }))
  }

  const experimental: Record<string, unknown> = {
    cache_file: {
      enabled: true,
      ...(sb.enableFakeIp ? { store_fakeip: true } : {}),
    },
  }
  if (sb.clashApiPort) {
    experimental.clash_api = {
      external_controller: `127.0.0.1:${sb.clashApiPort}`,
    }
  }

  const output: Record<string, unknown> = {
    log: {
      level: 'info',
      timestamp: true,
    },
    dns: {
      servers: dnsServers,
      rules: dnsRules,
      final: hasNodes ? REMOTE_DNS_TAG : CN_DNS_TAG,
      strategy: sb.dnsStrategy,
      independent_cache: true,
    },
    inbounds,
  }

  if (endpoints.length > 0) {
    output.endpoints = endpoints
  }

  output.outbounds = outbounds
  output.route = route
  output.experimental = experimental

  return JSON.stringify(output, null, 2)
}
