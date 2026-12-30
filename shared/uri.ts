import { parse as parseYaml } from 'yaml'
import { generateId } from './schema'
import type {
  Hysteria2Node,
  ProxyNode,
  ShadowsocksNode,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
} from './types'

export const encodeBase64Utf8 = (input: string): string => {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

export const decodeBase64Utf8 = (input: string): string | null => {
  const normalized = input.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!normalized || !/^[A-Za-z0-9+/=]+$/.test(normalized)) return null
  const padLen = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLen)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    return null
  }
}

export const formatUriHost = (host: string): string => {
  const clean = host.trim()
  if (clean.includes(':') && !clean.startsWith('[')) return `[${clean}]`
  return clean
}

export const stripIpv6Brackets = (host: string): string =>
  host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host

const safeDecodeURIComponent = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asNonEmpty = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const parsePort = (raw: string | number | undefined): number | null => {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 && raw <= 65535 ? raw : null
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const num = Number.parseInt(raw.trim(), 10)
    return num >= 1 && num <= 65535 ? num : null
  }
  return null
}

const parseBoolParam = (value: string | null): boolean =>
  value === '1' || value === 'true' || value === 'yes'

const parseAlpnParam = (value: string | null): string[] | undefined => {
  if (!value) return undefined
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const normalizeTransport = (raw?: string | null): TransportNetwork => {
  const lower = (raw ?? '').trim().toLowerCase()
  if (lower === 'ws' || lower === 'websocket') return 'ws'
  if (lower === 'grpc') return 'grpc'
  if (lower === 'httpupgrade') return 'httpupgrade'
  return 'tcp'
}

const defaultName = (fragment: string, server: string, port: number): string =>
  safeDecodeURIComponent(fragment.replace(/^#/, '').trim()) || `${server}:${port}`

const parseUrlSafe = (raw: string): URL | null => {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

const parseVlessUri = (raw: string): VlessNode | null => {
  const url = parseUrlSafe(raw)
  if (!url) return null
  const uuid = safeDecodeURIComponent(url.username)
  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || '443')
  if (!uuid || !server || !port) return null

  const params = url.searchParams
  const security = (params.get('security') ?? '').toLowerCase()
  const isReality = security === 'reality'
  const isTls = isReality || security === 'tls'
  const network = normalizeTransport(params.get('type'))
  const node: VlessNode = {
    id: generateId(),
    name: defaultName(url.hash, server, port),
    type: 'vless',
    server,
    port,
    enabled: true,
    udp: true,
    uuid,
    network,
    tls: isTls,
  }

  const flow = asNonEmpty(params.get('flow'))
  if (flow) node.flow = flow
  const sni = asNonEmpty(params.get('sni') ?? params.get('servername'))
  if (sni) node.servername = sni
  if (parseBoolParam(params.get('allowInsecure') ?? params.get('insecure'))) {
    node.skipCertVerify = true
  }
  const fp = asNonEmpty(params.get('fp'))
  if (fp) node.clientFingerprint = fp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn

  if (isReality) {
    const pbk = asNonEmpty(params.get('pbk'))
    if (pbk) node.realityPublicKey = pbk
    const sid = asNonEmpty(params.get('sid'))
    if (sid) node.realityShortId = sid
  }

  if (network === 'ws') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.wsPath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.wsHost = host
  } else if (network === 'grpc') {
    const serviceName = asNonEmpty(params.get('serviceName'))
    if (serviceName) node.grpcServiceName = serviceName
  } else if (network === 'httpupgrade') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.httpUpgradePath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.httpUpgradeHost = host
  }

  const pe = asNonEmpty(params.get('packetEncoding'))
  if (pe) node.packetEncoding = pe

  return node
}

const parseTrojanUri = (raw: string): TrojanNode | null => {
  const url = parseUrlSafe(raw)
  if (!url) return null
  const password = safeDecodeURIComponent(url.username)
  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || '443')
  if (!password || !server || !port) return null

  const params = url.searchParams
  const rawNet = normalizeTransport(params.get('type'))
  const network: TrojanNode['network'] = rawNet === 'httpupgrade' ? 'tcp' : rawNet
  const node: TrojanNode = {
    id: generateId(),
    name: defaultName(url.hash, server, port),
    type: 'trojan',
    server,
    port,
    enabled: true,
    udp: true,
    password,
    network,
  }

  const sni = asNonEmpty(params.get('sni') ?? params.get('peer'))
  if (sni) node.sni = sni
  if (parseBoolParam(params.get('allowInsecure') ?? params.get('insecure'))) {
    node.skipCertVerify = true
  }
  const fp = asNonEmpty(params.get('fp'))
  if (fp) node.clientFingerprint = fp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn

  if (network === 'ws') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.wsPath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.wsHost = host
  } else if (network === 'grpc') {
    const serviceName = asNonEmpty(params.get('serviceName'))
    if (serviceName) node.grpcServiceName = serviceName
  }

  return node
}

