import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { createDefaultSubscriptionConfig } from '@shared/schema'
import { renderClashYaml } from './converter/clash'
import {
  detectTargetFromUserAgent,
  isAllowedPublicUserAgent,
  parseExplicitTarget,
} from './converter/detect'
import { parseStoredConfig } from './converter/legacy'

describe('client target detection', () => {
  it('parses explicit target query params', () => {
    expect(parseExplicitTarget('clash')).toBe('clash')
    expect(parseExplicitTarget('mihomo')).toBe('clash')
    expect(parseExplicitTarget('yaml')).toBe('clash')
    expect(parseExplicitTarget('uri')).toBe('uri')
    expect(parseExplicitTarget('base64')).toBe('uri')
    expect(parseExplicitTarget('karing')).toBe('uri')
    expect(parseExplicitTarget('hiddify')).toBe('uri')
    expect(parseExplicitTarget('unknown')).toBeNull()
  })

  it('detects target from User-Agent', () => {
    expect(detectTargetFromUserAgent('Clash/1.18.0')).toBe('clash')
    expect(detectTargetFromUserAgent('clash-verge/v2.0.0 mihomo')).toBe('clash')
    expect(detectTargetFromUserAgent('Karing/1.0.28')).toBe('uri')
    expect(detectTargetFromUserAgent('HiddifyNext/2.5.0')).toBe('uri')
    expect(detectTargetFromUserAgent('Shadowrocket/2100')).toBe('uri')
    expect(detectTargetFromUserAgent('v2rayN/6.50')).toBe('uri')
    expect(detectTargetFromUserAgent('sing-box 1.11.0')).toBe('uri')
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
      { id: 'r1', enabled: true, type: 'DOMAIN-SUFFIX', value: 'edu.cn', action: 'DIRECT' },
      {
        id: 'r2',
        enabled: true,
        type: 'IP-CIDR',
        value: '10.20.0.0/16',
        action: 'DIRECT',
        noResolve: true,
      },
      { id: 'r3', enabled: false, type: 'DOMAIN', value: 'disabled.test', action: 'REJECT' },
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
    expect(rules[rules.length - 1]).toBe('MATCH,PROXY')
  })
})

describe('legacy YAML migration', () => {
  it('migrates legacy Clash YAML with DNS, nodes, and inline custom rules', () => {
    const legacyYaml = `
dns:
  enable: true
  listen: :53
  fake-ip-filter:
    - "rule-set:fakeip-filter"
    - "+.lan"
    - "+.mycorp.local"
  nameserver:
    - https://doh.pub/dns-query
  nameserver-policy:
    "+.edu.cn": system
    "+.intranet.local": 10.0.0.2
proxies:
  - name: "Legacy Node"
    type: vless
    server: 104.208.73.31
    port: 443
    uuid: d50a0e06-b1f1-4e99-9861-6abfce5618f5
    tls: true
    flow: xtls-rprx-vision
    reality-opts:
      public-key: lGo_LIHhK651IFt8oXJqtzgOadAfHx3w9zMeP8burAc
      short-id: bffe63b7ab
      _spider-x: "/drop-me"
    network: tcp
proxy-groups:
  - name: MyGroup
    type: select
    proxies:
      - Legacy Node
rules:
  - RULE-SET,private,DIRECT
  - DOMAIN-SUFFIX,52lxy.top,DIRECT
  - GEOIP,CN,DIRECT
  - MATCH,MyGroup
`
    const config = parseStoredConfig(legacyYaml)
    expect(config.schemaVersion).toBe(1)
    expect(config.settings.proxyGroupName).toBe('MyGroup')
    expect(config.nodes).toHaveLength(1)
    expect(config.nodes[0].name).toBe('Legacy Node')
    expect(config.dns.extraFakeIpFilter).toEqual(['+.mycorp.local'])
    expect(config.dns.nameserverPolicy).toEqual([
      { domain: '+.intranet.local', server: '10.0.0.2' },
    ])
    expect(config.customRules).toHaveLength(1)
    expect(config.customRules[0]).toMatchObject({
      type: 'DOMAIN-SUFFIX',
      value: '52lxy.top',
      action: 'DIRECT',
    })
  })
})
