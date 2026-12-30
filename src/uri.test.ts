import { describe, expect, it } from 'vitest'
import {
  encodeBase64Utf8,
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

  it('rejects non-URI input cleanly', () => {
    const result = importNodesFromText('proxies:\n  - name: NotSupported\n    type: vless\n')
    expect(result.nodes).toEqual([])
    expect(result.errors.length).toBeGreaterThan(0)
  })
})
