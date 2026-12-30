import type { CustomRuleType } from './types'

export const cleanCustomRuleValue = (type: CustomRuleType, raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
    let value = trimmed.replace(/^https?:\/\//i, '')
    value = value.split(/[/?#]/, 1)[0]
    value = value.replace(/:\d+$/, '')
    value = value.replace(/^(\*\.|\+\.|\.)+/, '')
    return value.toLowerCase()
  }

  if (type === 'DOMAIN-KEYWORD') {
    return trimmed.replace(/\s+/g, '')
  }

  if (type === 'IP-CIDR') {
    const clean = trimmed.replace(/\s+/g, '')
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) {
      return `${clean}/32`
    }
    return clean
  }

  if (type === 'IP-CIDR6') {
    const clean = trimmed.replace(/\s+/g, '').replace(/^\[|\]$/g, '')
    if (clean.includes(':') && !clean.includes('/')) {
      return `${clean}/128`
    }
    return clean
  }

  if (type === 'GEOIP') {
    return trimmed.toUpperCase()
  }

  if (type === 'PROTOCOL') {
    return trimmed.toLowerCase()
  }

  if (type === 'DST-PORT') {
    return trimmed.replace(/\s+/g, '')
  }

  // PROCESS-NAME, RULE-SET
  return trimmed
}

export const validateCustomRuleValue = (type: CustomRuleType, value: string): string | null => {
  if (!value) return '规则值不能为空'
  if (value.includes(',')) return '不能包含逗号'
  if (type !== 'PROCESS-NAME' && /\s/.test(value)) return '不能包含空格'

  if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(value)) {
      return '请输入有效的域名（如 edu.cn）'
    }
    return null
  }

  if (type === 'DOMAIN-KEYWORD' || type === 'PROCESS-NAME' || type === 'RULE-SET') {
    return null
  }

  if (type === 'DST-PORT') {
    if (!/^\d+$/.test(value)) return '请输入 1–65535 之间的端口整数'
    const port = Number.parseInt(value, 10)
    if (port < 1 || port > 65535) return '端口应在 1–65535 之间'
    return null
  }

  if (type === 'PROTOCOL') {
    if (!/^[a-z0-9_-]+$/i.test(value)) return '请输入有效协议名（如 quic、bittorrent、tls）'
    return null
  }

  if (type === 'IP-CIDR') {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(value)
    if (!match) return '格式应为 IPv4/CIDR（如 192.168.1.0/24）'
    const octets = match.slice(1, 5).map((n) => Number.parseInt(n, 10))
    const prefix = Number.parseInt(match[5], 10)
    if (octets.some((n) => n < 0 || n > 255) || prefix < 0 || prefix > 32) {
      return 'IPv4 地址或掩码超出范围'
    }
    return null
  }

  if (type === 'IP-CIDR6') {
    const slashIdx = value.indexOf('/')
    if (slashIdx <= 0) return '格式应为 IPv6/CIDR（如 fe80::/10）'
    const addr = value.slice(0, slashIdx)
    const prefixRaw = value.slice(slashIdx + 1)
    if (!addr.includes(':') || !/^\d{1,3}$/.test(prefixRaw)) {
      return '格式应为 IPv6/CIDR（如 fe80::/10）'
    }
    const prefix = Number.parseInt(prefixRaw, 10)
    if (prefix < 0 || prefix > 128) return 'IPv6 掩码应在 0–128 之间'
    return null
  }

  // GEOIP
  if (!/^[A-Z]{2}$/.test(value) && value !== 'PRIVATE') {
    return '应为两位国家/地区代码（如 CN、US）或 PRIVATE'
  }
  return null
}
