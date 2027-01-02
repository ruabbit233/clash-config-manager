import { decodeBase64Utf8, encodeBase64Utf8, formatUriHost, stripIpv6Brackets } from './base64'
import { generateId } from './schema'
import type {
  AnytlsNode,
  HttpProxyNode,
  Hysteria2Node,
  ProxyNode,
  ShadowsocksNode,
  Socks5Node,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
  WireguardNode,
} from './types'

export { decodeBase64Utf8, encodeBase64Utf8, formatUriHost, stripIpv6Brackets }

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

const parseBoolParam = (value: string | undefined): boolean => {
  if (!value) return false
  const lower = value.trim().toLowerCase()
  return lower === '1' || lower === 'true' || lower === 'yes'
}

const parseOptionalBoolValue = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (value === 1) return true
    if (value === 0) return false
    return undefined
  }
  if (typeof value !== 'string') return undefined
  const lower = value.trim().toLowerCase()
  if (lower === '1' || lower === 'true' || lower === 'yes') return true
  if (lower === '0' || lower === 'false' || lower === 'no') return false
  return undefined
}

const parseAlpnParam = (value: string | undefined): string[] | undefined => {
  if (!value) return undefined
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const parseBandwidthNumber = (raw?: string): string | undefined => {
  if (!raw) return undefined
  const match = /^\s*(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?/i.exec(raw)
  if (!match) return undefined
  const num = Number.parseFloat(match[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  const unit = (match[2] ?? 'mbps').toLowerCase()
  if (unit === 'gbps') return String(Math.round(num * 1000))
  if (unit === 'kbps') return String(Math.max(1, Math.round(num / 1000)))
  return String(Math.round(num))
}

const parseReservedParam = (raw: string | undefined): number[] | undefined => {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (/^\d+(?:\s*,\s*\d+)*$/.test(trimmed)) {
    const nums = trimmed.split(',').map((s) => Number.parseInt(s.trim(), 10))
    return nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? nums : undefined
  }
  const normalized = trimmed.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (/^[A-Za-z0-9+/=]+$/.test(normalized)) {
    const padLen = (4 - (normalized.length % 4)) % 4
    try {
      const bin = atob(normalized + '='.repeat(padLen))
      if (bin.length > 0 && bin.length <= 16) {
        return Array.from(bin, (ch) => ch.charCodeAt(0))
      }
    } catch {
      return undefined
    }
  }
  return undefined
}

const normalizeTransport = (raw?: string | null): TransportNetwork => {
  const lower = (raw ?? '').trim().toLowerCase()
  if (lower === 'ws' || lower === 'websocket') return 'ws'
  if (lower === 'grpc') return 'grpc'
  if (lower === 'httpupgrade') return 'httpupgrade'
  if (lower === 'xhttp' || lower === 'splithttp') return 'xhttp'
  if (lower === 'h2' || lower === 'http') return 'h2'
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

const parseRawQuery = (queryStr: string): Map<string, string> => {
  const map = new Map<string, string>()
  if (!queryStr) return map
  for (const part of queryStr.split('&')) {
    if (!part) continue
    const eqIdx = part.indexOf('=')
    if (eqIdx < 0) continue
    const key = safeDecodeURIComponent(part.slice(0, eqIdx)).trim().toLowerCase()
    const value = safeDecodeURIComponent(part.slice(eqIdx + 1))
    if (key) map.set(key, value)
  }
  return map
}

interface CiParams {
  get: (...keys: string[]) => string | undefined
}

const createCiParams = (queryStr: string): CiParams => {
  const map = parseRawQuery(queryStr)
  return {
    get: (...keys: string[]) => {
      for (const key of keys) {
        const val = map.get(key.toLowerCase())
        if (val !== undefined) return val
      }
      return undefined
    },
  }
}

const createCiParamsFromSearch = (searchParams: URLSearchParams): CiParams => {
  const map = new Map<string, string>()
  searchParams.forEach((value, key) => {
    const lower = key.trim().toLowerCase()
    if (!map.has(lower)) map.set(lower, value)
  })
  return {
    get: (...keys: string[]) => {
      for (const key of keys) {
        const val = map.get(key.toLowerCase())
        if (val !== undefined) return val
      }
      return undefined
    },
  }
}

const parseOptionalInsecure = (params: CiParams): boolean | undefined =>
  parseOptionalBoolValue(
    params.get(
      'insecure',
      'allowinsecure',
      'allow_insecure',
      'skip-cert-verify',
      'skip_cert_verify',
    ),
  )

const parseCertFingerprint = (params: CiParams): string | undefined =>
  asNonEmpty(
    params.get(
      'pinsha256',
      'pin-sha256',
      'pin_sha256',
      'fingerprint',
      'pcs',
      'pinnedpeercertsha256',
    ),
  )

const splitManualUri = (
  raw: string,
  schemePrefixLen: number,
): { userPart: string; hostPortPart: string; queryStr: string; fragment: string } | null => {
  const withoutScheme = raw.slice(schemePrefixLen)
  const hashIdx = withoutScheme.indexOf('#')
  const fragment = hashIdx >= 0 ? withoutScheme.slice(hashIdx + 1) : ''
  const mainWithQuery = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme

  const queryIdx = mainWithQuery.indexOf('?')
  const queryStr = queryIdx >= 0 ? mainWithQuery.slice(queryIdx + 1) : ''
  const mainPart = queryIdx >= 0 ? mainWithQuery.slice(0, queryIdx) : mainWithQuery

  const atIdx = mainPart.lastIndexOf('@')
  if (atIdx < 0) return null
  return {
    userPart: mainPart.slice(0, atIdx),
    hostPortPart: mainPart.slice(atIdx + 1),
    queryStr,
    fragment,
  }
}

const parseAuthorityWithPorts = (
  rawHostPort: string,
  defaultPort: number,
): { server: string; port: number; ports?: string } | null => {
  const cleaned = rawHostPort.split('/', 1)[0]?.trim() ?? ''
  if (!cleaned) return null

  let server = ''
  let portSpec = ''

  if (cleaned.startsWith('[')) {
    const closeIdx = cleaned.indexOf(']')
    if (closeIdx < 0) return null
    server = cleaned.slice(1, closeIdx).trim()
    const rest = cleaned.slice(closeIdx + 1).trim()
    if (rest.startsWith(':')) portSpec = rest.slice(1).trim()
    else if (rest.length > 0) return null
  } else {
    const colonIdx = cleaned.lastIndexOf(':')
    if (colonIdx >= 0) {
      server = cleaned.slice(0, colonIdx).trim()
      portSpec = cleaned.slice(colonIdx + 1).trim()
    } else {
      server = cleaned
    }
  }

  if (!server) return null

  if (!portSpec) {
    return { server, port: defaultPort }
  }

  const normalizedPorts = portSpec.replace(/\s+/g, '')
  if (/^\d+$/.test(normalizedPorts)) {
    const port = parsePort(normalizedPorts)
    return port ? { server, port } : null
  }

  // Multi-port syntax (e.g. 20000-30000 or 443,20000-30000)
  const firstMatch = /^(\d+)/.exec(normalizedPorts)
  const firstPort = firstMatch ? parsePort(firstMatch[1]) : null
  if (!firstPort) return null
  return {
    server,
    port: firstPort,
    ports: normalizedPorts,
  }
}

type TransportTarget = {
  network: TransportNetwork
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
}

const applyTransportParams = (node: TransportTarget, params: CiParams) => {
  if (node.network === 'ws') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.wsPath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.wsHost = host
  } else if (node.network === 'grpc') {
    const serviceName = asNonEmpty(params.get('servicename', 'service_name', 'service-name'))
    if (serviceName) node.grpcServiceName = serviceName
  } else if (node.network === 'httpupgrade') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.httpUpgradePath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.httpUpgradeHost = host
  } else if (node.network === 'xhttp') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.xhttpPath = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.xhttpHost = host
    const mode = asNonEmpty(params.get('mode'))
    if (mode) node.xhttpMode = mode
    const extra = asNonEmpty(params.get('extra'))
    if (extra) node.xhttpExtra = extra
  } else if (node.network === 'h2') {
    const path = asNonEmpty(params.get('path'))
    if (path) node.h2Path = path
    const host = asNonEmpty(params.get('host'))
    if (host) node.h2Host = host
  }
}

const getTransportQueryEntries = (node: TransportTarget): Array<[string, string | undefined]> => {
  switch (node.network) {
    case 'ws':
      return [
        ['path', node.wsPath],
        ['host', node.wsHost],
      ]
    case 'httpupgrade':
      return [
        ['path', node.httpUpgradePath],
        ['host', node.httpUpgradeHost],
      ]
    case 'grpc':
      return [['serviceName', node.grpcServiceName]]
    case 'xhttp':
      return [
        ['path', node.xhttpPath],
        ['host', node.xhttpHost],
        ['mode', node.xhttpMode],
        ['extra', node.xhttpExtra],
      ]
    case 'h2':
      return [
        ['path', node.h2Path],
        ['host', node.h2Host],
      ]
    default:
      return []
  }
}

const parseVlessUri = (raw: string): VlessNode | null => {
  const url = parseUrlSafe(raw)
  if (!url) return null
  const uuid = safeDecodeURIComponent(url.username)
  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || '443')
  if (!uuid || !server || !port) return null

  const params = createCiParamsFromSearch(url.searchParams)
  const security = (params.get('security') ?? '').toLowerCase()
  const isReality = security === 'reality'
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
    tls: isReality || security === 'tls',
  }

  const flow = asNonEmpty(params.get('flow'))
  if (flow) node.flow = flow
  const sni = asNonEmpty(params.get('sni', 'servername', 'peer'))
  if (sni) node.servername = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
  const fp = asNonEmpty(params.get('fp', 'client-fingerprint', 'client_fingerprint'))
  if (fp) node.clientFingerprint = fp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn

  if (isReality) {
    const pbk = asNonEmpty(params.get('pbk', 'public-key', 'publickey'))
    if (pbk) node.realityPublicKey = pbk
    const sid = asNonEmpty(params.get('sid', 'short-id', 'shortid'))
    if (sid) node.realityShortId = sid
    const pqRaw = params.get('support-x25519mlkem768', 'support_x25519mlkem768', 'x25519mlkem768')
    if (parseBoolParam(pqRaw)) {
      node.supportX25519Mlkem768 = true
    }
  }

  const encryption = asNonEmpty(params.get('encryption'))
  if (encryption && encryption.toLowerCase() !== 'none') {
    node.encryption = encryption
  }

  applyTransportParams(node, params)

  const pe = asNonEmpty(params.get('packetencoding', 'packet-encoding', 'packet_encoding'))
  if (pe) node.packetEncoding = pe

  return node
}

