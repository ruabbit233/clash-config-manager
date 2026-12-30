export interface VersionSnapshot {
  id: string
  content: string
  message: string
  createdAt: string
  contentHash: string
}

export interface VersionListItem {
  id: string
  createdAt: string
  message: string
  contentHash: string
}

export interface HeadersConfig {
  [headerName: string]: string
}

export interface TokenPayload {
  exp: number
  iat: number
}

export interface Subscription {
  name: string
  path: string
  createdAt: string
}

export type ProxyProtocol = 'vless' | 'ss' | 'trojan' | 'vmess' | 'hysteria2' | 'tuic'

export type TransportNetwork = 'tcp' | 'ws' | 'grpc' | 'httpupgrade'

export type SubscriptionTarget = 'clash' | 'uri'

export interface BaseProxyNode {
  id: string
  name: string
  type: ProxyProtocol
  server: string
  port: number
  enabled: boolean
  udp?: boolean
}

export interface VlessNode extends BaseProxyNode {
  type: 'vless'
  uuid: string
  network: TransportNetwork
  flow?: string
  tls: boolean
  servername?: string
  skipCertVerify?: boolean
  clientFingerprint?: string
  alpn?: string[]
  realityPublicKey?: string
  realityShortId?: string
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  httpUpgradePath?: string
  httpUpgradeHost?: string
  packetEncoding?: string
}

export interface ShadowsocksNode extends BaseProxyNode {
  type: 'ss'
  cipher: string
  password: string
  plugin?: string
  pluginOpts?: string
}

export interface TrojanNode extends BaseProxyNode {
  type: 'trojan'
  password: string
  network: Exclude<TransportNetwork, 'httpupgrade'>
  sni?: string
  skipCertVerify?: boolean
  clientFingerprint?: string
  alpn?: string[]
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
}

export interface VmessNode extends BaseProxyNode {
  type: 'vmess'
  uuid: string
  alterId: number
  cipher: string
  network: TransportNetwork
  tls: boolean
  servername?: string
  skipCertVerify?: boolean
  clientFingerprint?: string
  alpn?: string[]
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  httpUpgradePath?: string
  httpUpgradeHost?: string
}

export interface Hysteria2Node extends BaseProxyNode {
  type: 'hysteria2'
  password: string
  sni?: string
  skipCertVerify?: boolean
  alpn?: string[]
  obfs?: string
  obfsPassword?: string
  up?: string
  down?: string
  ports?: string
}

export interface TuicNode extends BaseProxyNode {
  type: 'tuic'
  uuid: string
  password: string
  sni?: string
  skipCertVerify?: boolean
  alpn?: string[]
  congestionController?: string
  udpRelayMode?: string
  reduceRtt?: boolean
}

export type ProxyNode =
  | VlessNode
  | ShadowsocksNode
  | TrojanNode
  | VmessNode
  | Hysteria2Node
  | TuicNode

export type CustomRuleType =
  | 'DOMAIN'
  | 'DOMAIN-SUFFIX'
  | 'DOMAIN-KEYWORD'
  | 'IP-CIDR'
  | 'IP-CIDR6'
  | 'GEOIP'

export type RuleAction = 'DIRECT' | 'PROXY' | 'REJECT'

export interface CustomRule {
  id: string
  enabled: boolean
  type: CustomRuleType
  value: string
  action: RuleAction
  noResolve?: boolean
  comment?: string
}

export type RuleSetMode = 'remote-yaml' | 'inline-offline'

export interface RulePresetSettings {
  mode: RuleSetMode
  privateDirect: boolean
  applicationsDirect: boolean
  appleDirect: boolean
  cnDirect: boolean
  proxyDomains: boolean
  telegramProxy: boolean
  cnIpDirect: boolean
  aiProxy: boolean
  rejectAds: boolean
  ruleSetMirror?: string
}

export interface BasicProxySettings {
  mixedPort: number
  allowLan: boolean
  mode: 'rule' | 'global' | 'direct'
  proxyGroupName: string
  enableAutoSelect: boolean
  enableFallback: boolean
}

export interface DnsPolicyEntry {
  domain: string
  server: string
}

export interface DnsSettings {
  enable: boolean
  ipv6: boolean
  enhancedMode: 'fake-ip' | 'redir-host'
  defaultNameserver: string[]
  nameserver: string[]
  extraFakeIpFilter: string[]
  nameserverPolicy: DnsPolicyEntry[]
}

export interface SubscriptionConfig {
  schemaVersion: 1
  settings: BasicProxySettings
  dns: DnsSettings
  rulePresets: RulePresetSettings
  customRules: CustomRule[]
  nodes: ProxyNode[]
}

export interface ConfigApiResponse {
  config: SubscriptionConfig
  versionId: string
  updatedAt: string
}

export interface PreviewApiResponse {
  target: SubscriptionTarget
  contentType: string
  content: string
  rawUriText?: string
}
