import { Hono } from 'hono'
import { validateSubscriptionConfig } from '@shared/schema'
import { serializeNodesToUriText } from '@shared/uri'
import { parseExplicitTarget } from '../converter/detect'
import { renderSubscription } from '../converter'
import { parseStoredConfig } from '../converter/legacy'
import { subscriptionScope } from '../utils/subscription'
import { safeParseJson } from '../utils/response'
import { getCurrent, saveVersion } from '../storage'
import type { Env, PreviewApiResponse } from '../types'

export const configRoutes = new Hono<{ Bindings: Env }>()

configRoutes.get('/', async (c) => {
  const current = await getCurrent(c.env.KV, subscriptionScope(c))
  if (!current) {
    return c.json({ error: 'No config found' }, 404)
  }

  return c.json({
    config: parseStoredConfig(current.content),
    versionId: current.versionId,
    updatedAt: current.updatedAt,
  })
})

configRoutes.put('/', async (c) => {
  const body = await safeParseJson<{ config?: unknown; message?: string }>(c)

  if (!body || body.config === undefined) {
    return c.json({ error: 'Invalid request body' }, 400)
  }

  const validated = validateSubscriptionConfig(body.config)
  if (!validated.ok) {
    return c.json(
      {
        success: false,
        error: 'Invalid config',
        details: validated.errors,
      },
      400,
    )
  }

  const serialized = JSON.stringify(validated.data, null, 2)
  const { snapshot, unchanged } = await saveVersion(
    c.env.KV,
    serialized,
    typeof body.message === 'string' && body.message.length > 0 ? body.message : 'Update config',
    { skipIfUnchanged: true, subscription: subscriptionScope(c) },
  )

  return c.json({
    versionId: snapshot.id,
    contentHash: snapshot.contentHash,
    createdAt: snapshot.createdAt,
    unchanged,
  })
})

configRoutes.post('/preview', async (c) => {
  const body = await safeParseJson<{ config?: unknown; target?: string }>(c)
  if (!body || body.config === undefined) {
    return c.json({ error: 'Invalid request body' }, 400)
  }

  const validated = validateSubscriptionConfig(body.config)
  if (!validated.ok) {
    return c.json(
      {
        success: false,
        error: 'Invalid config',
        details: validated.errors,
      },
      400,
    )
  }

  const target = parseExplicitTarget(body.target) ?? 'clash'
  const rendered = renderSubscription(validated.data, target)
  const response: PreviewApiResponse = {
    target,
    contentType: rendered.contentType,
    content: rendered.body,
  }
  if (target === 'uri') {
    response.rawUriText = serializeNodesToUriText(validated.data.nodes)
  }
  return c.json(response)
})
