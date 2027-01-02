import { XHTTP_MODES, generateId } from '@shared/schema'
import type {
  AnytlsNode,
  HttpProxyNode,
  Hysteria2Node,
  ProxyNode,
  ProxyProtocol,
  ShadowsocksNode,
  Socks5Node,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
  WireguardNode,
} from '@shared/types'
import { t } from './i18n'
import { createModal } from './modal'

type NodeBase = {
  id: string
  name: string
  server: string
  port: number
  enabled: boolean
  udp?: boolean
}

type CollectResult =
  | { ok: true; node: ProxyNode }
  | { ok: false; error: string; field?: HTMLElement }

type BaseResult = { ok: true; base: NodeBase } | { ok: false; error: string; field?: HTMLElement }

const parseAlpnInput = (value: string): string[] | undefined => {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const parseReservedInput = (
  value: string,
): { ok: true; value?: number[] } | { ok: false; error: string } => {
  const trimmed = value.trim()
  if (!trimmed) return { ok: true }
  const parts = trimmed.split(',').map((s) => s.trim())
  const nums: number[] = []
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return { ok: false, error: t.nodes.invalidReserved }
    const n = Number.parseInt(p, 10)
    if (n < 0 || n > 255) return { ok: false, error: t.nodes.invalidReserved }
    nums.push(n)
  }
  return { ok: true, value: nums }
}

const makeSectionTitle = (text: string): HTMLDivElement => {
  const el = document.createElement('div')
  el.className = 'node-form-section-title form-field--full'
  el.textContent = text
  return el
}

const makeField = (labelText: string, input: HTMLElement, fullWidth = false) => {
  const wrap = document.createElement('label')
  wrap.className = `form-field${fullWidth ? ' form-field--full' : ''}`
  const span = document.createElement('span')
  span.className = 'form-label'
  span.textContent = labelText
  wrap.append(span, input)
  return wrap
}

const makeCheckbox = (labelText: string, checked: boolean, fullWidth = false) => {
  const wrap = document.createElement('label')
  wrap.className = `form-checkbox${fullWidth ? ' form-field--full' : ''}`
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.checked = checked
  const span = document.createElement('span')
  span.textContent = labelText
  wrap.append(input, span)
  return { wrap, input }
}

const makeInput = (value = '', placeholder = '', type = 'text', listId?: string) => {
  const input = document.createElement('input')
  input.type = type
  input.value = value
  input.placeholder = placeholder
  if (listId) input.setAttribute('list', listId)
  return input
}

const makeTextarea = (value = '', placeholder = '', rows = 3) => {
  const area = document.createElement('textarea')
  area.value = value
  area.placeholder = placeholder
  area.rows = rows
  area.className = 'rules-textarea'
  return area
}

const makeSelect = (options: ReadonlyArray<readonly [string, string]>, value: string) => {
  const select = document.createElement('select')
  for (const [val, label] of options) select.append(new Option(label, val))
  select.value = value
  return select
}

const makeDatalist = (id: string, items: readonly string[]): HTMLDataListElement => {
  const dl = document.createElement('datalist')
  dl.id = id
  for (const item of items) {
    const opt = document.createElement('option')
    opt.value = item
    dl.append(opt)
  }
  return dl
}

const TRANSPORT_OPTIONS: ReadonlyArray<readonly [TransportNetwork, string]> = [
  ['tcp', 'TCP'],
  ['ws', 'WebSocket (ws)'],
  ['grpc', 'gRPC'],
  ['httpupgrade', 'HTTPUpgrade'],
  ['xhttp', 'XHTTP (SplitHTTP)'],
  ['h2', 'HTTP/2 (h2)'],
]

type TransportNodeLike = VlessNode | TrojanNode | VmessNode

