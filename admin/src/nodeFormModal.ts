import { generateId } from '@shared/schema'
import type {
  Hysteria2Node,
  ProxyNode,
  ProxyProtocol,
  ShadowsocksNode,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
} from '@shared/types'
import { t } from './i18n'
import { createModal } from './modal'

const parseAlpnInput = (value: string): string[] | undefined => {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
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

const makeCheckbox = (labelText: string, checked: boolean) => {
  const wrap = document.createElement('label')
  wrap.className = 'form-checkbox'
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.checked = checked
  const span = document.createElement('span')
  span.textContent = labelText
  wrap.append(input, span)
  return { wrap, input }
}

const makeInput = (value = '', placeholder = '', type = 'text') => {
  const input = document.createElement('input')
  input.type = type
  input.value = value
  input.placeholder = placeholder
  return input
}

const makeSelect = (options: Array<[string, string]>, value: string) => {
  const select = document.createElement('select')
  for (const [val, label] of options) select.append(new Option(label, val))
  select.value = value
  return select
}

type NodeBase = {
  id: string
  name: string
  server: string
  port: number
  enabled: boolean
  udp: boolean
}

const buildProtocolFields = (
  protocol: ProxyProtocol,
  existing: ProxyNode | undefined,
  container: HTMLElement,
  readBase: () => NodeBase | null,
): (() => ProxyNode | null) => {
  container.innerHTML = ''
  const src = existing?.type === protocol ? existing : undefined

  if (protocol === 'vless') {
    const vless = src as VlessNode | undefined
    const uuid = makeInput(vless?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
    const network = makeSelect(
      [
        ['tcp', 'TCP'],
        ['ws', 'WebSocket (ws)'],
        ['grpc', 'gRPC'],
        ['httpupgrade', 'HTTPUpgrade'],
      ],
      vless?.network ?? 'tcp',
    )
    const tlsCheck = makeCheckbox(t.nodes.tlsLabel, vless?.tls ?? true)
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, vless?.skipCertVerify ?? false)
    const flow = makeInput(vless?.flow ?? '', 'xtls-rprx-vision')
    const sni = makeInput(vless?.servername ?? '', 'tesla.com')
    const fp = makeInput(vless?.clientFingerprint ?? 'chrome', 'chrome / edge / firefox')
    const alpn = makeInput(vless?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const pk = makeInput(vless?.realityPublicKey ?? '', '留空表示普通 TLS')
    const sid = makeInput(vless?.realityShortId ?? '', '可选')
    const supportPqCheck = makeCheckbox(
      t.nodes.supportX25519Mlkem768Label,
      vless?.supportX25519Mlkem768 ?? false,
    )
    const encryption = makeInput(vless?.encryption ?? '', 'none 或 mlkem768x25519plus...')
    const wsPath = makeInput(vless?.wsPath ?? vless?.httpUpgradePath ?? '', '/path')
    const wsHost = makeInput(vless?.wsHost ?? vless?.httpUpgradeHost ?? '', 'host.example.com')
    const grpcService = makeInput(vless?.grpcServiceName ?? '', 'grpc-service')
    const packetEncoding = makeInput(vless?.packetEncoding ?? '', 'xudp')

    const flowWrap = makeField(t.nodes.flowLabel, flow)
    const sniWrap = makeField(t.nodes.sniLabel, sni)
    const fpWrap = makeField(t.nodes.fpLabel, fp)
    const alpnWrap = makeField(t.nodes.alpnLabel, alpn)
    const pkWrap = makeField(t.nodes.realityPkLabel, pk)
    const sidWrap = makeField(t.nodes.realitySidLabel, sid)
    const pqWrap = supportPqCheck.wrap
    pqWrap.classList.add('form-field--full')
    const encryptionWrap = makeField(t.nodes.encryptionLabel, encryption, true)
    const wsPathWrap = makeField(t.nodes.wsPathLabel, wsPath)
    const wsHostWrap = makeField(t.nodes.wsHostLabel, wsHost)
    const grpcWrap = makeField(t.nodes.grpcServiceLabel, grpcService)

    const syncVisibility = () => {
      const net = network.value as TransportNetwork
      const isTls = tlsCheck.input.checked
      const isWsLike = net === 'ws' || net === 'httpupgrade'
      flowWrap.hidden = net !== 'tcp'
      wsPathWrap.hidden = !isWsLike
      wsHostWrap.hidden = !isWsLike
      grpcWrap.hidden = net !== 'grpc'
      sniWrap.hidden = !isTls
      fpWrap.hidden = !isTls
      alpnWrap.hidden = !isTls
      skipCert.wrap.hidden = !isTls
      pkWrap.hidden = !isTls
      sidWrap.hidden = !isTls
      pqWrap.hidden = !isTls
    }

    pk.addEventListener('input', () => {
      if (pk.value.trim() && !tlsCheck.input.checked) tlsCheck.input.checked = true
      syncVisibility()
    })
    network.addEventListener('change', syncVisibility)
    tlsCheck.input.addEventListener('change', syncVisibility)
    syncVisibility()

    container.append(
      makeField(t.nodes.uuidLabel, uuid, true),
      encryptionWrap,
      makeField(t.nodes.networkLabel, network),
      makeField(t.nodes.packetEncodingLabel, packetEncoding),
      flowWrap,
      tlsCheck.wrap,
      skipCert.wrap,
      sniWrap,
      fpWrap,
      alpnWrap,
      pkWrap,
      sidWrap,
      pqWrap,
      wsPathWrap,
      wsHostWrap,
      grpcWrap,
    )

    return () => {
      const base = readBase()
      if (!base || !uuid.value.trim()) return null
      const net = network.value as TransportNetwork
      const hasReality = Boolean(pk.value.trim())
      const useTls = tlsCheck.input.checked || hasReality
      const node: VlessNode = {
        ...base,
        type: 'vless',
        uuid: uuid.value.trim(),
        network: net,
        tls: useTls,
      }
      if (net === 'tcp' && flow.value.trim()) node.flow = flow.value.trim()
      const enc = encryption.value.trim()
      if (enc && enc.toLowerCase() !== 'none') node.encryption = enc
      if (useTls) {
        if (sni.value.trim()) node.servername = sni.value.trim()
        if (skipCert.input.checked) node.skipCertVerify = true
        if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
        const alpnList = parseAlpnInput(alpn.value)
        if (alpnList) node.alpn = alpnList
        if (hasReality) {
          node.realityPublicKey = pk.value.trim()
          if (sid.value.trim()) node.realityShortId = sid.value.trim()
          if (supportPqCheck.input.checked) {
            node.supportX25519Mlkem768 = true
          } else if (vless?.supportX25519Mlkem768 === true) {
            node.supportX25519Mlkem768 = false
          }
        }
      }
      if (net === 'ws') {
        if (wsPath.value.trim()) node.wsPath = wsPath.value.trim()
        if (wsHost.value.trim()) node.wsHost = wsHost.value.trim()
      } else if (net === 'httpupgrade') {
        if (wsPath.value.trim()) node.httpUpgradePath = wsPath.value.trim()
        if (wsHost.value.trim()) node.httpUpgradeHost = wsHost.value.trim()
      } else if (net === 'grpc' && grpcService.value.trim()) {
        node.grpcServiceName = grpcService.value.trim()
      }
      if (packetEncoding.value.trim()) node.packetEncoding = packetEncoding.value.trim()
      return node
    }
  }

  if (protocol === 'ss') {
    const ss = src as ShadowsocksNode | undefined
    const cipher = makeInput(ss?.cipher ?? 'aes-256-gcm', 'aes-256-gcm / 2022-blake3-aes-128-gcm')
    const password = makeInput(ss?.password ?? '', '密码')
    const plugin = makeInput(ss?.plugin ?? '', 'obfs / v2ray-plugin')
    const pluginOpts = makeInput(ss?.pluginOpts ?? '', 'mode=http;host=example.com')

    container.append(
      makeField(t.nodes.cipherLabel, cipher),
      makeField(t.nodes.passwordLabel, password),
      makeField(t.nodes.pluginLabel, plugin),
      makeField(t.nodes.pluginOptsLabel, pluginOpts),
    )

    return () => {
      const base = readBase()
      if (!base || !cipher.value.trim() || !password.value) return null
      const node: ShadowsocksNode = {
        ...base,
        type: 'ss',
        cipher: cipher.value.trim(),
        password: password.value,
      }
      if (plugin.value.trim()) node.plugin = plugin.value.trim()
      if (pluginOpts.value.trim()) node.pluginOpts = pluginOpts.value.trim()
      return node
    }
  }

  if (protocol === 'trojan') {
    const trojan = src as TrojanNode | undefined
    const password = makeInput(trojan?.password ?? '', '密码')
    const network = makeSelect(
      [
        ['tcp', 'TCP'],
        ['ws', 'WebSocket (ws)'],
        ['grpc', 'gRPC'],
      ],
      trojan?.network ?? 'tcp',
    )
    const sni = makeInput(trojan?.sni ?? '', 'example.com')
    const fp = makeInput(trojan?.clientFingerprint ?? '', 'chrome')
    const alpn = makeInput(trojan?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const wsPath = makeInput(trojan?.wsPath ?? '', '/path')
    const wsHost = makeInput(trojan?.wsHost ?? '', 'host.example.com')
    const grpcService = makeInput(trojan?.grpcServiceName ?? '', 'grpc-service')
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, trojan?.skipCertVerify ?? false)

    const wsPathWrap = makeField(t.nodes.wsPathLabel, wsPath)
    const wsHostWrap = makeField(t.nodes.wsHostLabel, wsHost)
    const grpcWrap = makeField(t.nodes.grpcServiceLabel, grpcService)

    const syncVisibility = () => {
      const net = network.value as TrojanNode['network']
      wsPathWrap.hidden = net !== 'ws'
      wsHostWrap.hidden = net !== 'ws'
      grpcWrap.hidden = net !== 'grpc'
    }
    network.addEventListener('change', syncVisibility)
    syncVisibility()

    container.append(
      makeField(t.nodes.passwordLabel, password, true),
      makeField(t.nodes.networkLabel, network),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.fpLabel, fp),
      makeField(t.nodes.alpnLabel, alpn),
      wsPathWrap,
      wsHostWrap,
      grpcWrap,
      skipCert.wrap,
    )

    return () => {
      const base = readBase()
      if (!base || !password.value) return null
      const net = network.value as TrojanNode['network']
      const node: TrojanNode = { ...base, type: 'trojan', password: password.value, network: net }
      if (sni.value.trim()) node.sni = sni.value.trim()
      if (skipCert.input.checked) node.skipCertVerify = true
      if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      if (net === 'ws') {
        if (wsPath.value.trim()) node.wsPath = wsPath.value.trim()
        if (wsHost.value.trim()) node.wsHost = wsHost.value.trim()
      } else if (net === 'grpc' && grpcService.value.trim()) {
        node.grpcServiceName = grpcService.value.trim()
      }
      return node
    }
  }

  if (protocol === 'vmess') {
    const vmess = src as VmessNode | undefined
    const uuid = makeInput(vmess?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
    const alterId = makeInput(String(vmess?.alterId ?? 0), '0', 'number')
    const cipher = makeInput(vmess?.cipher ?? 'auto', 'auto / aes-128-gcm')
    const network = makeSelect(
      [
        ['tcp', 'TCP'],
        ['ws', 'WebSocket (ws)'],
        ['grpc', 'gRPC'],
        ['httpupgrade', 'HTTPUpgrade'],
      ],
      vmess?.network ?? 'tcp',
    )
    const sni = makeInput(vmess?.servername ?? '', 'example.com')
    const fp = makeInput(vmess?.clientFingerprint ?? '', 'chrome')
    const alpn = makeInput(vmess?.alpn?.join(',') ?? '', 'h2,http/1.1')
    const wsPath = makeInput(vmess?.wsPath ?? vmess?.httpUpgradePath ?? '', '/path')
    const wsHost = makeInput(vmess?.wsHost ?? vmess?.httpUpgradeHost ?? '', 'host.example.com')
    const grpcService = makeInput(vmess?.grpcServiceName ?? '', 'grpc-service')
    const tlsCheck = makeCheckbox(t.nodes.tlsLabel, vmess?.tls ?? false)
    const skipCert = makeCheckbox(t.nodes.skipCertLabel, vmess?.skipCertVerify ?? false)

    const sniWrap = makeField(t.nodes.sniLabel, sni)
    const fpWrap = makeField(t.nodes.fpLabel, fp)
    const alpnWrap = makeField(t.nodes.alpnLabel, alpn)
    const wsPathWrap = makeField(t.nodes.wsPathLabel, wsPath)
    const wsHostWrap = makeField(t.nodes.wsHostLabel, wsHost)
    const grpcWrap = makeField(t.nodes.grpcServiceLabel, grpcService)

    const syncVisibility = () => {
      const net = network.value as TransportNetwork
      const isTls = tlsCheck.input.checked
      const isWsLike = net === 'ws' || net === 'httpupgrade'
      wsPathWrap.hidden = !isWsLike
      wsHostWrap.hidden = !isWsLike
      grpcWrap.hidden = net !== 'grpc'
      sniWrap.hidden = !isTls
      fpWrap.hidden = !isTls
      alpnWrap.hidden = !isTls
      skipCert.wrap.hidden = !isTls
    }
    network.addEventListener('change', syncVisibility)
    tlsCheck.input.addEventListener('change', syncVisibility)
    syncVisibility()

    container.append(
      makeField(t.nodes.uuidLabel, uuid, true),
      makeField(t.nodes.alterIdLabel, alterId),
      makeField(t.nodes.cipherLabel, cipher),
      makeField(t.nodes.networkLabel, network),
      tlsCheck.wrap,
      skipCert.wrap,
      sniWrap,
      fpWrap,
      alpnWrap,
      wsPathWrap,
      wsHostWrap,
      grpcWrap,
    )

    return () => {
      const base = readBase()
      if (!base || !uuid.value.trim()) return null
      const net = network.value as TransportNetwork
      const aid = Number.parseInt(alterId.value, 10)
      const node: VmessNode = {
        ...base,
        type: 'vmess',
        uuid: uuid.value.trim(),
        alterId: Number.isInteger(aid) && aid >= 0 ? aid : 0,
        cipher: cipher.value.trim() || 'auto',
        network: net,
        tls: tlsCheck.input.checked,
      }
      if (tlsCheck.input.checked) {
        if (sni.value.trim()) node.servername = sni.value.trim()
        if (skipCert.input.checked) node.skipCertVerify = true
        if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
        const alpnList = parseAlpnInput(alpn.value)
        if (alpnList) node.alpn = alpnList
      }
      if (net === 'ws') {
        if (wsPath.value.trim()) node.wsPath = wsPath.value.trim()
        if (wsHost.value.trim()) node.wsHost = wsHost.value.trim()
      } else if (net === 'httpupgrade') {
        if (wsPath.value.trim()) node.httpUpgradePath = wsPath.value.trim()
        if (wsHost.value.trim()) node.httpUpgradeHost = wsHost.value.trim()
      } else if (net === 'grpc' && grpcService.value.trim()) {
        node.grpcServiceName = grpcService.value.trim()
      }
      return node
    }
  }

  if (protocol === 'hysteria2') {
    const hy2 = src as Hysteria2Node | undefined
    const password = makeInput(hy2?.password ?? '', '密码')
    const sni = makeInput(hy2?.sni ?? '', 'example.com')
    const alpn = makeInput(hy2?.alpn?.join(',') ?? '', 'h3')
    const obfs = makeInput(hy2?.obfs ?? '', 'salamander')
    const obfsPassword = makeInput(hy2?.obfsPassword ?? '', '可选')
    const ports = makeInput(hy2?.ports ?? '', '20000-40000')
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
      makeField(t.nodes.passwordLabel, password, true),
      makeField(t.nodes.sniLabel, sni),
      makeField(t.nodes.alpnLabel, alpn),
      makeField(t.nodes.obfsLabel, obfs),
      obfsPwWrap,
      makeField(t.nodes.portsLabel, ports),
      makeField(t.nodes.upLabel, up),
      makeField(t.nodes.downLabel, down),
      skipCert.wrap,
    )

    return () => {
      const base = readBase()
      if (!base || !password.value) return null
      const node: Hysteria2Node = { ...base, type: 'hysteria2', password: password.value }
      if (sni.value.trim()) node.sni = sni.value.trim()
      if (skipCert.input.checked) node.skipCertVerify = true
      const alpnList = parseAlpnInput(alpn.value)
      if (alpnList) node.alpn = alpnList
      const obfsVal = obfs.value.trim()
      if (obfsVal && obfsVal.toLowerCase() !== 'none') {
        node.obfs = obfsVal
        if (obfsPassword.value.trim()) node.obfsPassword = obfsPassword.value.trim()
      }
      if (ports.value.trim()) node.ports = ports.value.trim()
      if (up.value.trim()) node.up = up.value.trim()
      if (down.value.trim()) node.down = down.value.trim()
      return node
    }
  }

  // tuic
  const tuic = src as TuicNode | undefined
  const uuid = makeInput(tuic?.uuid ?? '', '00000000-0000-0000-0000-000000000000')
  const password = makeInput(tuic?.password ?? '', '密码')
  const sni = makeInput(tuic?.sni ?? '', 'example.com')
  const alpn = makeInput(tuic?.alpn?.join(',') ?? '', 'h3')
  const cc = makeInput(tuic?.congestionController ?? 'bbr', 'bbr / cubic / new_reno')
  const udpMode = makeInput(tuic?.udpRelayMode ?? 'native', 'native / quic')
  const skipCert = makeCheckbox(t.nodes.skipCertLabel, tuic?.skipCertVerify ?? false)
  const reduceRtt = makeCheckbox(t.nodes.reduceRttLabel, tuic?.reduceRtt ?? false)

  container.append(
    makeField(t.nodes.uuidLabel, uuid),
    makeField(t.nodes.passwordLabel, password),
    makeField(t.nodes.sniLabel, sni),
    makeField(t.nodes.alpnLabel, alpn),
    makeField(t.nodes.ccLabel, cc),
    makeField(t.nodes.udpModeLabel, udpMode),
    skipCert.wrap,
    reduceRtt.wrap,
  )

  return () => {
    const base = readBase()
    if (!base || !uuid.value.trim()) return null
    const node: TuicNode = {
      ...base,
      type: 'tuic',
      uuid: uuid.value.trim(),
      password: password.value,
    }
    if (sni.value.trim()) node.sni = sni.value.trim()
    if (skipCert.input.checked) node.skipCertVerify = true
    const alpnList = parseAlpnInput(alpn.value)
    if (alpnList) node.alpn = alpnList
    if (cc.value.trim()) node.congestionController = cc.value.trim()
    if (udpMode.value.trim()) node.udpRelayMode = udpMode.value.trim()
    if (reduceRtt.input.checked) node.reduceRtt = true
    return node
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
      makeField(t.nodes.nameLabel, nameInput),
      makeField(t.nodes.typeLabel, typeSelect),
      makeField(t.nodes.serverLabel, serverInput),
      makeField(t.nodes.portLabel, portInput),
      udpCheck.wrap,
      dynamicFields,
      errEl,
    )
    modal.body.append(form)

    const readBase = (): NodeBase | null => {
      const name = nameInput.value.trim()
      const server = serverInput.value.trim()
      const port = Number.parseInt(portInput.value, 10)
      if (!name || !server || !Number.isInteger(port) || port < 1 || port > 65535) return null
      return {
        id: existing?.id ?? generateId(),
        name,
        server,
        port,
        enabled: existing?.enabled ?? true,
        udp: udpCheck.input.checked,
      }
    }

    let collect = buildProtocolFields(
      typeSelect.value as ProxyProtocol,
      existing,
      dynamicFields,
      readBase,
    )
    typeSelect.addEventListener('change', () => {
      collect = buildProtocolFields(
        typeSelect.value as ProxyProtocol,
        existing,
        dynamicFields,
        readBase,
      )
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
    okBtn.addEventListener('click', () => {
      const node = collect()
      if (!node) {
        errEl.hidden = false
        errEl.textContent = t.nodes.requiredError
        return
      }
      finish(node)
    })

    modal.footer.append(cancelBtn, okBtn)
    nameInput.focus()
  })
