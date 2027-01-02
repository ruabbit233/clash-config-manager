import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import {
  cleanCustomRuleValue,
  createDefaultSubscriptionConfig,
  parseStoredConfig,
  validateCustomRuleValue,
  validateSubscriptionConfig,
} from '@shared/schema'
import { renderClashYaml } from './converter/clash'
import {
  detectTargetFromUserAgent,
  isAllowedPublicUserAgent,
  parseExplicitTarget,
} from './converter/detect'

describe('client target detection', () => {
  it('parses explicit target query params', () => {
    expect(parseExplicitTarget('clash')).toBe('clash')
    expect(parseExplicitTarget('mihomo')).toBe('clash')
    expect(parseExplicitTarget('yaml')).toBe('clash')
    expect(parseExplicitTarget('singbox')).toBe('singbox')
    expect(parseExplicitTarget('sing-box')).toBe('singbox')
    expect(parseExplicitTarget('sfa')).toBe('singbox')
    expect(parseExplicitTarget('json')).toBe('singbox')
    expect(parseExplicitTarget('uri')).toBe('uri')
    expect(parseExplicitTarget('base64')).toBe('uri')
    expect(parseExplicitTarget('shadowrocket')).toBe('uri')
    expect(parseExplicitTarget('unknown')).toBeNull()
  })

  it('detects target from User-Agent', () => {
    expect(detectTargetFromUserAgent('Clash/1.18.0')).toBe('clash')
    expect(detectTargetFromUserAgent('clash-verge/v2.0.0 mihomo')).toBe('clash')
    expect(detectTargetFromUserAgent('Karing/1.0.28')).toBe('singbox')
    expect(detectTargetFromUserAgent('HiddifyNext/2.5.0')).toBe('singbox')
    expect(detectTargetFromUserAgent('sing-box 1.13.0')).toBe('singbox')
    expect(detectTargetFromUserAgent('Shadowrocket/2100')).toBe('uri')
    expect(detectTargetFromUserAgent('v2rayN/6.50')).toBe('uri')
  })

  it('allows proxy client User-Agents and rejects generic browsers', () => {
    expect(isAllowedPublicUserAgent('ClashForWindows/0.20')).toBe(true)
    expect(isAllowedPublicUserAgent('Karing/1.0')).toBe(true)
    expect(isAllowedPublicUserAgent('HiddifyNext/2.0')).toBe(true)
    expect(isAllowedPublicUserAgent('Mozilla/5.0 Chrome/130')).toBe(false)
  })
})

