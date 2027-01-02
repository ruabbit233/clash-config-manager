import { describe, expect, it } from 'vitest'
import {
  encodeBase64Utf8,
  getNodeDuplicateKey,
  importNodesFromText,
  parseProxyUri,
  serializeNodesToBase64,
  serializeProxyUri,
} from '@shared/uri'

describe('proxy URI codec', () => {
  it('parses and round-trips VLESS Reality + Vision', () => {
    const uri =
      'vless://d50a0e06-b1f1-4e99-9861-6abfce5618f5@104.208.73.31:443?encryption=none&type=tcp&security=reality&flow=xtls-rprx-vision&sni=tesla.com&fp=edge&pbk=lGo_LIHhK651IFt8oXJqtzgOadAfHx3w9zMeP8burAc&sid=bffe63b7ab&packetEncoding=xudp#%E5%B0%8F%E9%B3%84%E9%B1%BC%E9%A6%99%E6%B8%AF'
    const node = parseProxyUri(uri)
    expect(node).not.toBeNull()
    expect(node?.type).toBe('vless')
    if (!node || node.type !== 'vless') return
    expect(node.name).toBe('小鳄鱼香港')
    expect(node.server).toBe('104.208.73.31')
    expect(node.port).toBe(443)
    expect(node.tls).toBe(true)
    expect(node.flow).toBe('xtls-rprx-vision')
    expect(node.servername).toBe('tesla.com')
    expect(node.clientFingerprint).toBe('edge')
    expect(node.realityPublicKey).toBe('lGo_LIHhK651IFt8oXJqtzgOadAfHx3w9zMeP8burAc')
    expect(node.realityShortId).toBe('bffe63b7ab')
    expect(node.packetEncoding).toBe('xudp')

    const reparsed = parseProxyUri(serializeProxyUri(node))
    expect(reparsed).toMatchObject({
      type: 'vless',
      name: '小鳄鱼香港',
      server: '104.208.73.31',
      port: 443,
      uuid: 'd50a0e06-b1f1-4e99-9861-6abfce5618f5',
      flow: 'xtls-rprx-vision',
      realityPublicKey: 'lGo_LIHhK651IFt8oXJqtzgOadAfHx3w9zMeP8burAc',
      realityShortId: 'bffe63b7ab',
    })
  })

  it('parses and round-trips VLESS WS + TLS with IPv6 host', () => {
    const uri =
      'vless://11111111-1111-1111-1111-111111111111@[2001:db8::1]:8443?type=ws&security=tls&sni=cdn.example.com&path=%2Fws%3Fed%3D2048&host=ws.example.com#IPv6%20WS'
    const node = parseProxyUri(uri)
    expect(node).not.toBeNull()
    if (!node || node.type !== 'vless') return
    expect(node.server).toBe('2001:db8::1')
    expect(node.network).toBe('ws')
    expect(node.wsPath).toBe('/ws?ed=2048')
    expect(node.wsHost).toBe('ws.example.com')

    const serialized = serializeProxyUri(node)
    expect(serialized).toContain('@[2001:db8::1]:8443')
    const reparsed = parseProxyUri(serialized)
    expect(reparsed).toMatchObject({
      server: '2001:db8::1',
      port: 8443,
      wsPath: '/ws?ed=2048',
      wsHost: 'ws.example.com',
    })
  })

  it('parses SIP002 and legacy full-base64 Shadowsocks URIs', () => {
    const sip002Creds = encodeBase64Utf8('aes-256-gcm:my-secret').replace(/=+$/, '')
    const sip002 = `ss://${sip002Creds}@1.2.3.4:8388?plugin=obfs-local%3Bobfs%3Dhttp#SS%20SIP002`
    const node1 = parseProxyUri(sip002)
    expect(node1).toMatchObject({
      type: 'ss',
      name: 'SS SIP002',
      server: '1.2.3.4',
      port: 8388,
      cipher: 'aes-256-gcm',
      password: 'my-secret',
      plugin: 'obfs-local',
      pluginOpts: 'obfs=http',
    })

    const legacyPayload = encodeBase64Utf8('chacha20-ietf-poly1305:legacy-pass@5.6.7.8:9999')
    const node2 = parseProxyUri(`ss://${legacyPayload}#Legacy`)
    expect(node2).toMatchObject({
      type: 'ss',
      name: 'Legacy',
      server: '5.6.7.8',
      port: 9999,
      cipher: 'chacha20-ietf-poly1305',
      password: 'legacy-pass',
    })

    if (node1) {
      expect(parseProxyUri(serializeProxyUri(node1))).toMatchObject({
        type: 'ss',
        server: '1.2.3.4',
        cipher: 'aes-256-gcm',
        password: 'my-secret',
        plugin: 'obfs-local',
      })
    }
  })

  it('parses and round-trips Trojan', () => {
    const uri =
      'trojan://pass%21word@trojan.example.com:443?type=grpc&security=tls&sni=trojan.example.com&serviceName=my-grpc&allowInsecure=1#Trojan%20GRPC'
    const node = parseProxyUri(uri)
    expect(node).toMatchObject({
      type: 'trojan',
      name: 'Trojan GRPC',
      server: 'trojan.example.com',
      port: 443,
      password: 'pass!word',
      network: 'grpc',
      sni: 'trojan.example.com',
      grpcServiceName: 'my-grpc',
      skipCertVerify: true,
    })
    if (node) {
      expect(parseProxyUri(serializeProxyUri(node))).toMatchObject({
        type: 'trojan',
        password: 'pass!word',
        grpcServiceName: 'my-grpc',
        skipCertVerify: true,
      })
    }
  })

  it('parses and round-trips VMess with UTF-8 Chinese name', () => {
    const vmessJson = JSON.stringify({
      v: '2',
      ps: '日本东京 WS',
      add: 'jp.example.com',
      port: '443',
      id: '22222222-2222-2222-2222-222222222222',
      aid: '0',
      scy: 'auto',
      net: 'ws',
      type: 'none',
      host: 'jp-host.example.com',
      path: '/vmess',
      tls: 'tls',
      sni: 'jp-sni.example.com',
    })
    const node = parseProxyUri(`vmess://${encodeBase64Utf8(vmessJson)}`)
    expect(node).toMatchObject({
      type: 'vmess',
      name: '日本东京 WS',
      server: 'jp.example.com',
      port: 443,
      uuid: '22222222-2222-2222-2222-222222222222',
      network: 'ws',
      tls: true,
      wsHost: 'jp-host.example.com',
      wsPath: '/vmess',
      servername: 'jp-sni.example.com',
    })
    if (node) {
      expect(parseProxyUri(serializeProxyUri(node))).toMatchObject({
        type: 'vmess',
        name: '日本东京 WS',
        wsPath: '/vmess',
      })
    }
  })

  it('parses and round-trips Hysteria2 (hy2:// and hysteria2://) and TUIC', () => {
    const hy2 = parseProxyUri(
      'hy2://secret@hy.example.com:8443?sni=hy.example.com&obfs=salamander&obfs-password=obfspw&mport=20000-30000&insecure=1#HY2',
    )
    expect(hy2).toMatchObject({
      type: 'hysteria2',
      name: 'HY2',
      server: 'hy.example.com',
      port: 8443,
      password: 'secret',
      sni: 'hy.example.com',
      obfs: 'salamander',
      obfsPassword: 'obfspw',
      ports: '20000-30000',
      skipCertVerify: true,
    })
    if (hy2) {
      expect(parseProxyUri(serializeProxyUri(hy2))).toMatchObject({
        type: 'hysteria2',
        obfs: 'salamander',
        obfsPassword: 'obfspw',
        ports: '20000-30000',
      })
    }

    const tuic = parseProxyUri(
      'tuic://33333333-3333-3333-3333-333333333333:tuic-pass@tuic.example.com:443?sni=tuic.example.com&alpn=h3&congestion_control=bbr&udp_relay_mode=native&reduce_rtt=1#TUIC',
    )
    expect(tuic).toMatchObject({
      type: 'tuic',
      name: 'TUIC',
      server: 'tuic.example.com',
      port: 443,
      uuid: '33333333-3333-3333-3333-333333333333',
      password: 'tuic-pass',
      congestionController: 'bbr',
      udpRelayMode: 'native',
      reduceRtt: true,
    })
    if (tuic) {
      expect(parseProxyUri(serializeProxyUri(tuic))).toMatchObject({
        type: 'tuic',
        congestionController: 'bbr',
        reduceRtt: true,
      })
    }
  })

  it('imports Base64 subscription blobs and excludes disabled nodes from serialization', () => {
    const first = parseProxyUri('trojan://pw1@a.example.com:443#NodeA')!
    const second = parseProxyUri('trojan://pw2@b.example.com:443#NodeB')!
    second.enabled = false

    const base64 = serializeNodesToBase64([first, second])
    const imported = importNodesFromText(base64)
    expect(imported.errors).toEqual([])
    expect(imported.nodes).toHaveLength(1)
    expect(imported.nodes[0].name).toBe('NodeA')
  })

  it('parses and round-trips VLESS Reality X25519MLKEM768 and PQ encryption', () => {
    const uri =
      'vless://d50a0e06-b1f1-4e99-9861-6abfce5618f5@104.208.73.31:443?encryption=mlkem768x25519plus.native.1rtt.testkey&type=tcp&security=reality&flow=xtls-rprx-vision&sni=tesla.com&fp=chrome&pbk=pk-test&sid=ab12&support-x25519mlkem768=true#PQ-Reality'
    const node = parseProxyUri(uri)
    expect(node).toMatchObject({
      type: 'vless',
      name: 'PQ-Reality',
      encryption: 'mlkem768x25519plus.native.1rtt.testkey',
      supportX25519Mlkem768: true,
    })
    if (!node) return
    const serialized = serializeProxyUri(node)
    expect(serialized).toContain('support-x25519mlkem768=true')
    expect(serialized).toContain('encryption=mlkem768x25519plus.native.1rtt.testkey')
    expect(parseProxyUri(serialized)).toMatchObject({
      type: 'vless',
      encryption: 'mlkem768x25519plus.native.1rtt.testkey',
      supportX25519Mlkem768: true,
    })
  })

  it('parses and round-trips VLESS XHTTP (and splithttp alias) and H2', () => {
    const xhttpUri =
      'vless://11111111-1111-1111-1111-111111111111@xhttp.example.com:443?encryption=none&type=splithttp&security=tls&sni=xhttp.example.com&host=cdn.example.com&path=%2Fxh&mode=stream-one&extra=%7B%22xPaddingBytes%22%3A%22100-500%22%7D#XHTTP'
    const xhttpNode = parseProxyUri(xhttpUri)
    expect(xhttpNode).toMatchObject({
      type: 'vless',
      name: 'XHTTP',
      network: 'xhttp',
      xhttpPath: '/xh',
      xhttpHost: 'cdn.example.com',
      xhttpMode: 'stream-one',
      xhttpExtra: '{"xPaddingBytes":"100-500"}',
    })
    if (xhttpNode) {
      const serialized = serializeProxyUri(xhttpNode)
      expect(serialized).toContain('type=xhttp')
      expect(serialized).toContain('mode=stream-one')
      expect(parseProxyUri(serialized)).toMatchObject({
        type: 'vless',
        network: 'xhttp',
        xhttpPath: '/xh',
        xhttpHost: 'cdn.example.com',
        xhttpMode: 'stream-one',
        xhttpExtra: '{"xPaddingBytes":"100-500"}',
      })
    }

    const h2Uri =
      'trojan://pw@h2.example.com:443?type=h2&sni=h2.example.com&path=%2Fh2&host=a.example.com%2Cb.example.com#Trojan-H2'
    const h2Node = parseProxyUri(h2Uri)
    expect(h2Node).toMatchObject({
      type: 'trojan',
      network: 'h2',
      h2Path: '/h2',
      h2Host: 'a.example.com,b.example.com',
    })
    if (h2Node) {
      expect(parseProxyUri(serializeProxyUri(h2Node))).toMatchObject({
        type: 'trojan',
        network: 'h2',
        h2Path: '/h2',
      })
    }
  })

  it('parses and round-trips AnyTLS, WireGuard, SOCKS5, and HTTP/HTTPS proxies', () => {
    const anytls = parseProxyUri(
      'anytls://any-pass@any.example.com:8443?sni=any.example.com&fp=chrome&alpn=h2%2Chttp%2F1.1&insecure=1#AnyTLS-HK',
    )
    expect(anytls).toMatchObject({
      type: 'anytls',
      name: 'AnyTLS-HK',
      server: 'any.example.com',
      port: 8443,
      password: 'any-pass',
      sni: 'any.example.com',
      clientFingerprint: 'chrome',
      alpn: ['h2', 'http/1.1'],
      skipCertVerify: true,
    })
    if (anytls) {
      expect(parseProxyUri(serializeProxyUri(anytls))).toMatchObject({
        type: 'anytls',
        password: 'any-pass',
        sni: 'any.example.com',
      })
    }

    const wg = parseProxyUri(
      'wireguard://priv+key/with==@162.159.192.1:2408?publickey=pub+key/123=&address=172.16.0.2/32,2606:4700::1/128&presharedkey=psk123&reserved=12,34,56&mtu=1280#WARP',
    )
    expect(wg).toMatchObject({
      type: 'wireguard',
      name: 'WARP',
      server: '162.159.192.1',
      port: 2408,
      privateKey: 'priv+key/with==',
      publicKey: 'pub+key/123=',
      ip: '172.16.0.2/32',
      ipv6: '2606:4700::1/128',
      preSharedKey: 'psk123',
      reserved: [12, 34, 56],
      mtu: 1280,
    })
    if (wg) {
      expect(parseProxyUri(serializeProxyUri(wg))).toMatchObject({
        type: 'wireguard',
        privateKey: 'priv+key/with==',
        publicKey: 'pub+key/123=',
        reserved: [12, 34, 56],
        mtu: 1280,
      })
    }

    const socksCreds = encodeBase64Utf8('alice:bob123').replace(/=+$/, '')
    const socks = parseProxyUri(`socks://${socksCreds}@socks.example.com:1080#Socks-B64`)
    expect(socks).toMatchObject({
      type: 'socks5',
      name: 'Socks-B64',
      server: 'socks.example.com',
      port: 1080,
      username: 'alice',
      password: 'bob123',
    })
    if (socks) {
      expect(parseProxyUri(serializeProxyUri(socks))).toMatchObject({
        type: 'socks5',
        username: 'alice',
        password: 'bob123',
      })
    }

    const httpProxy = parseProxyUri(
      'https://user:pass@proxy.example.com:8443?sni=p.example.com#HTTPS-Proxy',
    )
    expect(httpProxy).toMatchObject({
      type: 'http',
      name: 'HTTPS-Proxy',
      server: 'proxy.example.com',
      port: 8443,
      username: 'user',
      password: 'pass',
      tls: true,
      sni: 'p.example.com',
    })
    if (httpProxy) {
      expect(parseProxyUri(serializeProxyUri(httpProxy))).toMatchObject({
        type: 'http',
        tls: true,
        username: 'user',
        password: 'pass',
      })
    }
    expect(parseProxyUri('https://example.com')).toBeNull()
  })

  it('round-trips Hysteria2 upmbps/downmbps, handles wrapped base64 imports, and dedupes keys', () => {
    const hy2 = parseProxyUri('hy2://secret@hy.example.com:8443?upmbps=50&downmbps=200#HY2-BW')
    expect(hy2).toMatchObject({
      type: 'hysteria2',
      up: '50 Mbps',
      down: '200 Mbps',
    })
    if (hy2) {
      const serialized = serializeProxyUri(hy2)
      expect(serialized).toContain('upmbps=50')
      expect(serialized).toContain('downmbps=200')
    }

    const raw = serializeNodesToBase64([
      parseProxyUri('trojan://pw1@a.example.com:443#NodeA')!,
      parseProxyUri('anytls://pw2@b.example.com:443#NodeB')!,
    ])
    const wrapped = raw.replace(/(.{16})/g, '$1\n')
    const imported = importNodesFromText(wrapped)
    expect(imported.errors).toEqual([])
    expect(imported.nodes).toHaveLength(2)

    const a1 = parseProxyUri('vless://uuid-1@1.2.3.4:443?type=xhttp&path=%2Fa&mode=auto#Name1')!
    const a2 = parseProxyUri('vless://uuid-1@1.2.3.4:443?type=xhttp&path=%2Fa&mode=auto#Name2')!
    const b1 = parseProxyUri('vless://uuid-1@1.2.3.4:443?type=xhttp&path=%2Fb&mode=auto#Name3')!
    expect(getNodeDuplicateKey(a1)).toBe(getNodeDuplicateKey(a2))
    expect(getNodeDuplicateKey(a1)).not.toBe(getNodeDuplicateKey(b1))
  })

  it('parses Hysteria2 pinSHA256, multi-port authority, hop interval, and case-insensitive aliases', () => {
    const hy2 = parseProxyUri(
      'hy2://secret@hy.example.com:20000-30000/?sni=hy.example.com&allowinsecure=1&pinsha256=AA:BB:CC&mporthopint=30#HY2-Pin',
    )
    expect(hy2).toMatchObject({
      type: 'hysteria2',
      name: 'HY2-Pin',
      server: 'hy.example.com',
      port: 20000,
      ports: '20000-30000',
      hopInterval: 30,
      sni: 'hy.example.com',
      skipCertVerify: true,
      fingerprint: 'AA:BB:CC',
    })
    if (hy2) {
      const serialized = serializeProxyUri(hy2)
      expect(serialized).toContain('pinSHA256=AA%3ABB%3ACC')
      expect(serialized).toContain('mportHopInt=30')
      expect(parseProxyUri(serialized)).toMatchObject({
        type: 'hysteria2',
        skipCertVerify: true,
        fingerprint: 'AA:BB:CC',
        ports: '20000-30000',
        hopInterval: 30,
      })
    }

    const hy2False = parseProxyUri('hy2://secret@hy.example.com:443?insecure=0#HY2-Safe')
    expect(hy2False).toMatchObject({ type: 'hysteria2', skipCertVerify: false })

    const tuic = parseProxyUri(
      'tuic://33333333-3333-3333-3333-333333333333:pw@t.example.com:443?insecure=1&pinSHA256=DD:EE#TUIC-Pin',
    )
    expect(tuic).toMatchObject({
      type: 'tuic',
      skipCertVerify: true,
      fingerprint: 'DD:EE',
    })

    const a1 = parseProxyUri('hy2://pw@1.2.3.4:443?pinSHA256=11:22#A1')!
    const a2 = parseProxyUri('hy2://pw@1.2.3.4:443?pinSHA256=33:44#A2')!
    expect(getNodeDuplicateKey(a1)).not.toBe(getNodeDuplicateKey(a2))
  })

  it('rejects non-URI input cleanly', () => {
    const result = importNodesFromText('proxies:\n  - name: NotSupported\n    type: vless\n')
    expect(result.nodes).toEqual([])
    expect(result.errors.length).toBeGreaterThan(0)
  })
})