const createTransportControls = (src?: TransportNodeLike) => {
  const network = makeSelect(TRANSPORT_OPTIONS, src?.network ?? 'tcp')

  const wsPath = makeInput(src?.wsPath ?? '', '/ws')
  const wsHost = makeInput(src?.wsHost ?? '', 'host.example.com')
  const huPath = makeInput(src?.httpUpgradePath ?? '', '/httpupgrade')
  const huHost = makeInput(src?.httpUpgradeHost ?? '', 'host.example.com')
  const grpcService = makeInput(src?.grpcServiceName ?? '', 'grpc-service')
  const xhttpPath = makeInput(src?.xhttpPath ?? '', '/xhttp')
  const xhttpHost = makeInput(src?.xhttpHost ?? '', 'host.example.com')
  const xhttpMode = makeSelect(
    XHTTP_MODES.map((m) => [m, m] as const),
    src?.xhttpMode && (XHTTP_MODES as readonly string[]).includes(src.xhttpMode)
      ? src.xhttpMode
      : 'auto',
  )
  const xhttpExtra = makeTextarea(src?.xhttpExtra ?? '', '{"xPaddingBytes":"100-1000"}', 3)
  const h2Path = makeInput(src?.h2Path ?? '', '/h2')
  const h2Host = makeInput(src?.h2Host ?? '', 'host1.example.com,host2.example.com')

  const wsPathWrap = makeField(t.nodes.wsPathLabel, wsPath)
  const wsHostWrap = makeField(t.nodes.wsHostLabel, wsHost)
  const huPathWrap = makeField(t.nodes.wsPathLabel, huPath)
  const huHostWrap = makeField(t.nodes.wsHostLabel, huHost)
  const grpcWrap = makeField(t.nodes.grpcServiceLabel, grpcService, true)
  const xhttpPathWrap = makeField(t.nodes.xhttpPathLabel, xhttpPath)
  const xhttpHostWrap = makeField(t.nodes.xhttpHostLabel, xhttpHost)
  const xhttpModeWrap = makeField(t.nodes.xhttpModeLabel, xhttpMode)
  const xhttpExtraWrap = makeField(t.nodes.xhttpExtraLabel, xhttpExtra, true)
  const h2PathWrap = makeField(t.nodes.h2PathLabel, h2Path)
  const h2HostWrap = makeField(t.nodes.h2HostLabel, h2Host)

  const sync = () => {
    const net = network.value as TransportNetwork
    wsPathWrap.hidden = net !== 'ws'
    wsHostWrap.hidden = net !== 'ws'
    huPathWrap.hidden = net !== 'httpupgrade'
    huHostWrap.hidden = net !== 'httpupgrade'
    grpcWrap.hidden = net !== 'grpc'
    xhttpPathWrap.hidden = net !== 'xhttp'
    xhttpHostWrap.hidden = net !== 'xhttp'
    xhttpModeWrap.hidden = net !== 'xhttp'
    xhttpExtraWrap.hidden = net !== 'xhttp'
    h2PathWrap.hidden = net !== 'h2'
    h2HostWrap.hidden = net !== 'h2'
  }
  network.addEventListener('change', sync)
  sync()

  return {
    network,
    networkWrap: makeField(t.nodes.networkLabel, network),
    fields: [
      wsPathWrap,
      wsHostWrap,
      huPathWrap,
      huHostWrap,
      grpcWrap,
      xhttpPathWrap,
      xhttpHostWrap,
      xhttpModeWrap,
      xhttpExtraWrap,
      h2PathWrap,
      h2HostWrap,
    ],
    sync,
    apply(
      node: TransportNodeLike,
    ): { ok: true } | { ok: false; error: string; field: HTMLElement } {
      const net = network.value as TransportNetwork
      node.network = net
      if (net === 'ws') {
        if (wsPath.value.trim()) node.wsPath = wsPath.value.trim()
        if (wsHost.value.trim()) node.wsHost = wsHost.value.trim()
      } else if (net === 'httpupgrade') {
        if (huPath.value.trim()) node.httpUpgradePath = huPath.value.trim()
        if (huHost.value.trim()) node.httpUpgradeHost = huHost.value.trim()
      } else if (net === 'grpc') {
        if (grpcService.value.trim()) node.grpcServiceName = grpcService.value.trim()
      } else if (net === 'xhttp') {
        if (xhttpPath.value.trim()) node.xhttpPath = xhttpPath.value.trim()
        if (xhttpHost.value.trim()) node.xhttpHost = xhttpHost.value.trim()
        if (xhttpMode.value) node.xhttpMode = xhttpMode.value
        const extra = xhttpExtra.value.trim()
        if (extra) {
          try {
            const parsed: unknown = JSON.parse(extra)
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              return { ok: false, error: t.nodes.invalidXhttpExtra, field: xhttpExtra }
            }
            node.xhttpExtra = extra
          } catch {
            return { ok: false, error: t.nodes.invalidXhttpExtra, field: xhttpExtra }
          }
        }
      } else if (net === 'h2') {
        if (h2Path.value.trim()) node.h2Path = h2Path.value.trim()
        if (h2Host.value.trim()) node.h2Host = h2Host.value.trim()
      }
      return { ok: true }
    },
  }
}

