import { decodeBase64Utf8, encodeBase64Utf8 } from './base64'

const isPrintableAscii = (value: string): boolean => /^[\x20-\x7E]+$/.test(value)

const stripNewlines = (value: string): string => value.replace(/[\r\n\0]+/g, '').trim()

const sanitizeFilename = (value: string): string =>
  stripNewlines(value)
    .replace(/["\\/]+/g, ' ')
    .trim()

const sanitizeAsciiFallback = (value: string): string => {
  const cleaned = sanitizeFilename(value)
    .replace(/[^\x20-\x7E]+/g, '')
    .replace(/[;]+/g, '')
    .trim()
  return cleaned || 'subscription'
}

const safeDecodeURIComponent = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export const encodeRfc5987Value = (value: string): string =>
  encodeURIComponent(value).replace(
    /['()*!]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )

export const buildContentDisposition = (
  filename: string,
  fallbackAscii = 'subscription',
): string => {
  const safe = sanitizeFilename(filename)
  if (!safe) return ''
  if (isPrintableAscii(safe)) {
    return `attachment; filename="${safe}"`
  }
  const safeFallback = sanitizeAsciiFallback(fallbackAscii)
  return `attachment; filename="${safeFallback}"; filename*=UTF-8''${encodeRfc5987Value(safe)}`
}

export const extractContentDispositionDisplayName = (raw: string): string => {
  const clean = stripNewlines(raw)
  if (!clean) return ''

  const starMatch = /filename\*\s*=\s*(?:utf-8''([^;]+)|"utf-8''([^"]+)")/i.exec(clean)
  if (starMatch) {
    const encoded = (starMatch[1] ?? starMatch[2] ?? '').trim().replace(/^"|"$/g, '')
    return safeDecodeURIComponent(encoded).trim()
  }

  const quotedMatch = /filename\s*=\s*"([^"]*)"/i.exec(clean)
  if (quotedMatch) {
    return quotedMatch[1].trim()
  }

  const plainMatch = /filename\s*=\s*([^;]+)/i.exec(clean)
  if (plainMatch) {
    return plainMatch[1].trim()
  }

  if (/^(attachment|inline)\b/i.test(clean)) return ''
  return clean
}

export const normalizeContentDispositionValue = (
  raw: string,
  fallbackAscii = 'subscription',
): string => {
  const clean = stripNewlines(raw)
  if (!clean) return ''
  if (/^(attachment|inline)\b/i.test(clean)) {
    if (isPrintableAscii(clean)) return clean
    const extracted = extractContentDispositionDisplayName(clean)
    return extracted ? buildContentDisposition(extracted, fallbackAscii) : ''
  }
  return buildContentDisposition(clean, fallbackAscii)
}

export const normalizeProfileTitleValue = (raw: string): string => {
  const clean = stripNewlines(raw)
  if (!clean) return ''
  if (/^base64:/i.test(clean) && isPrintableAscii(clean)) return clean
  if (isPrintableAscii(clean)) return clean
  return `base64:${encodeBase64Utf8(clean)}`
}

export const extractProfileTitleDisplayName = (raw: string): string => {
  const clean = stripNewlines(raw)
  if (!clean) return ''
  if (/^base64:/i.test(clean)) {
    const decoded = decodeBase64Utf8(clean.slice('base64:'.length))
    return decoded ? decoded.trim() : clean
  }
  return clean
}

export interface SubscriptionUserinfo {
  upload?: number
  download?: number
  total?: number
  expire?: number
}

export const parseSubscriptionUserinfo = (raw: string): SubscriptionUserinfo => {
  const info: SubscriptionUserinfo = {}
  const clean = stripNewlines(raw)
  if (!clean) return info

  for (const part of clean.split(';')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    const key = part.slice(0, eqIdx).trim().toLowerCase()
    const numRaw = part.slice(eqIdx + 1).trim()
    if (!/^\d+$/.test(numRaw)) continue
    const num = Number.parseInt(numRaw, 10)
    if (!Number.isFinite(num) || num < 0) continue
    if (key === 'upload') info.upload = num
    else if (key === 'download') info.download = num
    else if (key === 'total') info.total = num
    else if (key === 'expire') info.expire = num
  }
  return info
}

export const formatSubscriptionUserinfo = (info: SubscriptionUserinfo): string => {
  const parts: string[] = []
  if (info.upload !== undefined && Number.isFinite(info.upload) && info.upload >= 0) {
    parts.push(`upload=${Math.round(info.upload)}`)
  }
  if (info.download !== undefined && Number.isFinite(info.download) && info.download >= 0) {
    parts.push(`download=${Math.round(info.download)}`)
  }
  if (info.total !== undefined && Number.isFinite(info.total) && info.total >= 0) {
    parts.push(`total=${Math.round(info.total)}`)
  }
  if (info.expire !== undefined && Number.isFinite(info.expire) && info.expire > 0) {
    parts.push(`expire=${Math.round(info.expire)}`)
  }
  return parts.join('; ')
}

export const normalizeOutgoingHeader = (
  name: string,
  value: string,
  fallbackAscii = 'subscription',
): string => {
  const clean = stripNewlines(value)
  const lower = name.trim().toLowerCase()
  if (lower === 'content-disposition') {
    return normalizeContentDispositionValue(clean, fallbackAscii)
  }
  if (lower === 'profile-title') {
    return normalizeProfileTitleValue(clean)
  }
  if (!clean || isPrintableAscii(clean)) return clean
  return clean.replace(/[^\x20-\x7E]+/g, (segment) => encodeURIComponent(segment))
}
