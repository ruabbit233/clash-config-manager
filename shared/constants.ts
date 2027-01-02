import type {
  CustomRuleType,
  ProxyProtocol,
  RuleAction,
  RuleScope,
  RuleSetMode,
  TransportNetwork,
} from './types'

export const BUILTIN_FAKE_IP_FILTER: readonly string[] = [
  '*.lan',
  '*.local',
  'localhost',
  'localhost.ptlogin2.qq.com',
  '+.srv.nintendo.net',
  '+.stun.playstation.net',
  'xbox.*.microsoft.com',
  '+.xboxlive.com',
  '+.msftconnecttest.com',
  '+.msftncsi.com',
  'time.*.com',
  'time.*.gov',
  'time.*.apple.com',
  'ntp.*.com',
  '+.stun.*.*',
  '+.stun.*.*.*',
  '+.stun.*.*.*.*',
]

export const DEFAULT_RULESET_MIRROR = 'https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release'

export const RULESET_MIRROR_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'jsDelivr CDN（默认）', value: DEFAULT_RULESET_MIRROR },
  {
    label: 'jsDelivr Fastly',
    value: 'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release',
  },
  {
    label: 'jsDelivr TestingCF',
    value: 'https://testingcf.jsdelivr.net/gh/Loyalsoldier/clash-rules@release',
  },
  {
    label: 'GitHub Raw',
    value: 'https://raw.githubusercontent.com/Loyalsoldier/clash-rules/release',
  },
]

export const DEFAULT_SINGBOX_MIRROR = 'https://cdn.jsdelivr.net/gh'

export const SINGBOX_MIRROR_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'jsDelivr CDN（默认）', value: DEFAULT_SINGBOX_MIRROR },
  { label: 'jsDelivr Fastly', value: 'https://fastly.jsdelivr.net/gh' },
  { label: 'jsDelivr TestingCF', value: 'https://testingcf.jsdelivr.net/gh' },
  { label: 'GitHub Raw', value: 'https://raw.githubusercontent.com' },
]

export const AI_PROXY_DOMAINS: readonly string[] = [
  'openai.com',
  'chatgpt.com',
  'oaistatic.com',
  'oaiusercontent.com',
  'anthropic.com',
  'claude.ai',
  'claude.com',
  'gemini.google.com',
  'aistudio.google.com',
  'generativelanguage.googleapis.com',
  'deepmind.com',
  'deepmind.google',
  'copilot.microsoft.com',
  'perplexity.ai',
  'groq.com',
  'x.ai',
  'grok.com',
  'cursor.sh',
  'cursor.com',
  'poe.com',
]

export const VALID_PROTOCOLS: readonly ProxyProtocol[] = [
  'vless',
  'ss',
  'trojan',
  'vmess',
  'hysteria2',
  'tuic',
  'anytls',
  'wireguard',
  'socks5',
  'http',
]

export const VALID_NETWORKS: readonly TransportNetwork[] = [
  'tcp',
  'ws',
  'grpc',
  'httpupgrade',
  'xhttp',
  'h2',
]

export const XHTTP_MODES = ['auto', 'packet-up', 'stream-up', 'stream-one'] as const

export const VALID_RULE_SCOPES: readonly RuleScope[] = ['all', 'clash', 'singbox']

export const VALID_RULE_TYPES: readonly CustomRuleType[] = [
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'IP-CIDR',
  'IP-CIDR6',
  'GEOIP',
  'PROCESS-NAME',
  'DST-PORT',
  'PROTOCOL',
  'RULE-SET',
]

export const VALID_RULE_ACTIONS: readonly RuleAction[] = ['DIRECT', 'PROXY', 'REJECT']

export const VALID_RULE_MODES: readonly RuleSetMode[] = ['remote-yaml', 'inline-offline']

export const IP_RULE_TYPES: readonly CustomRuleType[] = ['IP-CIDR', 'IP-CIDR6', 'GEOIP']

export const SINGBOX_ONLY_RULE_TYPES: readonly CustomRuleType[] = ['PROTOCOL']