const parseTrojanUri = (raw: string): TrojanNode | null => {
  const parts = splitManualUri(raw, 'trojan://'.length)
  if (!parts) return null
  const password = safeDecodeURIComponent(parts.userPart)
  const authority = parseAuthorityWithPorts(parts.hostPortPart, 443)
  if (!password || !authority) return null

  const params = createCiParams(parts.queryStr)
  const network = normalizeTransport(params.get('type'))
  const node: TrojanNode = {
    id: generateId(),
    name: defaultName(parts.fragment, authority.server, authority.port),
    type: 'trojan',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
    password,
    network,
  }

  const sni = asNonEmpty(params.get('sni', 'peer', 'servername'))
  if (sni) node.sni = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
  const fp = asNonEmpty(params.get('fp', 'client-fingerprint', 'client_fingerprint'))
  if (fp) node.clientFingerprint = fp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn

  applyTransportParams(node, params)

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
    const rawUser = safeDecodeURIComponent(mainPart.slice(0, atIdx))
    hostPortPart = mainPart.slice(atIdx + 1)
    userInfo = rawUser.includes(':') ? rawUser : decodeBase64Utf8(rawUser)
  } else {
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
    const pluginRaw = asNonEmpty(createCiParams(queryStr).get('plugin'))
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
  const decoded = decodeBase64Utf8(raw.slice('vmess://'.length).trim())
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
    alterId: Number.isInteger(alterIdRaw) && alterIdRaw >= 0 ? alterIdRaw : 0,
    cipher: asNonEmpty(json.scy) ?? 'auto',
    network,
    tls,
  }

  const sni = asNonEmpty(json.sni) ?? (tls ? asNonEmpty(json.host) : undefined)
  if (sni) node.servername = sni
  const certFp = asNonEmpty(json.fingerprint ?? json.pinSHA256 ?? json.pcs)
  if (certFp) node.fingerprint = certFp
  const fp = asNonEmpty(json.fp)
  if (fp) node.clientFingerprint = fp
  if (typeof json.alpn === 'string') {
    const alpn = parseAlpnParam(json.alpn)
    if (alpn) node.alpn = alpn
  }
  const insecure = parseOptionalBoolValue(
    json.allowInsecure ?? json.insecure ?? json['skip-cert-verify'],
  )
  if (insecure !== undefined) {
    node.skipCertVerify = insecure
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
  } else if (network === 'xhttp') {
    const path = asNonEmpty(json.path)
    if (path) node.xhttpPath = path
    const host = asNonEmpty(json.host)
    if (host) node.xhttpHost = host
    const mode = asNonEmpty(json.mode ?? json.type)
    if (mode && mode !== 'none') node.xhttpMode = mode
    const extra = asNonEmpty(json.extra)
    if (extra) node.xhttpExtra = extra
  } else if (network === 'h2') {
    const path = asNonEmpty(json.path)
    if (path) node.h2Path = path
    const host = asNonEmpty(json.host)
    if (host) node.h2Host = host
  }

  return node
}

