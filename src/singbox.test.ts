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
})
