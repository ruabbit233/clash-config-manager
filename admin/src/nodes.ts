import { generateId } from '@shared/schema'
import { importNodesFromText, serializeNodesToUriText, serializeProxyUri } from '@shared/uri'
import type {
  Hysteria2Node,
  ProxyNode,
  ProxyProtocol,
  ShadowsocksNode,
  SubscriptionConfig,
  SubscriptionTarget,
  TransportNetwork,
  TrojanNode,
  TuicNode,
  VlessNode,
  VmessNode,
} from '@shared/types'
import { ApiClient } from './api'
import { getElementById } from './dom'
import { t } from './i18n'
import {
  iconArrowDown,
  iconArrowUp,
  iconCopy,
  iconDuplicate,
  iconEdit,
  iconEye,
  iconPlus,
  iconQr,
  iconRefresh,
  iconSave,
  iconSearch,
  iconTrash,
  iconUpload,
  iconX,
} from './icons'
import { showConfirm, showPrompt } from './modal'
import type { Page } from './page'
import { showToast } from './toast'

const cloneConfig = (config: SubscriptionConfig): SubscriptionConfig =>
  JSON.parse(JSON.stringify(config))

const PROTOCOL_LABELS: Record<ProxyProtocol, string> = {
  vless: 'VLESS',
  ss: 'SS',
  trojan: 'Trojan',
  vmess: 'VMess',
  hysteria2: 'Hysteria2',
  tuic: 'TUIC',
}

const getNodeBadges = (node: ProxyNode): string[] => {
  const badges: string[] = []
  if (node.type === 'vless') {
    badges.push(node.network.toUpperCase())
    if (node.realityPublicKey) badges.push('Reality')
    else if (node.tls) badges.push('TLS')
    if (node.flow) badges.push(node.flow.replace(/^xtls-rprx-/, ''))
  } else if (node.type === 'trojan') {
    badges.push(node.network.toUpperCase(), 'TLS')
  } else if (node.type === 'vmess') {
    badges.push(node.network.toUpperCase())
    if (node.tls) badges.push('TLS')
    if (node.cipher && node.cipher !== 'auto') badges.push(node.cipher)
  } else if (node.type === 'ss') {
    badges.push(node.cipher)
    if (node.plugin) badges.push(node.plugin)
  } else if (node.type === 'hysteria2') {
    if (node.obfs) badges.push(`OBFS:${node.obfs}`)
    if (node.ports) badges.push(`跳端口`)
  } else if (node.type === 'tuic') {
    if (node.congestionController) badges.push(node.congestionController)
    if (node.udpRelayMode) badges.push(node.udpRelayMode)
  }
  return badges
}

const createModalOverlay = (title: string, large = false) => {
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'

  const card = document.createElement('div')
  card.className = `modal-card${large ? ' modal-card-lg' : ''}`

  const header = document.createElement('div')
  header.className = 'modal-header'
  const titleEl = document.createElement('span')
  titleEl.className = 'modal-title'
  titleEl.textContent = title
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'modal-close btn-icon'
  closeBtn.setAttribute('aria-label', t.modal.close)
  closeBtn.innerHTML = iconX
  header.append(titleEl, closeBtn)

  const body = document.createElement('div')
  body.className = 'modal-body'

  const footer = document.createElement('div')
  footer.className = 'modal-footer'

  card.append(header, body, footer)
  overlay.append(card)
  document.body.append(overlay)

  const destroy = () => {
    document.removeEventListener('keydown', onKey)
    overlay.remove()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') destroy()
  }
  document.addEventListener('keydown', onKey)
  closeBtn.addEventListener('click', destroy)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) destroy()
  })

  return { overlay, card, body, footer, destroy }
}