const parseHysteria2Uri = (raw: string): Hysteria2Node | null => {
  const prefixLen = raw.toLowerCase().startsWith('hysteria2://')
    ? 'hysteria2://'.length
    : 'hy2://'.length
  const parts = splitManualUri(raw, prefixLen)
  if (!parts) return null

  const password = safeDecodeURIComponent(parts.userPart)
  const authority = parseAuthorityWithPorts(parts.hostPortPart, 443)
  if (!password || !authority) return null

  const params = createCiParams(parts.queryStr)
  const node: Hysteria2Node = {
    id: generateId(),
    name: defaultName(parts.fragment, authority.server, authority.port),
    type: 'hysteria2',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
    password,
  }

  if (authority.ports) node.ports = authority.ports
  const sni = asNonEmpty(params.get('sni', 'peer', 'servername'))
  if (sni) node.sni = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn
  const obfs = asNonEmpty(params.get('obfs'))
  if (obfs && obfs.toLowerCase() !== 'none') node.obfs = obfs
  const obfsPassword = asNonEmpty(params.get('obfs-password', 'obfs_password', 'obfspassword'))
  if (obfsPassword) node.obfsPassword = obfsPassword
  const ports = asNonEmpty(params.get('mport', 'ports'))
  if (ports) node.ports = ports
  const hopRaw = params.get('mporthopint', 'hop-interval', 'hop_interval')
  if (hopRaw && /^\d+$/.test(hopRaw.trim())) {
    const hop = Number.parseInt(hopRaw.trim(), 10)
    if (hop > 0) node.hopInterval = hop
  }
  const up = asNonEmpty(params.get('upmbps', 'up'))
  if (up) node.up = /^\d+$/.test(up) ? `${up} Mbps` : up
  const down = asNonEmpty(params.get('downmbps', 'down'))
  if (down) node.down = /^\d+$/.test(down) ? `${down} Mbps` : down

  return node
}