describe('Clash YAML renderer compatibility', () => {
  it('renders universal YAML without .mrs, format:, listen: :53, rule-set fake-ip-filter, or system policy', () => {
    const config = createDefaultSubscriptionConfig()
    config.settings.enableAutoSelect = true
    config.settings.enableFallback = true
    config.dns.nameserverPolicy = [
      { domain: '+.edu.cn', server: 'system' },
      { domain: '+.corp.local', server: '10.0.0.53' },
    ]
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
        scope: 'all',
        type: 'IP-CIDR',
        value: '10.20.0.0/16',
        action: 'DIRECT',
        noResolve: true,
      },
      {
        id: 'r3',
        enabled: false,
        scope: 'all',
        type: 'DOMAIN',
        value: 'disabled.test',
        action: 'REJECT',
      },
    ]
    config.nodes = [
      {
        id: 'n1',
        name: 'HK Node',
        type: 'vless',
        server: '1.2.3.4',
        port: 443,
        enabled: true,
        uuid: 'd50a0e06-b1f1-4e99-9861-6abfce5618f5',
        network: 'tcp',
        tls: true,
        flow: 'xtls-rprx-vision',
        servername: 'tesla.com',
        realityPublicKey: 'pk',
        realityShortId: 'ab',
      },
      {
        id: 'n2',
        name: 'HK Node',
        type: 'trojan',
        server: '5.6.7.8',
        port: 443,
        enabled: true,
        password: 'pw',
        network: 'tcp',
      },
      {
        id: 'n3',
        name: 'Disabled Node',
        type: 'ss',
        server: '9.9.9.9',
        port: 8388,
        enabled: false,
        cipher: 'aes-256-gcm',
        password: 'pw',
      },
    ]

    const yamlText = renderClashYaml(config)
    expect(yamlText).not.toContain('.mrs')
    expect(yamlText).not.toContain('format:')
    expect(yamlText).not.toContain('listen:')
    expect(yamlText).not.toContain('rule-set:fakeip-filter')
    expect(yamlText).not.toContain('system')
    expect(yamlText).not.toContain('disabled.test')
    expect(yamlText).not.toContain('Disabled Node')

    const parsed = parseYaml(yamlText) as Record<string, unknown>
    expect(parsed['mixed-port']).toBe(7890)
    expect(parsed.mode).toBe('rule')

    const proxies = parsed.proxies as Array<Record<string, unknown>>
    expect(proxies.map((p) => p.name)).toEqual(['HK Node', 'HK Node (2)'])

    const groups = parsed['proxy-groups'] as Array<{
      name: string
      type: string
      proxies: string[]
    }>
    expect(groups.map((g) => g.name)).toEqual(['PROXY', '自动选择', '故障转移'])
    expect(groups[0].proxies).toEqual(['自动选择', '故障转移', 'HK Node', 'HK Node (2)'])

    const rules = parsed.rules as string[]
    expect(rules[0]).toBe('DOMAIN-SUFFIX,edu.cn,DIRECT')
    expect(rules[1]).toBe('IP-CIDR,10.20.0.0/16,DIRECT,no-resolve')
    expect(rules[rules.length - 1]).toBe('MATCH,PROXY')

    const dns = parsed.dns as Record<string, unknown>
    expect(dns['nameserver-policy']).toEqual({ '+.corp.local': '10.0.0.53' })
  })

  it('supports inline-offline mode and falls back to DIRECT when no nodes are enabled', () => {
    const config = createDefaultSubscriptionConfig()
    config.rulePresets.mode = 'inline-offline'
    config.settings.enableAutoSelect = true
    config.settings.enableFallback = true
    config.nodes = []

    const parsed = parseYaml(renderClashYaml(config)) as Record<string, unknown>
    expect(parsed['rule-providers']).toBeUndefined()
    const groups = parsed['proxy-groups'] as Array<{ name: string; proxies: string[] }>
    expect(groups).toHaveLength(1)
    expect(groups[0].proxies).toEqual(['DIRECT'])
    const rules = parsed.rules as string[]
    expect(rules).toContain('IP-CIDR,192.168.0.0/16,DIRECT,no-resolve')
    expect(rules).toContain('DOMAIN-SUFFIX,cn,DIRECT')
    expect(rules).toContain('GEOIP,CN,DIRECT')
    expect(rules).toContain('DOMAIN-SUFFIX,openai.com,PROXY')
    expect(rules).toContain('DOMAIN-SUFFIX,claude.ai,PROXY')
    expect(rules[rules.length - 1]).toBe('MATCH,PROXY')
  })

  it('emits VLESS X25519MLKEM768 and PQ encryption with global toggle and per-node override', () => {
    const config = createDefaultSubscriptionConfig()
    config.rulePresets.realityX25519Mlkem768 = true
    config.nodes = [
      {
        id: 'n1',
        name: 'Inherit PQ',
        type: 'vless',
        server: '1.1.1.1',
        port: 443,
        enabled: true,
        uuid: 'u1',
        network: 'tcp',
        tls: true,
        realityPublicKey: 'pk1',
        realityShortId: 's1',
        encryption: 'mlkem768x25519plus.native.1rtt.key',
      },
      {
        id: 'n2',
        name: 'Opt Out PQ',
        type: 'vless',
        server: '2.2.2.2',
        port: 443,
        enabled: true,
        uuid: 'u2',
        network: 'tcp',
        tls: true,
        realityPublicKey: 'pk2',
        supportX25519Mlkem768: false,
      },
    ]

    const parsed = parseYaml(renderClashYaml(config)) as {
      proxies: Array<{
        name: string
        encryption?: string
        'reality-opts': Record<string, unknown>
      }>
    }
    expect(parsed.proxies[0].encryption).toBe('mlkem768x25519plus.native.1rtt.key')
    expect(parsed.proxies[0]['reality-opts']['support-x25519mlkem768']).toBe(true)
    expect(parsed.proxies[1]['reality-opts']['support-x25519mlkem768']).toBeUndefined()
  })

  it('supports rejectAds toggle and custom ruleSetMirror URLs', () => {
    const config = createDefaultSubscriptionConfig()
    config.rulePresets.rejectAds = true
    config.rulePresets.ruleSetMirror =
      'https://testingcf.jsdelivr.net/gh/Loyalsoldier/clash-rules@release///'

    const validated = validateSubscriptionConfig(config)
    expect(validated.ok).toBe(true)
    if (!validated.ok) return
    expect(validated.data.rulePresets.ruleSetMirror).toBe(
      'https://testingcf.jsdelivr.net/gh/Loyalsoldier/clash-rules@release',
    )

    const parsed = parseYaml(renderClashYaml(validated.data)) as Record<string, unknown>
    const providers = parsed['rule-providers'] as Record<string, { url: string }>
    expect(providers.reject.url).toBe(
      'https://testingcf.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt',
    )
    expect(parsed.rules as string[]).toContain('RULE-SET,reject,REJECT')

    const disabledAds = createDefaultSubscriptionConfig()
    disabledAds.rulePresets.rejectAds = false
    const parsedNoAds = parseYaml(renderClashYaml(disabledAds)) as Record<string, unknown>
    expect(parsedNoAds.rules as string[]).not.toContain('RULE-SET,reject,REJECT')

    const badMirror = createDefaultSubscriptionConfig()
    badMirror.rulePresets.ruleSetMirror = 'ftp://invalid.example.com'
    expect(validateSubscriptionConfig(badMirror).ok).toBe(false)
  })

  it('renders xhttp, httpupgrade fix, h2, anytls, wireguard, socks5, and http for Clash YAML', () => {
    const config = createDefaultSubscriptionConfig()
    config.nodes = [
      {
        id: 'n-xhttp',
        name: 'VLESS XHTTP',
        type: 'vless',
        server: 'xh.example.com',
        port: 443,
        enabled: true,
        uuid: 'u1',
        network: 'xhttp',
        tls: true,
        servername: 'xh.example.com',
        xhttpPath: '/xh',
        xhttpHost: 'cdn.example.com',
        xhttpMode: 'stream-one',
        xhttpExtra: '{"xPaddingBytes":"100-500"}',
      },
      {
        id: 'n-hu',
        name: 'VLESS HU',
        type: 'vless',
        server: 'hu.example.com',
        port: 443,
        enabled: true,
        uuid: 'u2',
        network: 'httpupgrade',
        tls: true,
        httpUpgradePath: '/up',
        httpUpgradeHost: 'hu.example.com',
      },
      {
        id: 'n-h2',
        name: 'Trojan H2',
        type: 'trojan',
        server: 'h2.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        network: 'h2',
        h2Path: '/h2',
        h2Host: 'a.example.com, b.example.com',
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
        idleSessionTimeout: 60,
      },
      {
        id: 'n-wg',
        name: 'WG Node',
        type: 'wireguard',
        server: '162.159.192.1',
        port: 2408,
        enabled: true,
        privateKey: 'priv',
        publicKey: 'pub',
        ip: '172.16.0.2/32',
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

    const parsed = parseYaml(renderClashYaml(config)) as {
      proxies: Array<Record<string, unknown>>
    }
    const byName = new Map(parsed.proxies.map((p) => [p.name as string, p]))

    expect(byName.get('VLESS XHTTP')).toMatchObject({
      type: 'vless',
      network: 'xhttp',
      'xhttp-opts': {
        path: '/xh',
        host: 'cdn.example.com',
        mode: 'stream-one',
        xPaddingBytes: '100-500',
      },
    })
    expect(byName.get('VLESS HU')).toMatchObject({
      type: 'vless',
      network: 'ws',
      'ws-opts': {
        'v2ray-http-upgrade': true,
        path: '/up',
        headers: { Host: 'hu.example.com' },
      },
    })
    expect(byName.get('Trojan H2')).toMatchObject({
      type: 'trojan',
      network: 'h2',
      'h2-opts': {
        path: '/h2',
        host: ['a.example.com', 'b.example.com'],
      },
    })
    expect(byName.get('AnyTLS Node')).toMatchObject({
      type: 'anytls',
      password: 'apw',
      sni: 'any.example.com',
      'idle-session-timeout': 60,
    })
    expect(byName.get('WG Node')).toMatchObject({
      type: 'wireguard',
      ip: '172.16.0.2/32',
      'private-key': 'priv',
      'public-key': 'pub',
      reserved: [1, 2, 3],
      mtu: 1280,
      udp: true,
    })
    expect(byName.get('SOCKS Node')).toMatchObject({
      type: 'socks5',
      username: 'u',
      password: 'p',
    })
    expect(byName.get('HTTP Node')).toMatchObject({
      type: 'http',
      tls: true,
      sni: 'p.example.com',
      'skip-cert-verify': false,
    })
  })

  it('always emits skip-cert-verify, fingerprint, udp, hop-interval, WS early data, gRPC, and SS obfs translation for Clash YAML', () => {
    const config = createDefaultSubscriptionConfig()
    config.nodes = [
      {
        id: 'hy1',
        name: 'HY2 Full',
        type: 'hysteria2',
        server: 'hy.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        sni: 'hy.example.com',
        fingerprint: 'AA:BB:CC:DD',
        ports: '443,20000:30000',
        hopInterval: 30,
      },
      {
        id: 'hy2',
        name: 'HY2 Insecure',
        type: 'hysteria2',
        server: 'hy2.example.com',
        port: 443,
        enabled: true,
        password: 'pw',
        skipCertVerify: true,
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
        wsPath: '/ray?ed=2048&foo=1',
        wsHost: 'ws.example.com',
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
        plugin: 'obfs-local',
        pluginOpts: 'obfs=http;obfs-host=bing.com',
      },
    ]

    const parsed = parseYaml(renderClashYaml(config)) as {
      proxies: Array<Record<string, unknown>>
    }
    const byName = new Map(parsed.proxies.map((p) => [p.name as string, p]))

    expect(byName.get('HY2 Full')).toMatchObject({
      type: 'hysteria2',
      udp: true,
      'skip-cert-verify': false,
      fingerprint: 'AA:BB:CC:DD',
      ports: '443,20000-30000',
      'hop-interval': 30,
    })
    expect(byName.get('HY2 Insecure')).toMatchObject({
      type: 'hysteria2',
      udp: true,
      'skip-cert-verify': true,
    })

    const vws = byName.get('VLESS WS ED')!
    expect(vws.flow).toBeUndefined()
    expect(vws.udp).toBe(true)
    expect(vws['skip-cert-verify']).toBe(false)
    expect(vws['ws-opts']).toMatchObject({
      path: '/ray?foo=1',
      headers: { Host: 'ws.example.com' },
      'max-early-data': 2048,
      'early-data-header-name': 'Sec-WebSocket-Protocol',
    })

    expect(byName.get('Trojan Empty GRPC')).toMatchObject({
      type: 'trojan',
      udp: true,
      'skip-cert-verify': false,
      'grpc-opts': { 'grpc-service-name': '' },
    })

    expect(byName.get('SS Obfs')).toMatchObject({
      type: 'ss',
      udp: true,
      plugin: 'obfs',
      'plugin-opts': { mode: 'http', host: 'bing.com' },
    })
  })
})

