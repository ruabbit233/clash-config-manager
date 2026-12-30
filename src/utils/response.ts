import type { Context } from 'hono'
import { renderSubscription } from '../converter'
import { detectTargetFromUserAgent, parseExplicitTarget } from '../converter/detect'
import { parseStoredConfig } from '../converter/legacy'
import { getCurrent, getHeaders } from '../storage'
import { AUTH_CONFIG, HEADER_CONFIG } from '../types'
import type { Env } from '../types'

export const safeParseJson = async <T>(c: Context<{ Bindings: Env }>): Promise<T | null> => {
  try {
    return await c.req.json<T>()
  } catch (err) {
    console.error('JSON parse error:', err instanceof Error ? err.message : String(err))
    return null
  }
}

/**
 * ETag incorporates both versionId and output target so Clash YAML and Base64
 * URI responses never collide in CDN or client caches. `Vary: User-Agent`
 * prevents Cloudflare / proxies from serving the wrong client format.
 *
 * Custom headers are applied LAST so they may intentionally override defaults
 * like Cache-Control (e.g. user wants `no-store`).
 */
export const createSubscriptionResponse = async (
  c: Context<{ Bindings: Env }>,
  asDownload: boolean,
  subscription?: string,
): Promise<Response> => {
  const current = await getCurrent(c.env.KV, subscription)
  if (!current) {
    return c.text('No config found', 404, { 'Content-Type': 'text/plain' })
  }

  const ua = c.req.header('User-Agent') ?? ''
  const target = parseExplicitTarget(c.req.query('target')) ?? detectTargetFromUserAgent(ua)
  const etag = `"${current.versionId}:${target}"`

  if (!asDownload) {
    const ifNoneMatch = c.req.header('If-None-Match')
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=60',
          Vary: 'User-Agent',
        },
      })
    }
  }

  const config = parseStoredConfig(current.content)
  const rendered = renderSubscription(config, target)

  const headers = new Headers()
  headers.set('Content-Type', rendered.contentType)
  headers.set('Vary', 'User-Agent')

  if (!asDownload) {
    headers.set('ETag', etag)
    headers.set('Cache-Control', 'public, max-age=60')
    headers.set('Last-Modified', new Date(current.updatedAt).toUTCString())
  }

  if (asDownload) {
    const baseName = subscription
      ? subscription
      : HEADER_CONFIG.DOWNLOAD_FILENAME.replace(/\.yaml$/i, '')
    headers.set('Content-Disposition', `attachment; filename="${baseName}.${rendered.extension}"`)
  }

  const customHeaders = await getHeaders(c.env.KV, subscription)
  for (const [name, value] of Object.entries(customHeaders)) {
    headers.set(name, String(value))
  }

  return new Response(rendered.body, {
    status: 200,
    headers,
  })
}

export const setAuthCookies = (c: Context<{ Bindings: Env }>, token: string, expiresAt: string) => {
  const maxAge = AUTH_CONFIG.TOKEN_EXPIRY_SECONDS
  const cookieOpts = `Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
  c.header('Set-Cookie', `${AUTH_CONFIG.COOKIE_NAME}=${token}; ${cookieOpts}`, {
    append: true,
  })
  const expiresCookieOpts = `Path=/; Secure; SameSite=Strict; Max-Age=${maxAge}`
  c.header(
    'Set-Cookie',
    `${AUTH_CONFIG.COOKIE_EXPIRES_NAME}=${encodeURIComponent(expiresAt)}; ${expiresCookieOpts}`,
    { append: true },
  )
}