const parseTuicUri = (raw: string): TuicNode | null => {
  const parts = splitManualUri(raw, 'tuic://'.length)
  if (!parts) return null

  const rawAuth = parts.userPart
  const colonIdx = rawAuth.indexOf(':')
  const uuid = safeDecodeURIComponent(colonIdx >= 0 ? rawAuth.slice(0, colonIdx) : rawAuth)
  const password = colonIdx >= 0 ? safeDecodeURIComponent(rawAuth.slice(colonIdx + 1)) : ''
  const authority = parseAuthorityWithPorts(parts.hostPortPart, 443)
  if (!uuid || !authority) return null

  const params = createCiParams(parts.queryStr)
  const node: TuicNode = {
    id: generateId(),
    name: defaultName(parts.fragment, authority.server, authority.port),
    type: 'tuic',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
    uuid,
    password,
  }

  const sni = asNonEmpty(params.get('sni', 'peer', 'servername'))
  if (sni) node.sni = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn
  const cc = asNonEmpty(params.get('congestion_control', 'congestion-controller'))
  if (cc) node.congestionController = cc
  const mode = asNonEmpty(params.get('udp_relay_mode', 'udp-relay-mode'))
  if (mode) node.udpRelayMode = mode
  if (parseBoolParam(params.get('reduce_rtt', 'reduce-rtt'))) node.reduceRtt = true

  return node
}

