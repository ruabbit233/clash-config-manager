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

export type ProxyProtocol =
  | 'vless'
  | 'ss'
  | 'trojan'
  | 'vmess'
  | 'hysteria2'
  | 'tuic'
  | 'anytls'
  | 'wireguard'
  | 'socks5'
  | 'http'

export type TransportNetwork = 'tcp' | 'ws' | 'grpc' | 'httpupgrade' | 'xhttp' | 'h2'

export type SubscriptionTarget = 'clash' | 'singbox' | 'uri'

export type RuleScope = 'all' | 'clash' | 'singbox'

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
  fingerprint?: string
  clientFingerprint?: string
  alpn?: string[]
  realityPublicKey?: string
  realityShortId?: string
  supportX25519Mlkem768?: boolean
  encryption?: string
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  httpUpgradePath?: string
  httpUpgradeHost?: string
  xhttpPath?: string
  xhttpHost?: string
  xhttpMode?: string
  xhttpExtra?: string
  h2Path?: string
  h2Host?: string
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
  network: TransportNetwork
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
  clientFingerprint?: string
  alpn?: string[]
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  httpUpgradePath?: string
  httpUpgradeHost?: string
  xhttpPath?: string
  xhttpHost?: string
  xhttpMode?: string
  xhttpExtra?: string
  h2Path?: string
  h2Host?: string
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
  fingerprint?: string
  clientFingerprint?: string
  alpn?: string[]
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  httpUpgradePath?: string
  httpUpgradeHost?: string
  xhttpPath?: string
  xhttpHost?: string
  xhttpMode?: string
  xhttpExtra?: string
  h2Path?: string
  h2Host?: string
}

export interface Hysteria2Node extends BaseProxyNode {
  type: 'hysteria2'
  password: string
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
  alpn?: string[]
  obfs?: string
  obfsPassword?: string
  up?: string
  down?: string
  ports?: string
  hopInterval?: number
}

export interface TuicNode extends BaseProxyNode {
  type: 'tuic'
  uuid: string
  password: string
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
  alpn?: string[]
  congestionController?: string
  udpRelayMode?: string
  reduceRtt?: boolean
}

export interface AnytlsNode extends BaseProxyNode {
  type: 'anytls'
  password: string
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
  clientFingerprint?: string
  alpn?: string[]
  idleSessionCheckInterval?: number
  idleSessionTimeout?: number
  minIdleSession?: number
}

export interface WireguardNode extends BaseProxyNode {
  type: 'wireguard'
  privateKey: string
  publicKey: string
  ip: string
  ipv6?: string
  preSharedKey?: string
  reserved?: number[]
  mtu?: number
}

export interface Socks5Node extends BaseProxyNode {
  type: 'socks5'
  username?: string
  password?: string
  tls?: boolean
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
}

export interface HttpProxyNode extends BaseProxyNode {
  type: 'http'
  username?: string
  password?: string
  tls?: boolean
  sni?: string
  skipCertVerify?: boolean
  fingerprint?: string
}

export type ProxyNode =
  | VlessNode
  | ShadowsocksNode
  | TrojanNode
  | VmessNode
  | Hysteria2Node
  | TuicNode
  | AnytlsNode
  | WireguardNode
  | Socks5Node
  | HttpProxyNode

export type CustomRuleType =
  | 'DOMAIN'
  | 'DOMAIN-SUFFIX'
  | 'DOMAIN-KEYWORD'
  | 'IP-CIDR'
  | 'IP-CIDR6'
  | 'GEOIP'
  | 'PROCESS-NAME'
  | 'DST-PORT'
  | 'PROTOCOL'
  | 'RULE-SET'

export type RuleAction = 'DIRECT' | 'PROXY' | 'REJECT'

export interface CustomRule {
  id: string
  enabled: boolean
  scope: RuleScope
  type: CustomRuleType
  value: string
  action: RuleAction
  noResolve?: boolean
  comment?: string
}

export type SingboxRuleSetMode = 'remote-srs' | 'inline-offline'

export type SingboxDnsStrategy = 'prefer_ipv4' | 'ipv4_only' | 'prefer_ipv6' | 'ipv6_only'

export interface SingboxSettings {
  ruleSetMode: SingboxRuleSetMode
  ruleSetMirror: string
  enableTun: boolean
  enableFakeIp: boolean
  blockQuic: boolean
  dnsStrategy: SingboxDnsStrategy
  cnDns: string
  remoteDns: string
  clashApiPort?: number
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
  realityX25519Mlkem768?: boolean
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
  singbox: SingboxSettings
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