const buildProtocolFields = (
  protocol: ProxyProtocol,
  existing: ProxyNode | undefined,
  container: HTMLElement,
  readBase: () => BaseResult,
  ids: {
    fpList: string
    ssCipherList: string
    vmessCipherList: string
    hy2ObfsList: string
    tuicCcList: string
    tuicUdpList: string
  },
): (() => CollectResult) => {
  container.innerHTML = ''
  const src = existing?.type === protocol ? existing : undefined

  if (protocol === 'vless') {
    const vless = src as VlessNode | undefined
    const uuid = makeInput(vless?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
    const encryption = makeInput(vless?.encryption ?? '', 'none 或 mlkem768x25519plus...')
    const transport = createTransportControls(vless)
    const packetEncoding = makeInput(vless?.packetEncoding ?? '', 'xudp')
    const flow = makeInput(vless?.flow ?? '', 'xtls-rprx-vision')
    const tlsCheck = makeCheckbox(t.nodes.tlsLabel, vless?.tls ?? true)
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, vless?.skipCertVerify ?? false)
    const sni = makeInput(vless?.servername ?? '', 'example.com')
    const certFp = makeInput(vless?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const fp = makeInput(
      vless?.clientFingerprint ?? 'chrome',
      'chrome / edge / firefox',
      'text',
      ids.fpList,
    )
    const alpn = makeInput(vless?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const pk = makeInput(vless?.realityPublicKey ?? '', '留空表示普通 TLS')
    const sid = makeInput(vless?.realityShortId ?? '', '可选')
    const supportPqCheck = makeCheckbox(
      t.nodes.supportX25519Mlkem768Label,
      vless?.supportX25519Mlkem768 ?? false,
      true,
    )

    const flowWrap = makeField(t.nodes.flowLabel, flow)
    const sniWrap = makeField(t.nodes.sniLabel, sni)
    const certFpWrap = makeField(t.nodes.certFpLabel, certFp, true)
    const fpWrap = makeField(t.nodes.fpLabel, fp)
    const alpnWrap = makeField(t.nodes.alpnLabel, alpn)
    const pkWrap = makeField(t.nodes.realityPkLabel, pk)
    const sidWrap = makeField(t.nodes.realitySidLabel, sid)

    const syncVisibility = () => {
      const net = transport.network.value as TransportNetwork
      const isTls = tlsCheck.input.checked
      const hasReality = Boolean(pk.value.trim())
      flowWrap.hidden = net !== 'tcp'
      sniWrap.hidden = !isTls
      certFpWrap.hidden = !isTls || hasReality
      fpWrap.hidden = !isTls
      alpnWrap.hidden = !isTls
      skipCert.wrap.hidden = !isTls
      pkWrap.hidden = !isTls
      sidWrap.hidden = !isTls
      supportPqCheck.wrap.hidden = !(isTls && hasReality)
    }

    pk.addEventListener('input', () => {
      if (pk.value.trim() && !tlsCheck.input.checked) tlsCheck.input.checked = true
      syncVisibility()
    })
    transport.network.addEventListener('change', syncVisibility)
    tlsCheck.input.addEventListener('change', syncVisibility)
    syncVisibility()

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.uuidLabel, uuid, true),
      makeField(t.nodes.encryptionLabel, encryption, true),
      makeSectionTitle(t.nodes.sectionTransport),
      transport.networkWrap,
      makeField(t.nodes.packetEncodingLabel, packetEncoding),
      flowWrap,
      ...transport.fields,
      makeSectionTitle(t.nodes.sectionSecurity),
      tlsCheck.wrap,
      skipCert.wrap,
      sniWrap,
      fpWrap,
      alpnWrap,
      certFpWrap,
      pkWrap,
      sidWrap,
      supportPqCheck.wrap,
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!uuid.value.trim()) return { ok: false, error: t.nodes.invalidUuid, field: uuid }
      const hasReality = Boolean(pk.value.trim())
      const useTls = tlsCheck.input.checked || hasReality
      const node: VlessNode = {
        ...b.base,
        type: 'vless',
        uuid: uuid.value.trim(),
        network: transport.network.value as TransportNetwork,
        tls: useTls,
      }
      if (node.network === 'tcp' && flow.value.trim()) node.flow = flow.value.trim()
      const enc = encryption.value.trim()
      if (enc && enc.toLowerCase() !== 'none') node.encryption = enc
      if (useTls) {
        if (sni.value.trim()) node.servername = sni.value.trim()
        node.skipCertVerify = skipCert.input.checked
        if (!hasReality && certFp.value.trim()) node.fingerprint = certFp.value.trim()
        if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
        const alpnList = parseAlpnInput(alpn.value)
        if (alpnList) node.alpn = alpnList
        if (hasReality) {
          node.realityPublicKey = pk.value.trim()
          if (sid.value.trim()) node.realityShortId = sid.value.trim()
          if (supportPqCheck.input.checked) node.supportX25519Mlkem768 = true
          else if (vless?.supportX25519Mlkem768 === true) node.supportX25519Mlkem768 = false
        }
      }
      const tr = transport.apply(node)
      if (!tr.ok) return tr
      if (packetEncoding.value.trim()) node.packetEncoding = packetEncoding.value.trim()
      return { ok: true, node }
    }
  }

  if (protocol === 'ss') {
    const ss = src as ShadowsocksNode | undefined
    const cipher = makeInput(
      ss?.cipher ?? 'aes-256-gcm',
      'aes-256-gcm / 2022-blake3-aes-128-gcm',
      'text',
      ids.ssCipherList,
    )
    const password = makeInput(ss?.password ?? '', '密码')
    const plugin = makeInput(ss?.plugin ?? '', 'obfs-local / v2ray-plugin')
    const pluginOpts = makeInput(ss?.pluginOpts ?? '', 'obfs=http;obfs-host=example.com')

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.cipherLabel, cipher),
      makeField(t.nodes.passwordLabel, password),
      makeSectionTitle(t.nodes.sectionTransport),
      makeField(t.nodes.pluginLabel, plugin),
      makeField(t.nodes.pluginOptsLabel, pluginOpts),
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!cipher.value.trim()) return { ok: false, error: t.nodes.invalidCipher, field: cipher }
      if (!password.value) return { ok: false, error: t.nodes.invalidPassword, field: password }
      const node: ShadowsocksNode = {
        ...b.base,
        type: 'ss',
        cipher: cipher.value.trim(),
        password: password.value,
      }
      if (plugin.value.trim()) node.plugin = plugin.value.trim()
      if (pluginOpts.value.trim()) node.pluginOpts = pluginOpts.value.trim()
      return { ok: true, node }
    }
  }

  if (protocol === 'trojan') {
    const trojan = src as TrojanNode | undefined
    const password = makeInput(trojan?.password ?? '', '密码')
    const transport = createTransportControls(trojan)
    const sni = makeInput(trojan?.sni ?? '', 'example.com')
    const certFp = makeInput(trojan?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const fp = makeInput(trojan?.clientFingerprint ?? '', 'chrome', 'text', ids.fpList)
    const alpn = makeInput(trojan?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, trojan?.skipCertVerify ?? false)

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.passwordLabel, password, true),
      makeSectionTitle(t.nodes.sectionTransport),
      transport.networkWrap,
      ...transport.fields,
      makeSectionTitle(t.nodes.sectionSecurity),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.fpLabel, fp),
      makeField(t.nodes.alpnLabel, alpn),
      makeField(t.nodes.certFpLabel, certFp, true),
      skipCert.wrap,
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!password.value) return { ok: false, error: t.nodes.invalidPassword, field: password }
      const node: TrojanNode = {
        ...b.base,
        type: 'trojan',
        password: password.value,
        network: transport.network.value as TransportNetwork,
      }
      if (sni.value.trim()) node.sni = sni.value.trim()
      node.skipCertVerify = skipCert.input.checked
      if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
      if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      const tr = transport.apply(node)
      if (!tr.ok) return tr
      return { ok: true, node }
    }
  }

  if (protocol === 'vmess') {
    const vmess = src as VmessNode | undefined
    const uuid = makeInput(vmess?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
    const alterId = makeInput(String(vmess?.alterId ?? 0), '0', 'number')
    const cipher = makeInput(
      vmess?.cipher ?? 'auto',
      'auto / aes-128-gcm',
      'text',
      ids.vmessCipherList,
    )
    const transport = createTransportControls(vmess)
    const tlsCheck = makeCheckbox(t.nodes.tlsLabel, vmess?.tls ?? false)
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, vmess?.skipCertVerify ?? false)
    const sni = makeInput(vmess?.servername ?? '', 'example.com')
    const certFp = makeInput(vmess?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const fp = makeInput(vmess?.clientFingerprint ?? '', 'chrome', 'text', ids.fpList)
    const alpn = makeInput(vmess?.alpn?.join(',') ?? '', 'h2,http/1.1')

    const sniWrap = makeField(t.nodes.sniLabel, sni)
    const certFpWrap = makeField(t.nodes.certFpLabel, certFp, true)
    const fpWrap = makeField(t.nodes.fpLabel, fp)
    const alpnWrap = makeField(t.nodes.alpnLabel, alpn)

    const syncVisibility = () => {
      const isTls = tlsCheck.input.checked
      sniWrap.hidden = !isTls
      certFpWrap.hidden = !isTls
      fpWrap.hidden = !isTls
      alpnWrap.hidden = !isTls
      skipCert.wrap.hidden = !isTls
    }
    tlsCheck.input.addEventListener('change', syncVisibility)
    syncVisibility()

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.uuidLabel, uuid, true),
      makeField(t.nodes.alterIdLabel, alterId),
      makeField(t.nodes.cipherLabel, cipher),
      makeSectionTitle(t.nodes.sectionTransport),
      transport.networkWrap,
      ...transport.fields,
      makeSectionTitle(t.nodes.sectionSecurity),
      tlsCheck.wrap,
      skipCert.wrap,
      sniWrap,
      fpWrap,
      alpnWrap,
      certFpWrap,
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!uuid.value.trim()) return { ok: false, error: t.nodes.invalidUuid, field: uuid }
      const aid = Number.parseInt(alterId.value, 10)
      const node: VmessNode = {
        ...b.base,
        type: 'vmess',
        uuid: uuid.value.trim(),
        alterId: Number.isInteger(aid) && aid >= 0 ? aid : 0,
        cipher: cipher.value.trim() || 'auto',
        network: transport.network.value as TransportNetwork,
        tls: tlsCheck.input.checked,
      }
      if (tlsCheck.input.checked) {
        if (sni.value.trim()) node.servername = sni.value.trim()
        node.skipCertVerify = skipCert.input.checked
        if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
        if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
        const alpnList = parseAlpnInput(alpn.value)
        if (alpnList) node.alpn = alpnList
      }
      const tr = transport.apply(node)
      if (!tr.ok) return tr
      return { ok: true, node }
    }
  }

  if (protocol === 'hysteria2') {
    const hy2 = src as Hysteria2Node | undefined
    const password = makeInput(hy2?.password ?? '', '密码')
    const sni = makeInput(hy2?.sni ?? '', 'example.com')
    const certFp = makeInput(hy2?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const alpn = makeInput(hy2?.alpn?.join(',') ?? '', 'h3')
    const obfs = makeInput(hy2?.obfs ?? '', 'salamander', 'text', ids.hy2ObfsList)
    const obfsPassword = makeInput(hy2?.obfsPassword ?? '', '可选')
    const ports = makeInput(hy2?.ports ?? '', '20000-40000')
    const hopInterval = makeInput(
      hy2?.hopInterval !== undefined ? String(hy2.hopInterval) : '',
      '30',
      'number',
    )
    const up = makeInput(hy2?.up ?? '', '100 Mbps')
    const down = makeInput(hy2?.down ?? '', '100 Mbps')
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, hy2?.skipCertVerify ?? false)

    const obfsPwWrap = makeField(t.nodes.obfsPasswordLabel, obfsPassword)
    const syncVisibility = () => {
      const val = obfs.value.trim().toLowerCase()
      obfsPwWrap.hidden = !val || val === 'none'
    }
    obfs.addEventListener('input', syncVisibility)
    syncVisibility()

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.passwordLabel, password, true),
      makeSectionTitle(t.nodes.sectionTransport),
      makeField(t.nodes.obfsLabel, obfs),
      obfsPwWrap,
      makeField(t.nodes.portsLabel, ports),
      makeField(t.nodes.hopIntervalLabel, hopInterval),
      makeField(t.nodes.upLabel, up),
      makeField(t.nodes.downLabel, down),
      makeSectionTitle(t.nodes.sectionSecurity),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.alpnLabel, alpn),
      makeField(t.nodes.certFpLabel, certFp, true),
      skipCert.wrap,
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!password.value) return { ok: false, error: t.nodes.invalidPassword, field: password }
      const node: Hysteria2Node = {
        ...b.base,
        udp: true,
        type: 'hysteria2',
        password: password.value,
      }
      if (sni.value.trim()) node.sni = sni.value.trim()
      node.skipCertVerify = skipCert.input.checked
      if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      const obfsVal = obfs.value.trim()
      if (obfsVal && obfsVal.toLowerCase() !== 'none') {
        node.obfs = obfsVal
        if (obfsPassword.value.trim()) node.obfsPassword = obfsPassword.value.trim()
      }
      if (ports.value.trim()) node.ports = ports.value.trim()
      const hop = Number.parseInt(hopInterval.value.trim(), 10)
      if (Number.isInteger(hop) && hop > 0) node.hopInterval = hop
      if (up.value.trim()) node.up = up.value.trim()
      if (down.value.trim()) node.down = down.value.trim()
      return { ok: true, node }
    }
  }

  if (protocol === 'tuic') {
    const tuic = src as TuicNode | undefined
    const uuid = makeInput(tuic?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
    const password = makeInput(tuic?.password ?? '', '密码')
    const sni = makeInput(tuic?.sni ?? '', 'example.com')
    const certFp = makeInput(tuic?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const alpn = makeInput(tuic?.alpn?.join(',') ?? '', 'h3')
    const cc = makeInput(
      tuic?.congestionController ?? 'bbr',
      'bbr / cubic / new_reno',
      'text',
      ids.tuicCcList,
    )
    const udpMode = makeInput(
      tuic?.udpRelayMode ?? 'native',
      'native / quic',
      'text',
      ids.tuicUdpList,
    )
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, tuic?.skipCertVerify ?? false)
    const reduceRtt = makeCheckbox(t.nodes.reduceRttLabel, tuic?.reduceRtt ?? false)

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.uuidLabel, uuid),
      makeField(t.nodes.passwordLabel, password),
      makeSectionTitle(t.nodes.sectionTransport),
      makeField(t.nodes.ccLabel, cc),
      makeField(t.nodes.udpModeLabel, udpMode),
      reduceRtt.wrap,
      makeSectionTitle(t.nodes.sectionSecurity),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.alpnLabel, alpn),
      makeField(t.nodes.certFpLabel, certFp, true),
      skipCert.wrap,
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!uuid.value.trim()) return { ok: false, error: t.nodes.invalidUuid, field: uuid }
      const node: TuicNode = {
        ...b.base,
        udp: true,
        type: 'tuic',
        uuid: uuid.value.trim(),
        password: password.value,
      }
      if (sni.value.trim()) node.sni = sni.value.trim()
      node.skipCertVerify = skipCert.input.checked
      if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      if (cc.value.trim()) node.congestionController = cc.value.trim()
      if (udpMode.value.trim()) node.udpRelayMode = udpMode.value.trim()
      if (reduceRtt.input.checked) node.reduceRtt = true
      return { ok: true, node }
    }
  }

  if (protocol === 'anytls') {
    const anytls = src as AnytlsNode | undefined
    const password = makeInput(anytls?.password ?? '', '密码')
    const sni = makeInput(anytls?.sni ?? '', 'example.com')
    const certFp = makeInput(anytls?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
    const fp = makeInput(anytls?.clientFingerprint ?? '', 'chrome', 'text', ids.fpList)
    const alpn = makeInput(anytls?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, anytls?.skipCertVerify ?? false)
    const idleCheck = makeInput(
      anytls?.idleSessionCheckInterval !== undefined ? String(anytls.idleSessionCheckInterval) : '',
      '30',
      'number',
    )
    const idleTimeout = makeInput(
      anytls?.idleSessionTimeout !== undefined ? String(anytls.idleSessionTimeout) : '',
      '30',
      'number',
    )
    const minIdle = makeInput(
      anytls?.minIdleSession !== undefined ? String(anytls.minIdleSession) : '',
      '0',
      'number',
    )

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.passwordLabel, password, true),
      makeSectionTitle(t.nodes.sectionSecurity),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.fpLabel, fp),
      makeField(t.nodes.alpnLabel, alpn),
      makeField(t.nodes.certFpLabel, certFp, true),
      skipCert.wrap,
      makeSectionTitle(t.nodes.sectionTransport),
      makeField(t.nodes.anytlsIdleCheckLabel, idleCheck),
      makeField(t.nodes.anytlsIdleTimeoutLabel, idleTimeout),
      makeField(t.nodes.anytlsMinIdleLabel, minIdle),
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!password.value) return { ok: false, error: t.nodes.invalidPassword, field: password }
      const node: AnytlsNode = {
        ...b.base,
        type: 'anytls',
        password: password.value,
      }
      if (sni.value.trim()) node.sni = sni.value.trim()
      node.skipCertVerify = skipCert.input.checked
      if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
      if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      const ic = Number.parseInt(idleCheck.value.trim(), 10)
      if (Number.isInteger(ic) && ic > 0) node.idleSessionCheckInterval = ic
      const it = Number.parseInt(idleTimeout.value.trim(), 10)
      if (Number.isInteger(it) && it > 0) node.idleSessionTimeout = it
      const mi = Number.parseInt(minIdle.value.trim(), 10)
      if (Number.isInteger(mi) && mi >= 0) node.minIdleSession = mi
      return { ok: true, node }
    }
  }

  if (protocol === 'wireguard') {
    const wg = src as WireguardNode | undefined
    const privateKey = makeInput(wg?.privateKey ?? '', 'Base64 Private Key')
    const publicKey = makeInput(wg?.publicKey ?? '', 'Base64 Peer Public Key')
    const psk = makeInput(wg?.preSharedKey ?? '', '可选')
    const ip = makeInput(wg?.ip ?? '', '172.16.0.2/32')
    const ipv6 = makeInput(wg?.ipv6 ?? '', 'fd01::2/128')
    const reserved = makeInput(wg?.reserved?.join(',') ?? '', '0,0,0')
    const mtu = makeInput(wg?.mtu !== undefined ? String(wg.mtu) : '', '1280', 'number')

    container.append(
      makeSectionTitle(t.nodes.sectionAuth),
      makeField(t.nodes.wgPrivateKeyLabel, privateKey, true),
      makeField(t.nodes.wgPublicKeyLabel, publicKey, true),
      makeField(t.nodes.wgPskLabel, psk, true),
      makeSectionTitle(t.nodes.sectionTransport),
      makeField(t.nodes.wgIpLabel, ip),
      makeField(t.nodes.wgIpv6Label, ipv6),
      makeField(t.nodes.wgReservedLabel, reserved),
      makeField(t.nodes.wgMtuLabel, mtu),
    )

    return () => {
      const b = readBase()
      if (!b.ok) return b
      if (!privateKey.value.trim()) {
        return { ok: false, error: t.nodes.invalidWgKeys, field: privateKey }
      }
      if (!publicKey.value.trim()) {
        return { ok: false, error: t.nodes.invalidWgKeys, field: publicKey }
      }
      if (!ip.value.trim()) return { ok: false, error: t.nodes.invalidWgKeys, field: ip }
      const resParsed = parseReservedInput(reserved.value)
      if (!resParsed.ok) return { ok: false, error: resParsed.error, field: reserved }
      let mtuNum: number | undefined
      if (mtu.value.trim()) {
        const parsed = Number.parseInt(mtu.value.trim(), 10)
        if (!Number.isInteger(parsed) || parsed < 576 || parsed > 65535) {
          return { ok: false, error: t.nodes.invalidMtu, field: mtu }
        }
        mtuNum = parsed
      }
      const node: WireguardNode = {
        ...b.base,
        udp: true,
        type: 'wireguard',
        privateKey: privateKey.value.trim(),
        publicKey: publicKey.value.trim(),
        ip: ip.value.trim(),
      }
      if (ipv6.value.trim()) node.ipv6 = ipv6.value.trim()
      if (psk.value.trim()) node.preSharedKey = psk.value.trim()
      if (resParsed.value?.length) node.reserved = resParsed.value
      if (mtuNum !== undefined) node.mtu = mtuNum
      return { ok: true, node }
    }
  }

  // socks5 or http
  const isHttp = protocol === 'http'
  const proxy = src as Socks5Node | HttpProxyNode | undefined
  const username = makeInput(proxy?.username ?? '', '留空表示无认证')
  const password = makeInput(proxy?.password ?? '', '留空表示无认证')
  const tlsCheck = makeCheckbox(t.nodes.tlsLabel, proxy?.tls ?? false)
  const sni = makeInput(proxy?.sni ?? '', 'example.com')
  const certFp = makeInput(proxy?.fingerprint ?? '', 'AA:BB:CC:... 或 SHA256')
  const skipCert = makeCheckbox(t.nodes.skipCertLabel, proxy?.skipCertVerify ?? false)

  const sniWrap = makeField(t.nodes.sniLabel, sni)
  const certFpWrap = makeField(t.nodes.certFpLabel, certFp, true)
  const syncVisibility = () => {
    const isTls = tlsCheck.input.checked
    sniWrap.hidden = !isTls || !isHttp
    certFpWrap.hidden = !isTls
    skipCert.wrap.hidden = !isTls
  }
  tlsCheck.input.addEventListener('change', syncVisibility)
  syncVisibility()

  container.append(
    makeSectionTitle(t.nodes.sectionAuth),
    makeField(t.nodes.usernameLabel, username),
    makeField(t.nodes.passwordLabel, password),
    makeSectionTitle(t.nodes.sectionSecurity),
    tlsCheck.wrap,
    skipCert.wrap,
    sniWrap,
    certFpWrap,
  )

  return () => {
    const b = readBase()
    if (!b.ok) return b
    if (isHttp) {
      const node: HttpProxyNode = {
        id: b.base.id,
        name: b.base.name,
        server: b.base.server,
        port: b.base.port,
        enabled: b.base.enabled,
        type: 'http',
      }
      if (username.value.trim()) node.username = username.value.trim()
      if (password.value) node.password = password.value
      if (tlsCheck.input.checked) {
        node.tls = true
        if (sni.value.trim()) node.sni = sni.value.trim()
        node.skipCertVerify = skipCert.input.checked
        if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
      }
      return { ok: true, node }
    }
    const node: Socks5Node = {
      ...b.base,
      type: 'socks5',
    }
    if (username.value.trim()) node.username = username.value.trim()
    if (password.value) node.password = password.value
    if (tlsCheck.input.checked) {
      node.tls = true
      node.skipCertVerify = skipCert.input.checked
      if (certFp.value.trim()) node.fingerprint = certFp.value.trim()
    }
    return { ok: true, node }
  }
}