const parseAnytlsUri = (raw: string): AnytlsNode | null => {
  const parts = splitManualUri(raw, 'anytls://'.length)
  if (!parts) return null
  const password = safeDecodeURIComponent(parts.userPart)
  const authority = parseAuthorityWithPorts(parts.hostPortPart, 443)
  if (!password || !authority) return null

  const params = createCiParams(parts.queryStr)
  const node: AnytlsNode = {
    id: generateId(),
    name: defaultName(parts.fragment, authority.server, authority.port),
    type: 'anytls',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
    password,
  }

  const sni = asNonEmpty(params.get('sni', 'peer', 'servername'))
  if (sni) node.sni = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
  const fp = asNonEmpty(params.get('fp', 'client-fingerprint', 'client_fingerprint'))
  if (fp) node.clientFingerprint = fp
  const alpn = parseAlpnParam(params.get('alpn'))
  if (alpn) node.alpn = alpn

  return node
}

const parseWireguardUri = (raw: string): WireguardNode | null => {
  const prefixLen = raw.toLowerCase().startsWith('wireguard://')
    ? 'wireguard://'.length
    : 'wg://'.length
  const parts = splitManualUri(raw, prefixLen)
  if (!parts) return null

  const privateKey = safeDecodeURIComponent(parts.userPart).trim()
  const authority = parseAuthorityWithPorts(parts.hostPortPart, 51820)
  if (!authority) return null
  const params = createCiParams(parts.queryStr)
  const publicKey = asNonEmpty(params.get('publickey', 'public-key', 'public_key'))
  const addrRaw = asNonEmpty(params.get('address')) ?? ''
  const addrs = addrRaw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  const ip = addrs.find((a) => !a.includes(':'))
  const ipv6 = addrs.find((a) => a.includes(':'))

  if (!privateKey || !publicKey || !ip) return null

  const node: WireguardNode = {
    id: generateId(),
    name: defaultName(parts.fragment, authority.server, authority.port),
    type: 'wireguard',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
    privateKey,
    publicKey,
    ip,
  }
  if (ipv6) node.ipv6 = ipv6
  const psk = asNonEmpty(params.get('presharedkey', 'pre-shared-key', 'psk'))
  if (psk) node.preSharedKey = psk
  const reserved = parseReservedParam(params.get('reserved'))
  if (reserved) node.reserved = reserved
  const mtuRaw = params.get('mtu')
  if (mtuRaw && /^\d+$/.test(mtuRaw.trim())) {
    const mtu = Number.parseInt(mtuRaw.trim(), 10)
    if (mtu >= 576 && mtu <= 65535) node.mtu = mtu
  }
  return node
}