const splitUserInfo = (userInfo: string): { cipher: string; password: string } | null => {
  const colonIdx = userInfo.indexOf(':')
  if (colonIdx <= 0) return null
  const cipher = userInfo.slice(0, colonIdx).trim()
  const password = userInfo.slice(colonIdx + 1)
  if (!cipher || !password) return null
  return { cipher, password }
}

const parseSsUri = (raw: string): ShadowsocksNode | null => {
  const withoutScheme = raw.slice('ss://'.length)
  const hashIdx = withoutScheme.indexOf('#')
  const fragment = hashIdx >= 0 ? withoutScheme.slice(hashIdx + 1) : ''
  const mainWithQuery = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme

  const queryIdx = mainWithQuery.indexOf('?')
  const queryStr = queryIdx >= 0 ? mainWithQuery.slice(queryIdx + 1) : ''
  const mainPart = queryIdx >= 0 ? mainWithQuery.slice(0, queryIdx) : mainWithQuery

  let userInfo: string | null = null
  let hostPortPart: string | null = null

  const atIdx = mainPart.lastIndexOf('@')
  if (atIdx >= 0) {
    // SIP002 or plain method:password@host:port
    const rawUser = safeDecodeURIComponent(mainPart.slice(0, atIdx))
    hostPortPart = mainPart.slice(atIdx + 1)
    if (rawUser.includes(':')) {
      userInfo = rawUser
    } else {
      userInfo = decodeBase64Utf8(rawUser)
    }
  } else {
    // Legacy full-base64: ss://BASE64(method:password@host:port)
    const decoded = decodeBase64Utf8(mainPart)
    if (!decoded) return null
    const decodedAt = decoded.lastIndexOf('@')
    if (decodedAt < 0) return null
    userInfo = decoded.slice(0, decodedAt)
    hostPortPart = decoded.slice(decodedAt + 1)
  }

  if (!userInfo || !hostPortPart) return null
  const creds = splitUserInfo(userInfo)
  if (!creds) return null

  const parsedHostUrl = parseUrlSafe(`http://${hostPortPart}`)
  if (!parsedHostUrl) return null
  const server = stripIpv6Brackets(parsedHostUrl.hostname)
  const port = parsePort(parsedHostUrl.port)
  if (!server || !port) return null

  const node: ShadowsocksNode = {
    id: generateId(),
    name: defaultName(fragment, server, port),
    type: 'ss',
    server,
    port,
    enabled: true,
    udp: true,
    cipher: creds.cipher,
    password: creds.password,
  }

  if (queryStr) {
    const params = new URLSearchParams(queryStr)
    const pluginRaw = asNonEmpty(params.get('plugin'))
    if (pluginRaw) {
      const semiIdx = pluginRaw.indexOf(';')
      if (semiIdx >= 0) {
        node.plugin = pluginRaw.slice(0, semiIdx).trim()
        const opts = pluginRaw.slice(semiIdx + 1).trim()
        if (opts) node.pluginOpts = opts
      } else {
        node.plugin = pluginRaw
      }
    }
  }

  return node
}

