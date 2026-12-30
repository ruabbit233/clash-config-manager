import { parse as parseYaml } from 'yaml'
import {
  BUILTIN_FAKE_IP_FILTER,
  IP_RULE_TYPES,
  VALID_RULE_TYPES,
  createDefaultSubscriptionConfig,
  generateId,
  validateSubscriptionConfig,
} from '@shared/schema'
import { parseClashProxyObject } from '@shared/uri'
import type {
  CustomRule,
  CustomRuleType,
  DnsPolicyEntry,
  RuleAction,
  SubscriptionConfig,
} from '../types'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

const normalizeWildcard = (pattern: string): string => pattern.toLowerCase().replace(/^\+\./, '*.')

const builtinFilterSet = new Set(BUILTIN_FAKE_IP_FILTER.map(normalizeWildcard))

const mapLegacyAction = (rawAction: string): RuleAction => {
  const upper = rawAction.trim().toUpperCase()
  if (upper === 'DIRECT') return 'DIRECT'
  if (upper === 'REJECT' || upper === 'REJECT-DROP') return 'REJECT'
  return 'PROXY'
}

const parseLegacyRuleLine = (line: string): CustomRule | null => {
  const parts = line.split(',').map((part) => part.trim())
  if (parts.length < 3) return null
  const [rawType, value, rawAction, ...rest] = parts
  const typeUpper = rawType.toUpperCase()
  // Skip legacy RULE-SET lines (old .mrs providers are replaced by rulePresets).
  if (typeUpper === 'RULE-SET') return null
  if (!(VALID_RULE_TYPES as readonly string[]).includes(typeUpper)) return null
  const type = typeUpper as CustomRuleType
  if (!value) return null

  // Skip the generic GEOIP,CN rule because it is managed by rulePresets.cnIpDirect.
  if (type === 'GEOIP' && value.toUpperCase() === 'CN') return null

  const rule: CustomRule = {
    id: generateId(),
    enabled: true,
    scope: 'all',
    type,
    value,
    action: mapLegacyAction(rawAction),
  }
  if (IP_RULE_TYPES.includes(type) && rest.some((flag) => flag.toLowerCase() === 'no-resolve')) {
    rule.noResolve = true
  }
  return rule
}

const migrateLegacyYaml = (raw: string): SubscriptionConfig => {
  const config = createDefaultSubscriptionConfig()
  let doc: unknown
  try {
    doc = parseYaml(raw)
  } catch {
    return config
  }
  if (!isRecord(doc)) return config

  // Basic settings
  if (
    typeof doc['mixed-port'] === 'number' &&
    Number.isInteger(doc['mixed-port']) &&
    doc['mixed-port'] >= 1 &&
    doc['mixed-port'] <= 65535
  ) {
    config.settings.mixedPort = doc['mixed-port']
  }
  if (typeof doc['allow-lan'] === 'boolean') {
    config.settings.allowLan = doc['allow-lan']
  }
  if (doc.mode === 'rule' || doc.mode === 'global' || doc.mode === 'direct') {
    config.settings.mode = doc.mode
  }

  // Proxy group name (first select group if available)
  if (Array.isArray(doc['proxy-groups'])) {
    const firstSelect = doc['proxy-groups'].find(
      (group): group is Record<string, unknown> =>
        isRecord(group) && group.type === 'select' && typeof group.name === 'string',
    )
    if (firstSelect && typeof firstSelect.name === 'string' && firstSelect.name.trim()) {
      config.settings.proxyGroupName = firstSelect.name.trim()
    }
  }

  // Proxies
  if (Array.isArray(doc.proxies)) {
    for (const item of doc.proxies) {
      if (!isRecord(item)) continue
      const node = parseClashProxyObject(item)
      if (node) config.nodes.push(node)
    }
  }

  // DNS
  if (isRecord(doc.dns)) {
    if (typeof doc.dns.enable === 'boolean') config.dns.enable = doc.dns.enable
    if (typeof doc.dns.ipv6 === 'boolean') config.dns.ipv6 = doc.dns.ipv6
    if (doc.dns['enhanced-mode'] === 'fake-ip' || doc.dns['enhanced-mode'] === 'redir-host') {
      config.dns.enhancedMode = doc.dns['enhanced-mode']
    }
    const defaultNs = asStringList(doc.dns['default-nameserver'])
    if (defaultNs.length > 0) config.dns.defaultNameserver = defaultNs
    const ns = asStringList(doc.dns.nameserver)
    if (ns.length > 0) config.dns.nameserver = ns

    const rawFilters = asStringList(doc.dns['fake-ip-filter'])
    if (rawFilters.length > 0) {
      config.dns.extraFakeIpFilter = rawFilters.filter(
        (item) =>
          !item.toLowerCase().startsWith('rule-set:') &&
          !builtinFilterSet.has(normalizeWildcard(item)),
      )
    }

    if (isRecord(doc.dns['nameserver-policy'])) {
      const policies: DnsPolicyEntry[] = []
      for (const [domain, value] of Object.entries(doc.dns['nameserver-policy'])) {
        const server = typeof value === 'string' ? value.trim() : ''
        // Skip `system` keyword because legacy Clash kernels reject it.
        if (!domain.trim() || !server || server.toLowerCase() === 'system') continue
        policies.push({ domain: domain.trim(), server })
      }
      config.dns.nameserverPolicy = policies
    }
  }

  // Inline custom rules
  if (Array.isArray(doc.rules)) {
    for (const rawRule of doc.rules) {
      if (typeof rawRule !== 'string') continue
      const parsed = parseLegacyRuleLine(rawRule)
      if (parsed) config.customRules.push(parsed)
    }
  }

  return config
}

export const parseStoredConfig = (raw: string): SubscriptionConfig => {
  const trimmed = raw.trim()
  if (!trimmed) return createDefaultSubscriptionConfig()

  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      const validated = validateSubscriptionConfig(parsed)
      if (validated.ok) return validated.data
    } catch {
      // Fall through to legacy YAML parsing
    }
  }

  return migrateLegacyYaml(trimmed)
}