const parseSocksUri = (raw: string): Socks5Node | null => {
  const prefixLen = raw.toLowerCase().startsWith('socks5://')
    ? 'socks5://'.length
    : 'socks://'.length
  const withoutScheme = raw.slice(prefixLen)
  const hashIdx = withoutScheme.indexOf('#')
  const fragment = hashIdx >= 0 ? withoutScheme.slice(hashIdx + 1) : ''
  const mainWithQuery = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme
  const queryIdx = mainWithQuery.indexOf('?')
  const queryStr = queryIdx >= 0 ? mainWithQuery.slice(queryIdx + 1) : ''
  const mainPart = queryIdx >= 0 ? mainWithQuery.slice(0, queryIdx) : mainWithQuery

  let username: string | undefined
  let password: string | undefined
  let hostPortPart = mainPart

  const atIdx = mainPart.lastIndexOf('@')
  if (atIdx >= 0) {
    const rawUser = safeDecodeURIComponent(mainPart.slice(0, atIdx))
    hostPortPart = mainPart.slice(atIdx + 1)
    if (rawUser.includes(':')) {
      const idx = rawUser.indexOf(':')
      username = rawUser.slice(0, idx) || undefined
      password = rawUser.slice(idx + 1) || undefined
    } else {
      const decoded = decodeBase64Utf8(rawUser)
      if (decoded && decoded.includes(':')) {
        const idx = decoded.indexOf(':')
        username = decoded.slice(0, idx) || undefined
        password = decoded.slice(idx + 1) || undefined
      } else if (rawUser) {
        username = rawUser
      }
    }
  }

  const authority = parseAuthorityWithPorts(hostPortPart, 1080)
  if (!authority) return null

  const node: Socks5Node = {
    id: generateId(),
    name: defaultName(fragment, authority.server, authority.port),
    type: 'socks5',
    server: authority.server,
    port: authority.port,
    enabled: true,
    udp: true,
  }
  if (username) node.username = username
  if (password) node.password = password

  if (queryStr) {
    const params = createCiParams(queryStr)
    if (parseBoolParam(params.get('tls'))) node.tls = true
    const sni = asNonEmpty(params.get('sni', 'servername', 'peer'))
    if (sni) node.sni = sni
    const insecure = parseOptionalInsecure(params)
    if (insecure !== undefined) node.skipCertVerify = insecure
    const certFp = parseCertFingerprint(params)
    if (certFp) node.fingerprint = certFp
  }
  return node
}