const parseVmessUri = (raw: string): VmessNode | null => {
  const payload = raw.slice('vmess://'.length).trim()
  const decoded = decodeBase64Utf8(payload)
  if (!decoded) return null

  let json: unknown
  try {
    json = JSON.parse(decoded)
  } catch {
    return null
  }
  if (!isRecord(json)) return null

  const server = asNonEmpty(json.add)
  const port = parsePort(
    typeof json.port === 'number' || typeof json.port === 'string' ? json.port : undefined,
  )
  const uuid = asNonEmpty(json.id)
  if (!server || !port || !uuid) return null

  const alterIdRaw =
    typeof json.aid === 'number'
      ? json.aid
      : typeof json.aid === 'string'
        ? Number.parseInt(json.aid, 10)
        : 0
  const alterId = Number.isInteger(alterIdRaw) && alterIdRaw >= 0 ? alterIdRaw : 0
  const network = normalizeTransport(typeof json.net === 'string' ? json.net : 'tcp')
  const tls = typeof json.tls === 'string' ? json.tls.toLowerCase() === 'tls' : json.tls === true

  const node: VmessNode = {
    id: generateId(),
    name: asNonEmpty(json.ps) ?? `${server}:${port}`,
    type: 'vmess',
    server,
    port,
    enabled: true,
    udp: true,
    uuid,
    alterId,
    cipher: asNonEmpty(json.scy) ?? 'auto',
    network,
    tls,
  }

  const sni = asNonEmpty(json.sni)
  if (sni) node.servername = sni
  const fp = asNonEmpty(json.fp)
  if (fp) node.clientFingerprint = fp
  if (typeof json.alpn === 'string') {
    const alpn = parseAlpnParam(json.alpn)
    if (alpn) node.alpn = alpn
  }

  if (network === 'ws') {
    const path = asNonEmpty(json.path)
    if (path) node.wsPath = path
    const host = asNonEmpty(json.host)
    if (host) node.wsHost = host
  } else if (network === 'grpc') {
    const serviceName = asNonEmpty(json.path)
    if (serviceName) node.grpcServiceName = serviceName
  } else if (network === 'httpupgrade') {
    const path = asNonEmpty(json.path)
    if (path) node.httpUpgradePath = path
    const host = asNonEmpty(json.host)
    if (host) node.httpUpgradeHost = host
  }

  return node
}

const parseHysteria2Uri = (raw: string): Hysteria2Node | null => {
  const normalized = raw.replace(/^hy2:\/\//i, 'hysteria2://')
  const url = parseUrlSafe(normalized)
  if (!url) return null
  const password = safeDecodeURIComponent(
    url.password ? `${url.username}:${url.password}` : url.username,
  )
  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || '443')
  if (!password || !server || !port) return null

  const params = url.searchParams
  const node: Hysteria2Node = {
    id: generateId(),
    name: defaultName(url.hash, server, port),
    type: 'hysteria2',
    server,
    port,
    enabled: true,
    udp: true,
    password,
  }

  const sni = asNonEmpty(params.get('sni'))
  if (sni) node.sni = sni
  if (parseBoolParam(params.get('insecure') ?? params.get('allowInsecure'))) {
    node.skipCertVerify = true
  }
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn
  const obfs = asNonEmpty(params.get('obfs'))
  if (obfs && obfs !== 'none') node.obfs = obfs
  const obfsPassword = asNonEmpty(params.get('obfs-password'))
  if (obfsPassword) node.obfsPassword = obfsPassword
  const ports = asNonEmpty(params.get('mport'))
  if (ports) node.ports = ports

  return node
}

const parseTuicUri = (raw: string): TuicNode | null => {
  const url = parseUrlSafe(raw)
  if (!url) return null
  const uuid = safeDecodeURIComponent(url.username)
  const password = safeDecodeURIComponent(url.password)
  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || '443')
  if (!uuid || !server || !port) return null

  const params = url.searchParams
  const node: TuicNode = {
    id: generateId(),
    name: defaultName(url.hash, server, port),
    type: 'tuic',
    server,
    port,
    enabled: true,
    udp: true,
    uuid,
    password,
  }

  const sni = asNonEmpty(params.get('sni'))
  if (sni) node.sni = sni
  if (parseBoolParam(params.get('allow_insecure') ?? params.get('allowInsecure'))) {
    node.skipCertVerify = true
  }
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn
  const cc = asNonEmpty(params.get('congestion_control'))
  if (cc) node.congestionController = cc
  const mode = asNonEmpty(params.get('udp_relay_mode'))
  if (mode) node.udpRelayMode = mode
  if (parseBoolParam(params.get('reduce_rtt'))) node.reduceRtt = true

  return node
}

export const parseProxyUri = (input: string): ProxyNode | null => {
  const raw = input.trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (lower.startsWith('vless://')) return parseVlessUri(raw)
  if (lower.startsWith('trojan://')) return parseTrojanUri(raw)
  if (lower.startsWith('ss://')) return parseSsUri(raw)
  if (lower.startsWith('vmess://')) return parseVmessUri(raw)
  if (lower.startsWith('hysteria2://') || lower.startsWith('hy2://')) return parseHysteria2Uri(raw)
  if (lower.startsWith('tuic://')) return parseTuicUri(raw)
  return null
}

