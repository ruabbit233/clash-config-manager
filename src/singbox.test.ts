import { describe, expect, it } from 'vitest'
import { createDefaultSubscriptionConfig } from '@shared/schema'
import { renderClashYaml } from './converter/clash'
import { renderSingboxJson } from './converter/singbox'

describe('sing-box 1.13+ renderer', () => {
  it('emits strict 1.13 schema without block/dns outbounds or inbound sniff', () => {
    const config = createDefaultSubscriptionConfig()
    config.settings.enableAutoSelect = true
    config.singbox.enableTun = true
    config.singbox.blockQuic = true
    config.rulePresets.rejectAds = true
    config.nodes = [
      {
        id: 'v1',
        name: 'HK Reality',
        type: 'vless',
        server: '104.208.73.31',
        port: 443,
        enabled: true,
        uuid: 'd50a0e06-b1f1-4e99-9861-6abfce5618f5',
        network: 'tcp',
        tls: true,
        flow: 'xtls-rprx-vision',
        servername: 'tesla.com',
        clientFingerprint: 'random',
        realityPublicKey: 'pk-1',
        realityShortId: 'ab12',
      },
      {
        id: 's1',
        name: 'SS Node',
        type: 'ss',
        server: '1.2.3.4',
        port: 8388,
        enabled: true,
        cipher: '2022-blake3-aes-128-gcm',
        password: 'pw',
      },
      {
        id: 'h1',
        name: 'HY2 Node',
        type: 'hysteria2',
        server: 'hy.example.com',
        port: 8443,
        enabled: true,
        password: 'secret',
        sni: 'hy.example.com',
        obfs: 'salamander',
        obfsPassword: 'opw',
        up: '100 Mbps',
        down: '2 Gbps',
        ports: '20000-40000',
      },
      {
        id: 't1',
        name: 'TUIC Node',
        type: 'tuic',
        server: 'tuic.example.com',
        port: 443,
        enabled: true,
        uuid: '33333333-3333-3333-3333-333333333333',
        password: 'tpw',
        congestionController: 'bbr',
        udpRelayMode: 'native',
        reduceRtt: true,
      },
      {
        id: 'tr1',
        name: 'Trojan WS',
        type: 'trojan',
        server: 'tr.example.com',
        port: 443,
        enabled: true,
        password: 'trpw',
        network: 'ws',
        sni: 'tr.example.com',
        wsPath: '/ws',
        wsHost: 'tr.example.com',
      },
      {
        id: 'vm1',
        name: 'VMess GRPC',
        type: 'vmess',
        server: 'vm.example.com',
        port: 443,
        enabled: true,
        uuid: '22222222-2222-2222-2222-222222222222',
        alterId: 0,
        cipher: 'auto',
        network: 'grpc',
        tls: true,
        servername: 'vm.example.com',
        grpcServiceName: 'grpc-svc',
      },
    ]

    const doc = JSON.parse(renderSingboxJson(config)) as {
      dns: {
        servers: Array<Record<string, unknown>>
        rules: Array<Record<string, unknown>>
        final: string
        strategy: string
      }
      inbounds: Array<Record<string, unknown>>
      outbounds: Array<Record<string, unknown>>
      route: {
        default_domain_resolver: string
        rules: Array<Record<string, unknown>>
        rule_set?: Array<{ tag: string; format: string; url: string }>
        final: string
      }
      experimental: { cache_file: { enabled: boolean; store_fakeip?: boolean } }
    }

    // Inbounds must not contain removed sniff fields
    for (const inbound of doc.inbounds) {
      expect('sniff' in inbound).toBe(false)
      expect('sniff_override_destination' in inbound).toBe(false)
    }
    expect(doc.inbounds.some((i) => i.type === 'tun')).toBe(true)

    // Outbounds must not contain removed block/dns types
    const outTypes = doc.outbounds.map((o) => o.type)
    expect(outTypes).not.toContain('block')
    expect(outTypes).not.toContain('dns')
    expect(outTypes).toContain('shadowsocks')

    const vless = doc.outbounds.find((o) => o.tag === 'HK Reality') as {
      tls: { utls: { fingerprint: string }; reality: { enabled: boolean; public_key: string } }
    }
    expect(vless.tls.utls.fingerprint).toBe('randomized')
    expect(vless.tls.reality).toEqual({
      enabled: true,
      public_key: 'pk-1',
      short_id: 'ab12',
    })

    const hy2 = doc.outbounds.find((o) => o.tag === 'HY2 Node') as {
      up_mbps: number
      down_mbps: number
      server_ports: string[]
      obfs: { type: string; password: string }
    }
    expect(hy2.up_mbps).toBe(100)
    expect(hy2.down_mbps).toBe(2000)
    expect(hy2.server_ports).toEqual(['20000:40000'])
    expect(hy2.obfs).toEqual({ type: 'salamander', password: 'opw' })

    // DNS 1.12/1.13 typed servers with domain_resolver for hostname DoH
    const cnDns = doc.dns.servers.find((s) => s.tag === 'cn-dns')
    expect(cnDns).toMatchObject({
      type: 'https',
      server: 'dns.alidns.com',
      domain_resolver: 'bootstrap-dns',
    })
    const remoteDns = doc.dns.servers.find((s) => s.tag === 'remote-dns')
    expect(remoteDns).toMatchObject({
      type: 'https',
      server: '1.1.1.1',
      detour: 'PROXY',
    })
    expect(doc.dns.servers.some((s) => s.type === 'fakeip')).toBe(true)

    // Route actions and default_domain_resolver
    expect(doc.route.default_domain_resolver).toBe('bootstrap-dns')
    expect(doc.route.rules[0]).toEqual({ action: 'sniff' })
    expect(doc.route.rules[1]).toEqual({ protocol: 'dns', action: 'hijack-dns' })
    expect(doc.route.rules[2]).toEqual({ protocol: 'quic', action: 'reject' })
    expect(doc.route.rules.some((r) => r.action === 'reject' && Array.isArray(r.rule_set))).toBe(
      true,
    )
    expect(doc.experimental.cache_file).toEqual({ enabled: true, store_fakeip: true })
  })

  it('applies shared rules to both cores and isolates Clash/sing-box scoped rules', () => {
    const config = createDefaultSubscriptionConfig()
    config.customRules = [
      {
        id: 'r1',
        enabled: true,
        scope: 'all',
        type: 'DOMAIN-SUFFIX',
        value: 'edu.cn',
        action: 'DIRECT',
      },
      {
        id: 'r2',
        enabled: true,
        scope: 'clash',
        type: 'DOMAIN-SUFFIX',
        value: 'clash-only.example.com',
        action: 'DIRECT',
      },
      {
        id: 'r3',
        enabled: true,
        scope: 'singbox',
        type: 'DOMAIN-SUFFIX',
        value: 'sb-only.example.com',
        action: 'PROXY',
      },
      {
        id: 'r4',
        enabled: true,
        scope: 'all',
        type: 'PROTOCOL',
        value: 'bittorrent',
        action: 'DIRECT',
      },
      {
        id: 'r5',
        enabled: true,
        scope: 'all',
        type: 'GEOIP',
        value: 'US',
        action: 'PROXY',
      },
    ]

    const clashYaml = renderClashYaml(config)
    expect(clashYaml).toContain('DOMAIN-SUFFIX,edu.cn,DIRECT')
    expect(clashYaml).toContain('DOMAIN-SUFFIX,clash-only.example.com,DIRECT')
    expect(clashYaml).not.toContain('sb-only.example.com')
    expect(clashYaml).not.toContain('PROTOCOL,bittorrent')
    expect(clashYaml).toContain('GEOIP,US,PROXY')

    const sbDoc = JSON.parse(renderSingboxJson(config)) as {
      route: {
        rules: Array<Record<string, unknown>>
        rule_set?: Array<{ tag: string; url: string }>
      }
    }
    const sbJson = JSON.stringify(sbDoc.route.rules)
    expect(sbJson).toContain('edu.cn')
    expect(sbJson).toContain('sb-only.example.com')
    expect(sbJson).not.toContain('clash-only.example.com')
    expect(
      sbDoc.route.rules.some((r) => Array.isArray(r.protocol) && r.protocol[0] === 'bittorrent'),
    ).toBe(true)
    expect(sbDoc.route.rule_set?.some((rs) => rs.tag === 'geoip-us')).toBe(true)
  })

  it('omits remote rule_set in inline-offline mode while keeping ip_is_private and AI rules', () => {
    const config = createDefaultSubscriptionConfig()
    config.singbox.ruleSetMode = 'inline-offline'
    config.singbox.enableFakeIp = false
    config.rulePresets.aiProxy = true
    config.nodes = []

    const sbDoc = JSON.parse(renderSingboxJson(config)) as {
      route: { rules: Array<Record<string, unknown>>; rule_set?: unknown }
      dns: { servers: Array<Record<string, unknown>> }
    }
    expect(sbDoc.route.rule_set).toBeUndefined()
    expect(sbDoc.route.rules.some((r) => r.ip_is_private === true)).toBe(true)
    expect(
      sbDoc.route.rules.some(
        (r) => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('openai.com'),
      ),
    ).toBe(true)
    expect(sbDoc.dns.servers.some((s) => s.type === 'fakeip')).toBe(false)
  })

  it('renders xhttp, h2, trojan httpupgrade, anytls, socks5, http, and wireguard endpoints', () => {
    const config = createDefaultSubscriptionConfig()
    config.nodes = [
      {
        id: 'n-xh',
        name: 'VLESS XHTTP',
        type: 'vless',
        server: 'xh.example.com',
        port: 443,
        enabled: true,
        uuid: 'u1',
        network: 'xhttp',
        tls: true,
        xhttpPath: '/xh',
        xhttpHost: 'cdn.example.com',
        xhttpMode: 'packet-up',
      },
      {
        id: 'n-tr-hu',
        name: 'Trojan HU',
        type: 'trojan',
        server: 'tr.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        network: 'httpupgrade',
        httpUpgradePath: '/hu',
        httpUpgradeHost: 'tr.example.com',
      },
      {
        id: 'n-h2',
        name: 'VMess H2',
        type: 'vmess',
        server: 'vm.example.com',
        port: 443,
        enabled: true,
        uuid: 'u2',
        alterId: 0,
        cipher: 'auto',
        network: 'h2',
        tls: true,
        h2Path: '/h2',
        h2Host: 'a.example.com,b.example.com',
      },
      {
        id: 'n-any',
        name: 'AnyTLS Node',
        type: 'anytls',
        server: 'any.example.com',
        port: 443,
        enabled: true,
        password: 'apw',
        sni: 'any.example.com',
        idleSessionCheckInterval: 30,
        idleSessionTimeout: 60,
        minIdleSession: 2,
      },
      {
        id: 'n-wg',
        name: 'WG Endpoint',
        type: 'wireguard',
        server: '162.159.192.1',
        port: 2408,
        enabled: true,
        privateKey: 'priv',
        publicKey: 'pub',
        ip: '172.16.0.2',
        ipv6: '2606:4700::1',
        reserved: [1, 2, 3],
        mtu: 1280,
      },
      {
        id: 'n-socks',
        name: 'SOCKS Node',
        type: 'socks5',
        server: 's.example.com',
        port: 1080,
        enabled: true,
        username: 'u',
        password: 'p',
        udp: false,
      },
      {
        id: 'n-http',
        name: 'HTTP Node',
        type: 'http',
        server: 'p.example.com',
        port: 8443,
        enabled: true,
        tls: true,
        sni: 'p.example.com',
      },
    ]

    const doc = JSON.parse(renderSingboxJson(config)) as {
      endpoints?: Array<Record<string, unknown>>
      outbounds: Array<Record<string, unknown>>
    }

    const byTag = new Map(doc.outbounds.map((o) => [o.tag as string, o]))
    expect(byTag.get('VLESS XHTTP')).toMatchObject({
      type: 'vless',
      transport: { type: 'xhttp', path: '/xh', host: 'cdn.example.com', mode: 'packet-up' },
    })
    expect(byTag.get('Trojan HU')).toMatchObject({
      type: 'trojan',
      transport: { type: 'httpupgrade', path: '/hu', host: 'tr.example.com' },
    })
    expect(byTag.get('VMess H2')).toMatchObject({
      type: 'vmess',
      transport: { type: 'http', path: '/h2', host: ['a.example.com', 'b.example.com'] },
    })
    expect(byTag.get('AnyTLS Node')).toMatchObject({
      type: 'anytls',
      password: 'apw',
      idle_session_check_interval: '30s',
      idle_session_timeout: '60s',
      min_idle_session: 2,
    })
    expect(byTag.get('SOCKS Node')).toMatchObject({
      type: 'socks',
      version: '5',
      username: 'u',
      password: 'p',
      network: 'tcp',
    })
    expect(byTag.get('HTTP Node')).toMatchObject({
      type: 'http',
      tls: { enabled: true, server_name: 'p.example.com' },
    })

    // WireGuard must be in top-level endpoints, NOT outbounds, and referenced by selector
    expect(byTag.has('WG Endpoint')).toBe(false)
    expect(doc.endpoints).toHaveLength(1)
    expect(doc.endpoints?.[0]).toMatchObject({
      type: 'wireguard',
      tag: 'WG Endpoint',
      address: ['172.16.0.2/32', '2606:4700::1/128'],
      private_key: 'priv',
      mtu: 1280,
      peers: [
        {
          address: '162.159.192.1',
          port: 2408,
          public_key: 'pub',
          reserved: [1, 2, 3],
          allowed_ips: ['0.0.0.0/0', '::/0'],
        },
      ],
    })
    const selector = doc.outbounds.find((o) => o.type === 'selector') as { outbounds: string[] }
    expect(selector.outbounds).toContain('WG Endpoint')
  })

  it('fixes hysteria2 server_ports conflict, fingerprint insecure fallback, WS ed, gRPC, and SS obfs for sing-box 1.13', () => {
    const config = createDefaultSubscriptionConfig()
    config.nodes = [
      {
        id: 'hy1',
        name: 'HY2 Hop',
        type: 'hysteria2',
        server: 'hy.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        sni: 'hy.example.com',
        fingerprint: 'AA:BB:CC',
        ports: '443,20000-30000',
        hopInterval: 30,
      },
      {
        id: 'vws',
        name: 'VLESS WS ED',
        type: 'vless',
        server: 'ws.example.com',
        port: 443,
        enabled: true,
        uuid: 'u1',
        network: 'ws',
        tls: true,
        flow: 'xtls-rprx-vision',
        packetEncoding: 'invalid-mode',
        wsPath: '/?ed=2048',
      },
      {
        id: 'tr-grpc',
        name: 'Trojan Empty GRPC',
        type: 'trojan',
        server: 'g.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        network: 'grpc',
      },
      {
        id: 'ss-obfs',
        name: 'SS Obfs',
        type: 'ss',
        server: 'ss.example.com',
        port: 443,
        enabled: true,
        cipher: 'aes-256-gcm',
        password: 'pw',
        plugin: 'obfs',
        pluginOpts: 'mode=http;host=bing.com',
      },
    ]

    const doc = JSON.parse(renderSingboxJson(config)) as {
      outbounds: Array<Record<string, unknown>>
    }
    const byTag = new Map(doc.outbounds.map((o) => [o.tag as string, o]))

    const hy2 = byTag.get('HY2 Hop')!
    expect('server_port' in hy2).toBe(false)
    expect(hy2.server_ports).toEqual(['443:443', '20000:30000'])
    expect(hy2.hop_interval).toBe('30s')
    expect((hy2.tls as Record<string, unknown>).insecure).toBe(true)
    expect('certificate_sha256' in (hy2.tls as Record<string, unknown>)).toBe(false)

    const vws = byTag.get('VLESS WS ED')!
    expect('flow' in vws).toBe(false)
    expect('packet_encoding' in vws).toBe(false)
    expect(vws.transport).toEqual({
      type: 'ws',
      path: '/',
      max_early_data: 2048,
      early_data_header_name: 'Sec-WebSocket-Protocol',
    })

    expect(byTag.get('Trojan Empty GRPC')?.transport).toEqual({ type: 'grpc' })

    expect(byTag.get('SS Obfs')).toMatchObject({
      type: 'shadowsocks',
      plugin: 'obfs-local',
      plugin_opts: 'obfs=http;obfs-host=bing.com',
    })
  })
})