const parseHttpProxyUri = (raw: string): HttpProxyNode | null => {
  const isHttps = raw.toLowerCase().startsWith('https://')
  const url = parseUrlSafe(raw)
  if (!url) return null
  const afterScheme = raw.slice(isHttps ? 'https://'.length : 'http://'.length)
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? ''
  const hasExplicitPort = /:\d+$/.test(authority)
  const hasAuth = Boolean(url.username)
  const hasFragment = Boolean(url.hash)
  if (!hasExplicitPort && !hasAuth && !hasFragment) return null

  const server = stripIpv6Brackets(url.hostname)
  const port = parsePort(url.port || (isHttps ? '443' : '80'))
  if (!server || !port) return null

  const node: HttpProxyNode = {
    id: generateId(),
    name: defaultName(url.hash, server, port),
    type: 'http',
    server,
    port,
    enabled: true,
  }
  if (url.username) node.username = safeDecodeURIComponent(url.username)
  if (url.password) node.password = safeDecodeURIComponent(url.password)
  if (isHttps) node.tls = true

  const params = createCiParamsFromSearch(url.searchParams)
  const sni = asNonEmpty(params.get('sni', 'servername', 'peer'))
  if (sni) node.sni = sni
  const insecure = parseOptionalInsecure(params)
  if (insecure !== undefined) node.skipCertVerify = insecure
  const certFp = parseCertFingerprint(params)
  if (certFp) node.fingerprint = certFp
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
  if (lower.startsWith('anytls://')) return parseAnytlsUri(raw)
  if (lower.startsWith('wireguard://') || lower.startsWith('wg://')) return parseWireguardUri(raw)
  if (lower.startsWith('socks5://') || lower.startsWith('socks://')) return parseSocksUri(raw)
  if (lower.startsWith('http://') || lower.startsWith('https://')) return parseHttpProxyUri(raw)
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
        ['encryption', node.encryption || 'none'],
        ['type', node.network],
        ['security', security],
        ['flow', node.flow],
        ['sni', node.servername],
        ['fp', node.clientFingerprint],
        ['alpn', node.alpn?.join(',')],
        ['allowInsecure', node.skipCertVerify ? '1' : undefined],
        ['pcs', node.fingerprint],
        ['pbk', node.realityPublicKey],
        ['sid', node.realityShortId],
        [
          'support-x25519mlkem768',
          node.realityPublicKey && node.supportX25519Mlkem768 ? 'true' : undefined,
        ],
        ...getTransportQueryEntries(node),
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
        ['pinSHA256', node.fingerprint],
        ...getTransportQueryEntries(node),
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
      const payload: Record<string, string | number | boolean> = {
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
      if (node.fingerprint) payload.fingerprint = node.fingerprint
      if (node.alpn?.length) payload.alpn = node.alpn.join(',')
      if (node.skipCertVerify) payload.allowInsecure = true
      if (node.network === 'ws') {
        if (node.wsPath) payload.path = node.wsPath
        if (node.wsHost) payload.host = node.wsHost
      } else if (node.network === 'grpc') {
        if (node.grpcServiceName) payload.path = node.grpcServiceName
      } else if (node.network === 'httpupgrade') {
        if (node.httpUpgradePath) payload.path = node.httpUpgradePath
        if (node.httpUpgradeHost) payload.host = node.httpUpgradeHost
      } else if (node.network === 'xhttp') {
        if (node.xhttpPath) payload.path = node.xhttpPath
        if (node.xhttpHost) payload.host = node.xhttpHost
        if (node.xhttpMode) payload.mode = node.xhttpMode
        if (node.xhttpExtra) payload.extra = node.xhttpExtra
      } else if (node.network === 'h2') {
        if (node.h2Path) payload.path = node.h2Path
        if (node.h2Host) payload.host = node.h2Host
      }
      return `vmess://${encodeBase64Utf8(JSON.stringify(payload))}`
    }

    case 'hysteria2': {
      const query = buildQuery([
        ['sni', node.sni],
        ['insecure', node.skipCertVerify ? '1' : undefined],
        ['pinSHA256', node.fingerprint],
        ['alpn', node.alpn?.join(',')],
        ['obfs', node.obfs],
        ['obfs-password', node.obfsPassword],
        ['mport', node.ports],
        ['mportHopInt', node.hopInterval ? String(node.hopInterval) : undefined],
        ['upmbps', parseBandwidthNumber(node.up)],
        ['downmbps', parseBandwidthNumber(node.down)],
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
        ['pinSHA256', node.fingerprint],
        ['reduce_rtt', node.reduceRtt ? '1' : undefined],
      ])
      return `tuic://${encodeURIComponent(node.uuid)}:${encodeURIComponent(node.password)}@${host}:${node.port}${query}#${tag}`
    }

    case 'anytls': {
      const query = buildQuery([
        ['sni', node.sni],
        ['fp', node.clientFingerprint],
        ['alpn', node.alpn?.join(',')],
        ['insecure', node.skipCertVerify ? '1' : undefined],
        ['pinSHA256', node.fingerprint],
      ])
      return `anytls://${encodeURIComponent(node.password)}@${host}:${node.port}${query}#${tag}`
    }

    case 'wireguard': {
      const addresses = [node.ip, ...(node.ipv6 ? [node.ipv6] : [])].join(',')
      const query = buildQuery([
        ['publickey', node.publicKey],
        ['address', addresses],
        ['presharedkey', node.preSharedKey],
        ['reserved', node.reserved?.length ? node.reserved.join(',') : undefined],
        ['mtu', node.mtu ? String(node.mtu) : undefined],
      ])
      return `wireguard://${encodeURIComponent(node.privateKey)}@${host}:${node.port}${query}#${tag}`
    }

    case 'socks5': {
      const auth = node.username
        ? node.password
          ? `${encodeURIComponent(node.username)}:${encodeURIComponent(node.password)}@`
          : `${encodeURIComponent(node.username)}@`
        : ''
      const query = buildQuery([
        ['tls', node.tls ? '1' : undefined],
        ['sni', node.sni],
        ['allowInsecure', node.skipCertVerify ? '1' : undefined],
        ['pinSHA256', node.fingerprint],
      ])
      return `socks5://${auth}${host}:${node.port}${query}#${tag}`
    }

    case 'http': {
      const scheme = node.tls ? 'https' : 'http'
      const auth = node.username
        ? node.password
          ? `${encodeURIComponent(node.username)}:${encodeURIComponent(node.password)}@`
          : `${encodeURIComponent(node.username)}@`
        : ''
      const query = buildQuery([
        ['sni', node.sni],
        ['allowInsecure', node.skipCertVerify ? '1' : undefined],
        ['pinSHA256', node.fingerprint],
      ])
      return `${scheme}://${auth}${host}:${node.port}${query}#${tag}`
    }
  }
}

