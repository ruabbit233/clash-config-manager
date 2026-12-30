import { Hono } from 'hono'
import { isAllowedPublicUserAgent, parseExplicitTarget } from '../converter/detect'
import { createSubscriptionResponse } from '../utils/response'
import type { Env } from '../types'
import { requireSubscription } from '../utils/subscription'

export const publicRoutes = new Hono<{ Bindings: Env }>()

publicRoutes.get('/', async (c) => {
  const ua = c.req.header('User-Agent') ?? ''
  const explicitTarget = parseExplicitTarget(c.req.query('target'))
  if (!explicitTarget && !isAllowedPublicUserAgent(ua)) {
    return c.notFound()
  }
  return createSubscriptionResponse(c, false)
})

publicRoutes.get('/download', async (c) => createSubscriptionResponse(c, true))

publicRoutes.get('/bus/:subscription', requireSubscription, (c) =>
  createSubscriptionResponse(c, false, c.req.param('subscription')),
)
publicRoutes.get('/bus/:subscription/', requireSubscription, (c) =>
  createSubscriptionResponse(c, false, c.req.param('subscription')),
)
publicRoutes.get('/bus/:subscription/download', requireSubscription, (c) =>
  createSubscriptionResponse(c, true, c.req.param('subscription')),
)
