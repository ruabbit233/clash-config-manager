import type { SubscriptionTarget } from '../types'

const CLASH_TARGETS = new Set(['clash', 'yaml', 'mihomo'])
const SINGBOX_TARGETS = new Set(['singbox', 'sing-box', 'sb', 'json', 'sfa', 'sfi', 'sfm'])
const URI_TARGETS = new Set(['uri', 'base64', 'v2ray', 'shadowrocket'])

export const parseExplicitTarget = (raw?: string | null): SubscriptionTarget | null => {
  if (!raw) return null
  const normalized = raw.trim().toLowerCase()
  if (CLASH_TARGETS.has(normalized)) return 'clash'
  if (SINGBOX_TARGETS.has(normalized)) return 'singbox'
  if (URI_TARGETS.has(normalized)) return 'uri'
  return null
}

const SINGBOX_UA_PATTERN = /sing-box|sfa|sfi|sfm|karing|hiddify/i
const URI_UA_PATTERN = /shadowrocket|v2ray|nekobox|nekoray/i

export const detectTargetFromUserAgent = (ua: string): SubscriptionTarget => {
  if (SINGBOX_UA_PATTERN.test(ua)) return 'singbox'
  if (URI_UA_PATTERN.test(ua)) return 'uri'
  return 'clash'
}

const ALLOWED_PUBLIC_UA_PATTERN =
  /clash|mihomo|stash|verge|flclash|karing|hiddify|shadowrocket|v2ray|sing-box|nekobox|nekoray|quantumult|loon|surge/i

export const isAllowedPublicUserAgent = (ua: string): boolean => ALLOWED_PUBLIC_UA_PATTERN.test(ua)