const buildQuery = (entries: Array<[string, string | undefined]>): string => {
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (value !== undefined && value !== '') params.set(key, value)
  }
  const str = params.toString()
  return str ? `?${str}` : ''
}

export const serializeProxyUri = (node: ProxyNode): string => {
  const host = formatUriHost(node.server)
  const tag = encodeURIComponent(node.name)

  switch (node.type) {
    case 'vless': {
      const security = node.realityPublicKey ? 'reality' : node.tls ? 'tls' : 'none'
      const query = buildQuery([
        ['encryption', 'none'],
        ['type', node.network],
        ['security', security],
        ['flow', node.flow],
        ['sni', node.servername],
        ['fp', node.clientFingerprint],
        ['alpn', node.alpn?.join(',')],
        ['allowInsecure', node.skipCertVerify ? '1' : undefined],
        ['pbk', node.realityPublicKey],
        ['sid', node.realityShortId],
        [
          'path',
          node.network === 'ws'
            ? node.wsPath
            : node.network === 'httpupgrade'
              ? node.httpUpgradePath
              : undefined,
        ],
        [
          'host',
          node.network === 'ws'
            ? node.wsHost
            : node.network === 'httpupgrade'
              ? node.httpUpgradeHost
              : undefined,
        ],
        ['serviceName', node.network === 'grpc' ? node.grpcServiceName : undefined],
        ['packetEncoding', node.packetEncoding],
      ])
      return `vless://${encodeURIComponent(node.uuid)}@${host}:${node.port}${query}#${tag}`
    }

    case 'trojan': {
      const query = buildQuery([
        ['type', node.network],
        ['security', 'tls'],
        ['sni', node.sni],
        ['fp', node.clientFingerprint],
        ['alpn', node.alpn?.join(',')],
        ['allowInsecure', node.skipCertVerify ? '1' : undefined],
        ['path', node.network === 'ws' ? node.wsPath : undefined],
        ['host', node.network === 'ws' ? node.wsHost : undefined],
        ['serviceName', node.network === 'grpc' ? node.grpcServiceName : undefined],
      ])
      return `trojan://${encodeURIComponent(node.password)}@${host}:${node.port}${query}#${tag}`
    }

    case 'ss': {
      const userInfo = encodeBase64Utf8(`${node.cipher}:${node.password}`).replace(/=+$/, '')
      const pluginValue = node.plugin
        ? node.pluginOpts
          ? `${node.plugin};${node.pluginOpts}`
          : node.plugin
        : undefined
      const query = buildQuery([['plugin', pluginValue]])
      return `ss://${userInfo}@${host}:${node.port}${query}#${tag}`
    }

    case 'vmess': {
      const payload: Record<string, string | number> = {
        v: '2',
        ps: node.name,
        add: node.server,
        port: String(node.port),
        id: node.uuid,
        aid: String(node.alterId),
        scy: node.cipher,
        net: node.network,
        type: 'none',
        tls: node.tls ? 'tls' : '',
      }
      if (node.servername) payload.sni = node.servername
      if (node.clientFingerprint) payload.fp = node.clientFingerprint
      if (node.alpn?.length) payload.alpn = node.alpn.join(',')
      if (node.network === 'ws') {
        if (node.wsPath) payload.path = node.wsPath
        if (node.wsHost) payload.host = node.wsHost
      } else if (node.network === 'grpc') {
        if (node.grpcServiceName) payload.path = node.grpcServiceName
      } else if (node.network === 'httpupgrade') {
        if (node.httpUpgradePath) payload.path = node.httpUpgradePath
        if (node.httpUpgradeHost) payload.host = node.httpUpgradeHost
      }
      return `vmess://${encodeBase64Utf8(JSON.stringify(payload))}`
    }

    case 'hysteria2': {
      const query = buildQuery([
        ['sni', node.sni],
        ['insecure', node.skipCertVerify ? '1' : undefined],
        ['alpn', node.alpn?.join(',')],
        ['obfs', node.obfs],
        ['obfs-password', node.obfsPassword],
        ['mport', node.ports],
      ])
      return `hysteria2://${encodeURIComponent(node.password)}@${host}:${node.port}${query}#${tag}`
    }

    case 'tuic': {
      const query = buildQuery([
        ['sni', node.sni],
        ['alpn', node.alpn?.join(',')],
        ['congestion_control', node.congestionController],
        ['udp_relay_mode', node.udpRelayMode],
        ['allow_insecure', node.skipCertVerify ? '1' : undefined],
        ['reduce_rtt', node.reduceRtt ? '1' : undefined],
      ])
      return `tuic://${encodeURIComponent(node.uuid)}:${encodeURIComponent(node.password)}@${host}:${node.port}${query}#${tag}`
    }
  }
}

