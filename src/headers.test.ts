import { describe, expect, it } from 'vitest'
import {
  buildContentDisposition,
  encodeRfc5987Value,
  extractContentDispositionDisplayName,
  extractProfileTitleDisplayName,
  formatSubscriptionUserinfo,
  normalizeContentDispositionValue,
  normalizeOutgoingHeader,
  normalizeProfileTitleValue,
  parseSubscriptionUserinfo,
} from '@shared/headers'

describe('shared subscription header codec', () => {
  it('encodes and decodes Chinese Content-Disposition cleanly', () => {
    const title = '兔小兔的私人订阅'
    const encoded = buildContentDisposition(title, 'rabbit')
    expect(encoded).toBe(
      `attachment; filename="rabbit"; filename*=UTF-8''${encodeRfc5987Value(title)}`,
    )
    expect(extractContentDispositionDisplayName(encoded)).toBe(title)

    // Already RFC 5987 encoded lowercase hex from user
    const userRaw =
      "attachment; filename*=UTF-8''%e5%85%94%e5%b0%8f%e5%85%94%e7%9a%84%e7%a7%81%e4%ba%ba%e8%ae%a2%e9%98%85"
    expect(normalizeContentDispositionValue(userRaw, 'rabbit')).toBe(userRaw)
    expect(extractContentDispositionDisplayName(userRaw)).toBe(title)

    // Direct Chinese string
    expect(normalizeContentDispositionValue(title, 'rabbit')).toBe(encoded)

    // attachment; filename="中文"
    expect(normalizeContentDispositionValue(`attachment; filename="${title}"`, 'rabbit')).toBe(
      encoded,
    )

    // ASCII stays simple
    expect(buildContentDisposition('my-sub.yaml', 'fallback.yaml')).toBe(
      'attachment; filename="my-sub.yaml"',
    )
  })

  it('encodes and decodes profile-title using base64 for non-ASCII', () => {
    const title = '兔小兔的私人订阅'
    const encoded = normalizeProfileTitleValue(title)
    expect(encoded.startsWith('base64:')).toBe(true)
    expect(extractProfileTitleDisplayName(encoded)).toBe(title)
    expect(normalizeProfileTitleValue(encoded)).toBe(encoded)
    expect(normalizeProfileTitleValue('My Subscription')).toBe('My Subscription')
    expect(extractProfileTitleDisplayName('My Subscription')).toBe('My Subscription')
  })

  it('parses and formats subscription-userinfo', () => {
    const formatted = formatSubscriptionUserinfo({
      upload: 1024,
      download: 2048,
      total: 107374182400,
      expire: 1798761599,
    })
    expect(formatted).toBe('upload=1024; download=2048; total=107374182400; expire=1798761599')
    expect(parseSubscriptionUserinfo(formatted)).toEqual({
      upload: 1024,
      download: 2048,
      total: 107374182400,
      expire: 1798761599,
    })
  })

  it('prevents non-ASCII ByteString errors in arbitrary outgoing headers', () => {
    const out = normalizeOutgoingHeader('X-Note', '测试值\r\nInjected: 1')
    expect(/^[\x20-\x7E]+$/.test(out)).toBe(true)
    expect(out).not.toContain('\r')
    expect(out).not.toContain('\n')
  })
})