export const getNodeDuplicateKey = (node: ProxyNode): string => {
  const base = `${node.type}|${node.server.trim().toLowerCase()}|${node.port}`
  switch (node.type) {
    case 'vless':
      return `${base}|${node.uuid}|${node.network}|${node.servername ?? ''}|${node.realityPublicKey ?? ''}|${node.fingerprint ?? ''}|${node.wsPath ?? node.httpUpgradePath ?? node.xhttpPath ?? node.h2Path ?? node.grpcServiceName ?? ''}|${node.xhttpMode ?? ''}`
    case 'trojan':
      return `${base}|${node.password}|${node.network}|${node.sni ?? ''}|${node.fingerprint ?? ''}|${node.wsPath ?? node.httpUpgradePath ?? node.xhttpPath ?? node.h2Path ?? node.grpcServiceName ?? ''}|${node.xhttpMode ?? ''}`
    case 'vmess':
      return `${base}|${node.uuid}|${node.network}|${node.servername ?? ''}|${node.fingerprint ?? ''}|${node.wsPath ?? node.httpUpgradePath ?? node.xhttpPath ?? node.h2Path ?? node.grpcServiceName ?? ''}|${node.xhttpMode ?? ''}`
    case 'ss':
      return `${base}|${node.cipher}|${node.password}|${node.plugin ?? ''}`
    case 'hysteria2':
      return `${base}|${node.password}|${node.sni ?? ''}|${node.fingerprint ?? ''}|${node.obfs ?? ''}|${node.ports ?? ''}`
    case 'tuic':
      return `${base}|${node.uuid}|${node.password}|${node.sni ?? ''}|${node.fingerprint ?? ''}`
    case 'anytls':
      return `${base}|${node.password}|${node.sni ?? ''}|${node.fingerprint ?? ''}`
    case 'wireguard':
      return `${base}|${node.publicKey}|${node.ip}`
    case 'socks5':
    case 'http':
      return `${base}|${node.username ?? ''}|${node.password ?? ''}|${node.tls ? 'tls' : ''}|${node.fingerprint ?? ''}`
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

const URI_SCHEME_PATTERN =
  /^(vless|trojan|ss|vmess|hysteria2|hy2|tuic|anytls|wireguard|wg|socks5|socks|https?):\/\//i

const importUriLines = (text: string): { nodes: ProxyNode[]; errors: string[] } => {
  const nodes: ProxyNode[] = []
  const errors: string[] = []
  text.split(/\r?\n/).forEach((line, idx) => {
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

  if (URI_SCHEME_PATTERN.test(trimmed)) {
    return importUriLines(trimmed)
  }

  if (!trimmed.includes('://')) {
    const decoded = decodeBase64Utf8(trimmed)
    if (decoded && URI_SCHEME_PATTERN.test(decoded.trim())) {
      return importUriLines(decoded)
    }
  }

  return importUriLines(trimmed)
}