export const serializeNodesToUriText = (nodes: ProxyNode[]): string =>
  nodes
    .filter((node) => node.enabled !== false)
    .map((node) => serializeProxyUri(node))
    .join('\n')

export const serializeNodesToBase64 = (nodes: ProxyNode[]): string => {
  const text = serializeNodesToUriText(nodes)
  return text ? encodeBase64Utf8(text) : ''
}

const readAlpn = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const readWsOpts = (raw: unknown): { path?: string; host?: string } => {
  if (!isRecord(raw)) return {}
  const path = asNonEmpty(raw.path)
  let host: string | undefined
  if (isRecord(raw.headers)) {
    host = asNonEmpty(raw.headers.Host ?? raw.headers.host)
  }
  return { path, host }
}

const readGrpcServiceName = (raw: unknown): string | undefined => {
  if (!isRecord(raw)) return undefined
  return asNonEmpty(raw['grpc-service-name'])
}

export const parseClashProxyObject = (raw: Record<string, unknown>): ProxyNode | null => {
  const rawType = asNonEmpty(raw.type)?.toLowerCase()
  const name = asNonEmpty(raw.name)
  const server = asNonEmpty(raw.server)
  const port = parsePort(
    typeof raw.port === 'number' || typeof raw.port === 'string' ? raw.port : undefined,
  )
  if (!rawType || !name || !server || !port) return null

  const udp = typeof raw.udp === 'boolean' ? raw.udp : undefined

  if (rawType === 'vless') {
    const uuid = asNonEmpty(raw.uuid)
    if (!uuid) return null
    const network = normalizeTransport(typeof raw.network === 'string' ? raw.network : 'tcp')
    const reality = isRecord(raw['reality-opts']) ? raw['reality-opts'] : undefined
    const tls = raw.tls === true || Boolean(reality)
    const node: VlessNode = {
      id: generateId(),
      name,
      type: 'vless',
      server,
      port,
      enabled: true,
      uuid,
      network,
      tls,
    }
    if (udp !== undefined) node.udp = udp
    const flow = asNonEmpty(raw.flow)
    if (flow) node.flow = flow
    const servername = asNonEmpty(raw.servername ?? raw.sni)
    if (servername) node.servername = servername
    if (typeof raw['skip-cert-verify'] === 'boolean') {
      node.skipCertVerify = raw['skip-cert-verify']
    }
    const fp = asNonEmpty(raw['client-fingerprint'])
    if (fp) node.clientFingerprint = fp
    const alpn = readAlpn(raw.alpn)
    if (alpn) node.alpn = alpn
    if (reality) {
      // Intentionally ignore `_spider-x` as Clash/Mihomo cores do not use it.
      const pk = asNonEmpty(reality['public-key'])
      if (pk) node.realityPublicKey = pk
      const sid =
        typeof reality['short-id'] === 'string'
          ? reality['short-id'].trim()
          : typeof reality['short-id'] === 'number'
            ? String(reality['short-id'])
            : undefined
      if (sid) node.realityShortId = sid
    }
    if (network === 'ws') {
      const ws = readWsOpts(raw['ws-opts'])
      if (ws.path) node.wsPath = ws.path
      if (ws.host) node.wsHost = ws.host
    } else if (network === 'grpc') {
      const serviceName = readGrpcServiceName(raw['grpc-opts'])
      if (serviceName) node.grpcServiceName = serviceName
    } else if (network === 'httpupgrade') {
      const ws = readWsOpts(raw['ws-opts'])
      if (ws.path) node.httpUpgradePath = ws.path
      if (ws.host) node.httpUpgradeHost = ws.host
    }
    const pe = asNonEmpty(raw['packet-encoding'])
    if (pe) node.packetEncoding = pe
    return node
  }

  if (rawType === 'ss') {
    const cipher = asNonEmpty(raw.cipher)
    const password =
      typeof raw.password === 'string' && raw.password.length > 0 ? raw.password : undefined
    if (!cipher || !password) return null
    const node: ShadowsocksNode = {
      id: generateId(),
      name,
      type: 'ss',
      server,
      port,
      enabled: true,
      cipher,
      password,
    }
    if (udp !== undefined) node.udp = udp
    const plugin = asNonEmpty(raw.plugin)
    if (plugin) node.plugin = plugin
    if (typeof raw['plugin-opts'] === 'string') {
      const opts = raw['plugin-opts'].trim()
      if (opts) node.pluginOpts = opts
    } else if (isRecord(raw['plugin-opts'])) {
      const pairs = Object.entries(raw['plugin-opts'])
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => `${k}=${String(v)}`)
      if (pairs.length > 0) node.pluginOpts = pairs.join(';')
    }
    return node
  }

  if (rawType === 'trojan') {
    const password =
      typeof raw.password === 'string' && raw.password.length > 0 ? raw.password : undefined
    if (!password) return null
    const rawNet = normalizeTransport(typeof raw.network === 'string' ? raw.network : 'tcp')
    const network: TrojanNode['network'] = rawNet === 'httpupgrade' ? 'tcp' : rawNet
    const node: TrojanNode = {
      id: generateId(),
      name,
      type: 'trojan',
      server,
      port,
      enabled: true,
      password,
      network,
    }
    if (udp !== undefined) node.udp = udp
    const sni = asNonEmpty(raw.sni ?? raw.servername)
    if (sni) node.sni = sni
    if (typeof raw['skip-cert-verify'] === 'boolean') {
      node.skipCertVerify = raw['skip-cert-verify']
    }
    const fp = asNonEmpty(raw['client-fingerprint'])
    if (fp) node.clientFingerprint = fp
    const alpn = readAlpn(raw.alpn)
    if (alpn) node.alpn = alpn
    if (network === 'ws') {
      const ws = readWsOpts(raw['ws-opts'])
      if (ws.path) node.wsPath = ws.path
      if (ws.host) node.wsHost = ws.host
    } else if (network === 'grpc') {
      const serviceName = readGrpcServiceName(raw['grpc-opts'])
      if (serviceName) node.grpcServiceName = serviceName
    }
    return node
  }

  if (rawType === 'vmess') {
    const uuid = asNonEmpty(raw.uuid)
    if (!uuid) return null
    const alterIdRaw =
      typeof raw.alterId === 'number'
        ? raw.alterId
        : typeof raw.alterId === 'string'
          ? Number.parseInt(raw.alterId, 10)
          : 0
    const network = normalizeTransport(typeof raw.network === 'string' ? raw.network : 'tcp')
    const node: VmessNode = {
      id: generateId(),
      name,
      type: 'vmess',
      server,
      port,
      enabled: true,
      uuid,
      alterId: Number.isInteger(alterIdRaw) && alterIdRaw >= 0 ? alterIdRaw : 0,
      cipher: asNonEmpty(raw.cipher) ?? 'auto',
      network,
      tls: raw.tls === true,
    }
    if (udp !== undefined) node.udp = udp
    const servername = asNonEmpty(raw.servername ?? raw.sni)
    if (servername) node.servername = servername
    if (typeof raw['skip-cert-verify'] === 'boolean') {
      node.skipCertVerify = raw['skip-cert-verify']
    }
    const fp = asNonEmpty(raw['client-fingerprint'])
    if (fp) node.clientFingerprint = fp
    const alpn = readAlpn(raw.alpn)
    if (alpn) node.alpn = alpn
    if (network === 'ws') {
      const ws = readWsOpts(raw['ws-opts'])
      if (ws.path) node.wsPath = ws.path
      if (ws.host) node.wsHost = ws.host
    } else if (network === 'grpc') {
      const serviceName = readGrpcServiceName(raw['grpc-opts'])
      if (serviceName) node.grpcServiceName = serviceName
    } else if (network === 'httpupgrade') {
      const ws = readWsOpts(raw['ws-opts'])
      if (ws.path) node.httpUpgradePath = ws.path
      if (ws.host) node.httpUpgradeHost = ws.host
    }
    return node
  }

  if (rawType === 'hysteria2' || rawType === 'hy2') {
    const password =
      typeof raw.password === 'string' && raw.password.length > 0 ? raw.password : undefined
    if (!password) return null
    const node: Hysteria2Node = {
      id: generateId(),
      name,
      type: 'hysteria2',
      server,
      port,
      enabled: true,
      password,
    }
    if (udp !== undefined) node.udp = udp
    const sni = asNonEmpty(raw.sni ?? raw.servername)
    if (sni) node.sni = sni
    if (typeof raw['skip-cert-verify'] === 'boolean') {
      node.skipCertVerify = raw['skip-cert-verify']
    }
    const alpn = readAlpn(raw.alpn)
    if (alpn) node.alpn = alpn
    const obfs = asNonEmpty(raw.obfs)
    if (obfs && obfs !== 'none') node.obfs = obfs
    const obfsPassword = asNonEmpty(raw['obfs-password'])
    if (obfsPassword) node.obfsPassword = obfsPassword
    const up = asNonEmpty(raw.up)
    if (up) node.up = up
    const down = asNonEmpty(raw.down)
    if (down) node.down = down
    const ports = asNonEmpty(raw.ports)
    if (ports) node.ports = ports
    return node
  }

  if (rawType === 'tuic') {
    const uuid = asNonEmpty(raw.uuid)
    const password = typeof raw.password === 'string' ? raw.password : ''
    if (!uuid) return null
    const node: TuicNode = {
      id: generateId(),
      name,
      type: 'tuic',
      server,
      port,
      enabled: true,
      uuid,
      password,
    }
    if (udp !== undefined) node.udp = udp
    const sni = asNonEmpty(raw.sni ?? raw.servername)
    if (sni) node.sni = sni
    if (typeof raw['skip-cert-verify'] === 'boolean') {
      node.skipCertVerify = raw['skip-cert-verify']
    }
    const alpn = readAlpn(raw.alpn)
    if (alpn) node.alpn = alpn
    const cc = asNonEmpty(raw['congestion-controller'])
    if (cc) node.congestionController = cc
    const mode = asNonEmpty(raw['udp-relay-mode'])
    if (mode) node.udpRelayMode = mode
    if (typeof raw['reduce-rtt'] === 'boolean') node.reduceRtt = raw['reduce-rtt']
    return node
  }

  return null
}