describe('custom rule cleaning and validation', () => {
  it('cleans URLs, wildcards, bare IPs, and GEOIP codes', () => {
    expect(cleanCustomRuleValue('DOMAIN-SUFFIX', 'https://*.EDU.CN:8443/path?a=1')).toBe('edu.cn')
    expect(cleanCustomRuleValue('DOMAIN', '+.Example.COM/foo')).toBe('example.com')
    expect(cleanCustomRuleValue('IP-CIDR', '192.168.1.10')).toBe('192.168.1.10/32')
    expect(cleanCustomRuleValue('IP-CIDR6', '[2001:db8::1]')).toBe('2001:db8::1/128')
    expect(cleanCustomRuleValue('GEOIP', 'cn')).toBe('CN')
  })

  it('validates rule values properly', () => {
    expect(validateCustomRuleValue('DOMAIN-SUFFIX', 'edu.cn')).toBeNull()
    expect(validateCustomRuleValue('DOMAIN-SUFFIX', 'bad domain')).not.toBeNull()
    expect(validateCustomRuleValue('IP-CIDR', '10.0.0.0/8')).toBeNull()
    expect(validateCustomRuleValue('IP-CIDR', '999.0.0.0/8')).not.toBeNull()
    expect(validateCustomRuleValue('IP-CIDR', '10.0.0.1')).not.toBeNull()
    expect(validateCustomRuleValue('IP-CIDR6', 'fe80::/10')).toBeNull()
    expect(validateCustomRuleValue('IP-CIDR6', 'fe80::/200')).not.toBeNull()
    expect(validateCustomRuleValue('GEOIP', 'CN')).toBeNull()
    expect(validateCustomRuleValue('GEOIP', 'PRIVATE')).toBeNull()
    expect(validateCustomRuleValue('GEOIP', 'CHINA')).not.toBeNull()
  })
})

describe('parseStoredConfig', () => {
  it('parses valid structured JSON v1 and normalizes partial configs', () => {
    const config = createDefaultSubscriptionConfig()
    config.settings.proxyGroupName = 'MyGroup'
    expect(parseStoredConfig(JSON.stringify(config)).settings.proxyGroupName).toBe('MyGroup')

    const partial = parseStoredConfig(JSON.stringify({ settings: { proxyGroupName: 'Partial' } }))
    expect(partial.settings.proxyGroupName).toBe('Partial')
    expect(partial.singbox.ruleSetMode).toBe('remote-srs')
    expect(partial.nodes).toEqual([])
  })

  it('falls back to default config on empty or invalid JSON', () => {
    expect(parseStoredConfig('')).toEqual(createDefaultSubscriptionConfig())
    expect(parseStoredConfig('not-valid-json')).toEqual(createDefaultSubscriptionConfig())
  })
})
