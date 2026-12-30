import { decodeBase64Utf8, encodeBase64Utf8, formatUriHost, stripIpv6Brackets } from './base64'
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
    const pqRaw =
      params.get('support-x25519mlkem768') ??
      params.get('support_x25519mlkem768') ??
      params.get('x25519mlkem768')
    if (parseBoolParam(pqRaw)) {
      node.supportX25519Mlkem768 = true
    }
  }

  const encryption = asNonEmpty(params.get('encryption'))
  if (encryption && encryption.toLowerCase() !== 'none') {
    node.encryption = encryption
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
    const pluginRaw = asNonEmpty(new URLSearchParams(queryStr).get('plugin'))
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
    tls: typeof json.tls === 'string' ? json.tls.toLowerCase() === 'tls' : json.tls === true,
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
  const url = parseUrlSafe(raw.replace(/^hy2:\/\//i, 'hysteria2://'))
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
        ['encryption', node.encryption || 'none'],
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
          'support-x25519mlkem768',
          node.realityPublicKey && node.supportX25519Mlkem768 ? 'true' : undefined,
        ],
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

const URI_SCHEME_PATTERN = /^(vless|trojan|ss|vmess|hysteria2|hy2|tuic):\/\//i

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

  if (!trimmed.includes(':') && !trimmed.includes(' ')) {
    const decoded = decodeBase64Utf8(trimmed)
    if (decoded && URI_SCHEME_PATTERN.test(decoded.trim())) {
      return importUriLines(decoded)
    }
  }

  return importUriLines(trimmed)
}