const URI_SCHEME_PATTERN = /^(vless|trojan|ss|vmess|hysteria2|hy2|tuic):\/\//i

const importUriLines = (text: string): { nodes: ProxyNode[]; errors: string[] } => {
  const nodes: ProxyNode[] = []
  const errors: string[] = []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const parsed = parseProxyUri(trimmed)
    if (parsed) {
      nodes.push(parsed)
    } else {
      errors.push(`第 ${idx + 1} 行无法解析为支持的节点链接`)
    }
  })
  return { nodes, errors }
}

export const importNodesFromText = (text: string): { nodes: ProxyNode[]; errors: string[] } => {
  const trimmed = text.trim()
  if (!trimmed) return { nodes: [], errors: ['输入内容为空'] }

  // 1. Direct multi-line URI list
  if (URI_SCHEME_PATTERN.test(trimmed)) {
    return importUriLines(trimmed)
  }

  // 2. Try Base64-encoded subscription blob
  if (!trimmed.includes(':') && !trimmed.includes(' ')) {
    const decoded = decodeBase64Utf8(trimmed)
    if (decoded && URI_SCHEME_PATTERN.test(decoded.trim())) {
      return importUriLines(decoded)
    }
  }

  // 3. Try Clash YAML (`proxies:` document or bare YAML proxy list)
  try {
    const parsed: unknown = parseYaml(trimmed)
    const list = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.proxies)
        ? parsed.proxies
        : isRecord(parsed) && typeof parsed.type === 'string' && typeof parsed.server === 'string'
          ? [parsed]
          : null

    if (list) {
      const nodes: ProxyNode[] = []
      const errors: string[] = []
      list.forEach((item, idx) => {
        if (!isRecord(item)) {
          errors.push(`YAML 第 ${idx + 1} 项不是有效的节点对象`)
          return
        }
        const node = parseClashProxyObject(item)
        if (node) {
          nodes.push(node)
        } else {
          const label = typeof item.name === 'string' ? item.name : `#${idx + 1}`
          errors.push(`节点 "${label}" 协议不受支持或缺少必填字段`)
        }
      })
      return { nodes, errors }
    }
  } catch {
    // Fall through to URI line parsing error report
  }

  return importUriLines(trimmed)
}