export const showPreviewModal = async (
  api: ApiClient,
  config: SubscriptionConfig,
  initialTarget: SubscriptionTarget = 'clash',
): Promise<void> => {
  const { body, footer, destroy } = createModalOverlay(t.nodes.previewTitle, true)

  const tabs = document.createElement('div')
  tabs.className = 'preview-tabs'

  const btnClash = document.createElement('button')
  btnClash.type = 'button'
  btnClash.className = 'btn btn-secondary btn-sm'
  btnClash.textContent = t.nodes.previewTabClash

  const btnSingbox = document.createElement('button')
  btnSingbox.type = 'button'
  btnSingbox.className = 'btn btn-secondary btn-sm'
  btnSingbox.textContent = t.nodes.previewTabSingbox

  const btnUri = document.createElement('button')
  btnUri.type = 'button'
  btnUri.className = 'btn btn-secondary btn-sm'
  btnUri.textContent = t.nodes.previewTabUri

  const btnRaw = document.createElement('button')
  btnRaw.type = 'button'
  btnRaw.className = 'btn btn-secondary btn-sm'
  btnRaw.textContent = t.nodes.previewTabRawUri

  tabs.append(btnClash, btnSingbox, btnUri, btnRaw)

  const pre = document.createElement('pre')
  pre.className = 'preview-output'
  pre.textContent = t.versions.loading

  body.append(tabs, pre)

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'btn btn-secondary'
  copyBtn.innerHTML = `${iconCopy} ${t.nodes.previewCopy}`

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'btn btn-primary'
  closeBtn.textContent = t.versions.previewClose

  footer.append(copyBtn, closeBtn)

  let currentText = ''
  let cachedClash: string | null = null
  let cachedSingbox: string | null = null
  let cachedUri: { base64: string; raw: string } | null = null

  const setActiveTab = (btn: HTMLButtonElement) => {
    for (const item of [btnClash, btnSingbox, btnUri, btnRaw]) {
      item.classList.toggle('is-active', item === btn)
    }
  }

  const loadTab = async (tab: 'clash' | 'singbox' | 'uri' | 'raw') => {
    setActiveTab(
      tab === 'clash' ? btnClash : tab === 'singbox' ? btnSingbox : tab === 'uri' ? btnUri : btnRaw,
    )
    pre.textContent = t.versions.loading
    try {
      if (tab === 'clash') {
        if (cachedClash === null) {
          const res = await api.previewConfig(config, 'clash')
          cachedClash = res.content
        }
        currentText = cachedClash
      } else if (tab === 'singbox') {
        if (cachedSingbox === null) {
          const res = await api.previewConfig(config, 'singbox')
          cachedSingbox = res.content
        }
        currentText = cachedSingbox
      } else {
        if (cachedUri === null) {
          const res = await api.previewConfig(config, 'uri')
          cachedUri = { base64: res.content, raw: res.rawUriText ?? '' }
        }
        currentText = tab === 'uri' ? cachedUri.base64 : cachedUri.raw
      }
      pre.textContent = currentText || '(空)'
    } catch (error) {
      currentText = ''
      pre.textContent = error instanceof Error ? error.message : String(error)
    }
  }

  btnClash.addEventListener('click', () => void loadTab('clash'))
  btnSingbox.addEventListener('click', () => void loadTab('singbox'))
  btnUri.addEventListener('click', () => void loadTab('uri'))
  btnRaw.addEventListener('click', () => void loadTab('raw'))

  copyBtn.addEventListener('click', async () => {
    if (!currentText) return
    try {
      await navigator.clipboard.writeText(currentText)
      showToast(t.nodes.previewCopied, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'error')
    }
  })

  closeBtn.addEventListener('click', destroy)

  void loadTab(initialTarget)
}

const showImportModal = (): Promise<ProxyNode[] | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (result: ProxyNode[] | null) => {
      if (settled) return
      settled = true
      destroy()
      resolve(result)
    }

    const { body, footer, destroy } = createModalOverlay(t.nodes.importTitle, true)

    const textarea = document.createElement('textarea')
    textarea.className = 'modal-textarea import-textarea'
    textarea.placeholder = t.nodes.importPlaceholder
    textarea.rows = 12

    const errorBox = document.createElement('div')
    errorBox.className = 'import-errors'
    errorBox.hidden = true

    body.append(textarea, errorBox)

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel

    const submitBtn = document.createElement('button')
    submitBtn.type = 'button'
    submitBtn.className = 'btn btn-primary'
    submitBtn.textContent = t.nodes.importSubmit

    footer.append(cancelBtn, submitBtn)

    cancelBtn.addEventListener('click', () => finish(null))
    submitBtn.addEventListener('click', () => {
      const { nodes, errors } = importNodesFromText(textarea.value)
      if (nodes.length === 0) {
        errorBox.hidden = false
        errorBox.textContent = errors.length > 0 ? errors.join('\n') : t.nodes.importEmpty
        return
      }
      if (errors.length > 0) {
        showToast(t.nodes.importPartial({ added: nodes.length, skipped: errors.length }), 'info')
      }
      finish(nodes)
    })

    textarea.focus()
  })

