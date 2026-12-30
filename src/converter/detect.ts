import type { SubscriptionTarget } from '../types'

const CLASH_TARGETS = new Set(['clash', 'yaml', 'mihomo'])
const URI_TARGETS = new Set(['uri', 'base64', 'v2ray', 'karing', 'hiddify', 'shadowrocket'])

export const parseExplicitTarget = (raw?: string | null): SubscriptionTarget | null => {
  if (!raw) return null
  const normalized = raw.trim().toLowerCase()
  if (CLASH_TARGETS.has(normalized)) return 'clash'
  if (URI_TARGETS.has(normalized)) return 'uri'
  return null
}

const URI_UA_PATTERN = /karing|hiddify|shadowrocket|v2ray|nekobox|nekoray|sing-box|sfa|sfi|sfm/i

export const detectTargetFromUserAgent = (ua: string): SubscriptionTarget =>
  URI_UA_PATTERN.test(ua) ? 'uri' : 'clash'

const ALLOWED_PUBLIC_UA_PATTERN =
  /clash|mihomo|stash|verge|flclash|karing|hiddify|shadowrocket|v2ray|sing-box|nekobox|nekoray|quantumult|loon|surge/i

export const isAllowedPublicUserAgent = (ua: string): boolean => ALLOWED_PUBLIC_UA_PATTERN.test(ua)