export const showNodeFormModal = (existing?: ProxyNode): Promise<ProxyNode | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (result: ProxyNode | null) => {
      if (settled) return
      settled = true
      modal.close()
      resolve(result)
    }

    const modal = createModal({
      title: existing ? t.nodes.editTitle : t.nodes.addTitle,
      large: true,
      onClose: () => finish(null),
    })

    const uid = Math.random().toString(36).slice(2, 8)
    const ids = {
      fpList: `fp-list-${uid}`,
      ssCipherList: `ss-cipher-${uid}`,
      vmessCipherList: `vmess-cipher-${uid}`,
      hy2ObfsList: `hy2-obfs-${uid}`,
      tuicCcList: `tuic-cc-${uid}`,
      tuicUdpList: `tuic-udp-${uid}`,
    }

    const datalists = [
      makeDatalist(ids.fpList, ['chrome', 'edge', 'firefox', 'safari', 'ios', 'android', 'random']),
      makeDatalist(ids.ssCipherList, [
        'aes-256-gcm',
        'aes-128-gcm',
        'chacha20-ietf-poly1305',
        '2022-blake3-aes-128-gcm',
        '2022-blake3-aes-256-gcm',
        '2022-blake3-chacha20-poly1305',
      ]),
      makeDatalist(ids.vmessCipherList, [
        'auto',
        'aes-128-gcm',
        'chacha20-poly1305',
        'none',
        'zero',
      ]),
      makeDatalist(ids.hy2ObfsList, ['salamander']),
      makeDatalist(ids.tuicCcList, ['bbr', 'cubic', 'new_reno']),
      makeDatalist(ids.tuicUdpList, ['native', 'quic']),
    ]

    const form = document.createElement('div')
    form.className = 'node-form-grid'

    const nameInput = makeInput(existing?.name ?? '', '例如：香港 IEPL 01')
    const typeSelect = makeSelect(
      [
        ['vless', 'VLESS'],
        ['ss', 'Shadowsocks (SS)'],
        ['trojan', 'Trojan'],
        ['vmess', 'VMess'],
        ['hysteria2', 'Hysteria2'],
        ['tuic', 'TUIC'],
        ['anytls', 'AnyTLS'],
        ['wireguard', 'WireGuard'],
        ['socks5', 'SOCKS5'],
        ['http', 'HTTP / HTTPS'],
      ],
      existing?.type ?? 'vless',
    )
    const serverInput = makeInput(existing?.server ?? '', 'example.com 或 IP')
    const portInput = makeInput(existing ? String(existing.port) : '443', '443', 'number')
    const udpCheck = makeCheckbox(t.nodes.udpLabel, existing?.udp ?? true)

    const dynamicFields = document.createElement('div')
    dynamicFields.className = 'node-form-grid form-field--full'

    const errEl = document.createElement('div')
    errEl.className = 'import-errors form-field--full'
    errEl.hidden = true

    form.append(
      makeSectionTitle(t.nodes.sectionBase),
      makeField(t.nodes.nameLabel, nameInput),
      makeField(t.nodes.typeLabel, typeSelect),
      makeField(t.nodes.serverLabel, serverInput),
      makeField(t.nodes.portLabel, portInput),
      udpCheck.wrap,
      dynamicFields,
      errEl,
      ...datalists,
    )
    modal.body.append(form)

    const clearValidation = () => {
      errEl.hidden = true
      errEl.textContent = ''
      form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'))
    }

    const syncUdpVisibility = () => {
      const p = typeSelect.value as ProxyProtocol
      const hideUdp = p === 'hysteria2' || p === 'tuic' || p === 'wireguard' || p === 'http'
      udpCheck.wrap.hidden = hideUdp
    }

    const readBase = (): BaseResult => {
      const name = nameInput.value.trim()
      if (!name) return { ok: false, error: t.nodes.invalidName, field: nameInput }
      const server = serverInput.value.trim()
      if (!server) return { ok: false, error: t.nodes.invalidServer, field: serverInput }
      const port = Number.parseInt(portInput.value, 10)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, error: t.nodes.invalidPort, field: portInput }
      }
      const p = typeSelect.value as ProxyProtocol
      const hideUdp = p === 'hysteria2' || p === 'tuic' || p === 'wireguard' || p === 'http'
      return {
        ok: true,
        base: {
          id: existing?.id ?? generateId(),
          name,
          server,
          port,
          enabled: existing?.enabled ?? true,
          ...(hideUdp ? {} : { udp: udpCheck.input.checked }),
        },
      }
    }

    let collect = buildProtocolFields(
      typeSelect.value as ProxyProtocol,
      existing,
      dynamicFields,
      readBase,
      ids,
    )
    syncUdpVisibility()

    typeSelect.addEventListener('change', () => {
      clearValidation()
      syncUdpVisibility()
      collect = buildProtocolFields(
        typeSelect.value as ProxyProtocol,
        existing,
        dynamicFields,
        readBase,
        ids,
      )
    })

    const submit = () => {
      clearValidation()
      const res = collect()
      if (!res.ok) {
        errEl.hidden = false
        errEl.textContent = res.error
        if (res.field) {
          res.field.classList.add('is-invalid')
          res.field.scrollIntoView({ behavior: 'smooth', block: 'center' })
          res.field.focus()
        }
        return
      }
      finish(res.node)
    }

    form.addEventListener('input', clearValidation)
    form.addEventListener('change', clearValidation)
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        submit()
      }
    })

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel
    cancelBtn.addEventListener('click', () => finish(null))

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.nodes.saveNode
    okBtn.addEventListener('click', submit)

    modal.footer.append(cancelBtn, okBtn)
    nameInput.focus()
  })