const parseAlpnInput = (value: string): string[] | undefined => {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return items.length > 0 ? items : undefined
}

const showNodeFormModal = (existing?: ProxyNode): Promise<ProxyNode | null> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (result: ProxyNode | null) => {
      if (settled) return
      settled = true
      destroy()
      resolve(result)
    }

    const { body, footer, destroy } = createModalOverlay(
      existing ? t.nodes.editTitle : t.nodes.addTitle,
      true,
    )

    const form = document.createElement('div')
    form.className = 'node-form-grid'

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
      for (const [val, label] of options) {
        select.append(new Option(label, val))
      }
      select.value = value
      return select
    }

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

    body.append(form)

    let collectProtocolNode: () => ProxyNode | null = () => null

    const renderProtocolFields = (protocol: ProxyProtocol) => {
      dynamicFields.innerHTML = ''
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
        const wsPath = makeInput(vless?.wsPath ?? vless?.httpUpgradePath ?? '', '/path')
        const wsHost = makeInput(vless?.wsHost ?? vless?.httpUpgradeHost ?? '', 'host.example.com')
        const grpcService = makeInput(vless?.grpcServiceName ?? '', 'grpc-service')
        const packetEncoding = makeInput(vless?.packetEncoding ?? '', 'xudp')

        const tlsWrap = tlsCheck.wrap
        const skipCertWrap = skipCert.wrap
        const flowWrap = makeField(t.nodes.flowLabel, flow)
        const sniWrap = makeField(t.nodes.sniLabel, sni)
        const fpWrap = makeField(t.nodes.fpLabel, fp)
        const alpnWrap = makeField(t.nodes.alpnLabel, alpn)
        const peWrap = makeField(t.nodes.packetEncodingLabel, packetEncoding)
        const pkWrap = makeField(t.nodes.realityPkLabel, pk)
        const sidWrap = makeField(t.nodes.realitySidLabel, sid)
        const wsPathWrap = makeField(t.nodes.wsPathLabel, wsPath)
        const wsHostWrap = makeField(t.nodes.wsHostLabel, wsHost)
        const grpcWrap = makeField(t.nodes.grpcServiceLabel, grpcService)

        const syncVlessVisibility = () => {
          const net = network.value as TransportNetwork
          const isTls = tlsCheck.input.checked
          const isWsLike = net === 'ws' || net === 'httpupgrade'
          const isGrpc = net === 'grpc'
          const isTcp = net === 'tcp'

          flowWrap.hidden = !isTcp
          wsPathWrap.hidden = !isWsLike
          wsHostWrap.hidden = !isWsLike
          grpcWrap.hidden = !isGrpc

          sniWrap.hidden = !isTls
          fpWrap.hidden = !isTls
          alpnWrap.hidden = !isTls
          skipCertWrap.hidden = !isTls
          pkWrap.hidden = !isTls
          sidWrap.hidden = !isTls
        }

        pk.addEventListener('input', () => {
          if (pk.value.trim() && !tlsCheck.input.checked) {
            tlsCheck.input.checked = true
          }
          syncVlessVisibility()
        })
        network.addEventListener('change', syncVlessVisibility)
        tlsCheck.input.addEventListener('change', syncVlessVisibility)
        syncVlessVisibility()

        dynamicFields.append(
          makeField(t.nodes.uuidLabel, uuid, true),
          makeField(t.nodes.networkLabel, network),
          peWrap,
          flowWrap,
          tlsWrap,
          skipCertWrap,
          sniWrap,
          fpWrap,
          alpnWrap,
          pkWrap,
          sidWrap,
          wsPathWrap,
          wsHostWrap,
          grpcWrap,
        )

        collectProtocolNode = () => {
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
          if (useTls) {
            if (sni.value.trim()) node.servername = sni.value.trim()
            if (skipCert.input.checked) node.skipCertVerify = true
            if (fp.value.trim()) node.clientFingerprint = fp.value.trim()
            const alpnList = parseAlpnInput(alpn.value)
            if (alpnList) node.alpn = alpnList
            if (hasReality) {
              node.realityPublicKey = pk.value.trim()
              if (sid.value.trim()) node.realityShortId = sid.value.trim()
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
        return
      }

      if (protocol === 'ss') {
        const ss = src as ShadowsocksNode | undefined
        const cipher = makeInput(
          ss?.cipher ?? 'aes-256-gcm',
          'aes-256-gcm / 2022-blake3-aes-128-gcm',
        )
        const password = makeInput(ss?.password ?? '', '密码')
        const plugin = makeInput(ss?.plugin ?? '', 'obfs / v2ray-plugin')
        const pluginOpts = makeInput(ss?.pluginOpts ?? '', 'mode=http;host=example.com')

        dynamicFields.append(
          makeField(t.nodes.cipherLabel, cipher),
          makeField(t.nodes.passwordLabel, password),
          makeField(t.nodes.pluginLabel, plugin),
          makeField(t.nodes.pluginOptsLabel, pluginOpts),
        )

        collectProtocolNode = () => {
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
        return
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

        const syncTrojanVisibility = () => {
          const net = network.value as TrojanNode['network']
          wsPathWrap.hidden = net !== 'ws'
          wsHostWrap.hidden = net !== 'ws'
          grpcWrap.hidden = net !== 'grpc'
        }
        network.addEventListener('change', syncTrojanVisibility)
        syncTrojanVisibility()

        dynamicFields.append(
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

        collectProtocolNode = () => {
          const base = readBase()
          if (!base || !password.value) return null
          const net = network.value as TrojanNode['network']
          const node: TrojanNode = {
            ...base,
            type: 'trojan',
            password: password.value,
            network: net,
          }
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
        return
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
        const skipCertWrap = skipCert.wrap

        const syncVmessVisibility = () => {
          const net = network.value as TransportNetwork
          const isTls = tlsCheck.input.checked
          const isWsLike = net === 'ws' || net === 'httpupgrade'
          wsPathWrap.hidden = !isWsLike
          wsHostWrap.hidden = !isWsLike
          grpcWrap.hidden = net !== 'grpc'
          sniWrap.hidden = !isTls
          fpWrap.hidden = !isTls
          alpnWrap.hidden = !isTls
          skipCertWrap.hidden = !isTls
        }
        network.addEventListener('change', syncVmessVisibility)
        tlsCheck.input.addEventListener('change', syncVmessVisibility)
        syncVmessVisibility()

        dynamicFields.append(
          makeField(t.nodes.uuidLabel, uuid, true),
          makeField(t.nodes.alterIdLabel, alterId),
          makeField(t.nodes.cipherLabel, cipher),
          makeField(t.nodes.networkLabel, network),
          tlsCheck.wrap,
          skipCertWrap,
          sniWrap,
          fpWrap,
          alpnWrap,
          wsPathWrap,
          wsHostWrap,
          grpcWrap,
        )

        collectProtocolNode = () => {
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
        return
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
        const syncHy2Visibility = () => {
          const val = obfs.value.trim().toLowerCase()
          obfsPwWrap.hidden = !val || val === 'none'
        }
        obfs.addEventListener('input', syncHy2Visibility)
        syncHy2Visibility()

        dynamicFields.append(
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

        collectProtocolNode = () => {
          const base = readBase()
          if (!base || !password.value) return null
          const node: Hysteria2Node = {
            ...base,
            type: 'hysteria2',
            password: password.value,
          }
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
        return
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

      dynamicFields.append(
        makeField(t.nodes.uuidLabel, uuid),
        makeField(t.nodes.passwordLabel, password),
        makeField(t.nodes.sniLabel, sni),
        makeField(t.nodes.alpnLabel, alpn),
        makeField(t.nodes.ccLabel, cc),
        makeField(t.nodes.udpModeLabel, udpMode),
        skipCert.wrap,
        reduceRtt.wrap,
      )

      collectProtocolNode = () => {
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

    const readBase = () => {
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

    renderProtocolFields(typeSelect.value as ProxyProtocol)
    typeSelect.addEventListener('change', () => {
      renderProtocolFields(typeSelect.value as ProxyProtocol)
    })

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'btn btn-secondary'
    cancelBtn.textContent = t.modal.cancel

    const okBtn = document.createElement('button')
    okBtn.type = 'button'
    okBtn.className = 'btn btn-primary'
    okBtn.textContent = t.nodes.saveNode

    footer.append(cancelBtn, okBtn)

    cancelBtn.addEventListener('click', () => finish(null))
    okBtn.addEventListener('click', () => {
      const node = collectProtocolNode()
      if (!node) {
        errEl.hidden = false
        errEl.textContent = t.nodes.requiredError
        return
      }
      finish(node)
    })

    nameInput.focus()
  })

export function createNodesPage(): Page {
  let dirty = false
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  return {
    mount(container: HTMLElement, api: ApiClient): void {
      dirty = false
      let currentConfig: SubscriptionConfig | null = null
      let searchText = ''
      let protocolFilter = ''

      container.innerHTML = `
        <div class="nodes-page">
          <div class="page-toolbar">
            <div class="page-toolbar-group">
              <button id="nodes-import" class="btn btn-secondary">${iconUpload} ${t.nodes.importBtn}</button>
              <button id="nodes-add" class="btn btn-secondary">${iconPlus} ${t.nodes.addBtn}</button>
              <button id="nodes-preview" class="btn btn-ghost">${iconEye} ${t.nodes.previewBtn}</button>
            </div>
            <div class="page-toolbar-group">
              <span id="nodes-dirty-badge" class="dirty-badge" hidden>${t.nodes.unsavedHint}</span>
              <button id="nodes-reset" class="btn btn-secondary">${iconRefresh} ${t.nodes.reset}</button>
              <button id="nodes-save" class="btn btn-primary">${iconSave} ${t.nodes.save}</button>
            </div>
          </div>

          <div class="nodes-filter-bar card">
            <div class="versions-search">
              <span class="versions-search-icon">${iconSearch}</span>
              <input id="nodes-search" class="versions-search-input" type="text" placeholder="${t.nodes.searchPlaceholder}" />
            </div>
            <select id="nodes-protocol-filter" class="nodes-protocol-select">
              <option value="">${t.nodes.allProtocols}</option>
              <option value="vless">VLESS</option>
              <option value="ss">SS</option>
              <option value="trojan">Trojan</option>
              <option value="vmess">VMess</option>
              <option value="hysteria2">Hysteria2</option>
              <option value="tuic">TUIC</option>
            </select>
            <div class="nodes-batch-actions">
              <button id="nodes-enable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.enableAll}</button>
              <button id="nodes-disable-all" type="button" class="btn btn-ghost btn-sm">${t.nodes.disableAll}</button>
              <button id="nodes-copy-all" type="button" class="btn btn-ghost btn-sm">${iconCopy} ${t.nodes.copyAllUri}</button>
            </div>
            <span id="nodes-summary" class="nodes-summary"></span>
          </div>

          <div id="nodes-list" class="nodes-list"></div>
        </div>
      `

      const listEl = getElementById<HTMLDivElement>('nodes-list')
      const summaryEl = getElementById<HTMLSpanElement>('nodes-summary')
      const dirtyBadge = getElementById<HTMLSpanElement>('nodes-dirty-badge')
      const searchInput = getElementById<HTMLInputElement>('nodes-search')
      const protocolSelect = getElementById<HTMLSelectElement>('nodes-protocol-filter')
      const enableAllBtn = getElementById<HTMLButtonElement>('nodes-enable-all')
      const disableAllBtn = getElementById<HTMLButtonElement>('nodes-disable-all')
      const copyAllBtn = getElementById<HTMLButtonElement>('nodes-copy-all')
      const importBtn = getElementById<HTMLButtonElement>('nodes-import')
      const addBtn = getElementById<HTMLButtonElement>('nodes-add')
      const previewBtn = getElementById<HTMLButtonElement>('nodes-preview')
      const resetBtn = getElementById<HTMLButtonElement>('nodes-reset')
      const saveBtn = getElementById<HTMLButtonElement>('nodes-save')

      const setDirty = (value: boolean) => {
        dirty = value
        dirtyBadge.hidden = !value
      }

      const render = () => {
        if (!currentConfig) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.versions.loading}</div>`
          summaryEl.textContent = ''
          return
        }

        const total = currentConfig.nodes.length
        const enabled = currentConfig.nodes.filter((n) => n.enabled !== false).length
        summaryEl.textContent = t.nodes.summary({ enabled, total })

        const q = searchText.trim().toLowerCase()
        const filtered = currentConfig.nodes
          .map((node, index) => ({ node, index }))
          .filter(({ node }) => {
            if (protocolFilter && node.type !== protocolFilter) return false
            if (!q) return true
            return (
              node.name.toLowerCase().includes(q) ||
              node.server.toLowerCase().includes(q) ||
              String(node.port).includes(q)
            )
          })

        if (total === 0) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.nodes.empty}</div>`
          return
        }
        if (filtered.length === 0) {
          listEl.innerHTML = `<div class="nodes-empty card">${t.nodes.emptyFilter}</div>`
          return
        }

        listEl.innerHTML = ''
        for (const { node, index } of filtered) {
          const row = document.createElement('div')
          row.className = `node-card card${node.enabled === false ? ' is-disabled' : ''}`

          const left = document.createElement('div')
          left.className = 'node-card-main'

          const toggle = document.createElement('input')
          toggle.type = 'checkbox'
          toggle.className = 'node-enable-check'
          toggle.checked = node.enabled !== false
          toggle.setAttribute('aria-label', t.nodes.enableToggle)
          toggle.addEventListener('change', () => {
            node.enabled = toggle.checked
            setDirty(true)
            render()
          })

          const info = document.createElement('div')
          info.className = 'node-info'

          const titleLine = document.createElement('div')
          titleLine.className = 'node-title-line'

          const nameSpan = document.createElement('span')
          nameSpan.className = 'node-name'
          nameSpan.textContent = node.name

          const protoBadge = document.createElement('span')
          protoBadge.className = `proto-badge proto-${node.type}`
          protoBadge.textContent = PROTOCOL_LABELS[node.type]

          titleLine.append(nameSpan, protoBadge)
          for (const b of getNodeBadges(node)) {
            const chip = document.createElement('span')
            chip.className = 'meta-badge'
            chip.textContent = b
            titleLine.append(chip)
          }

          const addr = document.createElement('div')
          addr.className = 'node-addr'
          addr.textContent = `${node.server}:${node.port}`

          info.append(titleLine, addr)
          left.append(toggle, info)

          const actions = document.createElement('div')
          actions.className = 'node-actions'

          const makeAction = (
            icon: string,
            label: string,
            onClick: () => void,
            disabled = false,
          ) => {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.className = 'btn-icon node-action-btn'
            btn.title = label
            btn.setAttribute('aria-label', label)
            btn.disabled = disabled
            btn.innerHTML = icon
            btn.addEventListener('click', onClick)
            return btn
          }

          const canMove = !q && !protocolFilter
          actions.append(
            makeAction(
              iconArrowUp,
              t.nodes.moveUp,
              () => {
                if (!currentConfig || index <= 0) return
                const list = currentConfig.nodes
                ;[list[index - 1], list[index]] = [list[index], list[index - 1]]
                setDirty(true)
                render()
              },
              !canMove || index === 0,
            ),
            makeAction(
              iconArrowDown,
              t.nodes.moveDown,
              () => {
                if (!currentConfig || index >= currentConfig.nodes.length - 1) return
                const list = currentConfig.nodes
                ;[list[index], list[index + 1]] = [list[index + 1], list[index]]
                setDirty(true)
                render()
              },
              !canMove || index === currentConfig.nodes.length - 1,
            ),
            makeAction(iconCopy, t.nodes.copyUri, async () => {
              try {
                await navigator.clipboard.writeText(serializeProxyUri(node))
                showToast(t.nodes.copiedUri, 'success')
              } catch (error) {
                showToast(error instanceof Error ? error.message : String(error), 'error')
              }
            }),
            makeAction(iconQr, t.nodes.showQr, async () => {
              try {
                const { showQrModal } = await import('./qr')
                showQrModal({
                  title: node.name,
                  subtitle: `${PROTOCOL_LABELS[node.type]} · ${node.server}:${node.port}`,
                  value: serializeProxyUri(node),
                })
              } catch (error) {
                showToast(error instanceof Error ? error.message : String(error), 'error')
              }
            }),
            makeAction(iconEdit, t.nodes.edit, async () => {
              if (!currentConfig) return
              const updated = await showNodeFormModal(node)
              if (!updated) return
              currentConfig.nodes[index] = updated
              setDirty(true)
              render()
            }),
            makeAction(iconDuplicate, t.nodes.duplicate, () => {
              if (!currentConfig) return
              const cloned: ProxyNode = {
                ...JSON.parse(JSON.stringify(node)),
                id: generateId(),
                name: `${node.name} (副本)`,
              }
              currentConfig.nodes.splice(index + 1, 0, cloned)
              setDirty(true)
              render()
            }),
            makeAction(iconTrash, t.nodes.delete, async () => {
              if (!currentConfig) return
              if (!(await showConfirm(t.nodes.deleteConfirm({ name: node.name })))) return
              currentConfig.nodes.splice(index, 1)
              setDirty(true)
              render()
            }),
          )

          row.append(left, actions)
          listEl.append(row)
        }
      }

      const load = async () => {
        try {
          const res = await api.getConfig()
          currentConfig = cloneConfig(res.config)
          setDirty(false)
          render()
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        }
      }

      const save = async () => {
        if (!currentConfig) return
        const total = currentConfig.nodes.length
        const enabled = currentConfig.nodes.filter((n) => n.enabled !== false).length
        const defaultMsg = `更新节点（启用 ${enabled}/${total}）`
        const message = await showPrompt(
          t.nodes.saveDialogMessageLabel,
          defaultMsg,
          t.nodes.saveDialogTitle,
        )
        if (message === null) return

        try {
          saveBtn.disabled = true
          saveBtn.textContent = t.nodes.saving
          const res = await api.saveConfig(currentConfig, message.trim() || undefined)
          setDirty(false)
          showToast(res.unchanged ? t.nodes.unchanged : t.nodes.saved, 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          saveBtn.disabled = false
          saveBtn.innerHTML = `${iconSave} ${t.nodes.save}`
        }
      }

      importBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const imported = await showImportModal()
        if (!imported || imported.length === 0) return
        currentConfig.nodes.push(...imported)
        setDirty(true)
        render()
        showToast(t.nodes.importSuccess({ count: imported.length }), 'success')
      })

      addBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const created = await showNodeFormModal()
        if (!created) return
        currentConfig.nodes.push(created)
        setDirty(true)
        render()
      })

      previewBtn.addEventListener('click', () => {
        if (!currentConfig) return
        void showPreviewModal(api, currentConfig, 'clash')
      })

      resetBtn.addEventListener('click', async () => {
        if (dirty && !(await showConfirm(t.nodes.resetConfirm))) return
        await load()
      })

      saveBtn.addEventListener('click', () => void save())

      searchInput.addEventListener('input', () => {
        searchText = searchInput.value
        render()
      })

      protocolSelect.addEventListener('change', () => {
        protocolFilter = protocolSelect.value
        render()
      })

      enableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        for (const node of currentConfig.nodes) node.enabled = true
        setDirty(true)
        render()
      })

      disableAllBtn.addEventListener('click', () => {
        if (!currentConfig || currentConfig.nodes.length === 0) return
        for (const node of currentConfig.nodes) node.enabled = false
        setDirty(true)
        render()
      })

      copyAllBtn.addEventListener('click', async () => {
        if (!currentConfig) return
        const text = serializeNodesToUriText(currentConfig.nodes)
        if (!text) {
          showToast(t.nodes.noEnabledNodes, 'info')
          return
        }
        const count = currentConfig.nodes.filter((n) => n.enabled !== false).length
        try {
          await navigator.clipboard.writeText(text)
          showToast(t.nodes.copiedAllUri({ count }), 'success')
        } catch (error) {
          showToast(error instanceof Error ? error.message : String(error), 'error')
        }
      })

      keyHandler = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          void save()
        }
      }
      document.addEventListener('keydown', keyHandler)

      render()
      void load()
    },
    unmount(): void {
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
