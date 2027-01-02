import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse as parseYaml } from 'yaml'
import {
  extractContentDispositionDisplayName,
  extractProfileTitleDisplayName,
} from '@shared/headers'
import { createDefaultSubscriptionConfig } from '@shared/schema'
import { decodeBase64Utf8 } from '@shared/uri'
import app from './index'
import { generateToken } from './auth'
import type {
  ConfigApiResponse,
  Env,
  Subscription,
  SubscriptionConfig,
  VersionListItem,
} from './types'

const createKv = (): KVNamespace => {
  const values = new Map<string, { value: string; metadata?: unknown }>()
  return {
    get: vi.fn(async (key: string, type?: string) => {
      const entry = values.get(key)
      return entry ? (type === 'json' ? JSON.parse(entry.value) : entry.value) : null
    }),
    put: vi.fn(async (key: string, value: string, options?: { metadata?: unknown }) => {
      values.set(key, { value, metadata: options?.metadata })
    }),
    delete: vi.fn(async (key: string) => {
      values.delete(key)
    }),
    list: vi.fn(async (options: { prefix: string; cursor?: string }) => {
      // Small pages exercise cursor traversal for both subscriptions and versions.
      const names = [...values.keys()].filter((key) => key.startsWith(options.prefix)).sort()
      const start = Number(options.cursor || 0)
      const keys = names.slice(start, start + 2).map((name) => ({
        name,
        metadata: values.get(name)?.metadata,
      }))
      const list_complete = start + 2 >= names.length
      return { keys, list_complete, cursor: list_complete ? undefined : String(start + 2) }
    }),
  } as unknown as KVNamespace
}

const makeConfig = (groupName: string, nodeName = `${groupName}-node`): SubscriptionConfig => {
  const config = createDefaultSubscriptionConfig()
  config.settings.proxyGroupName = groupName
  config.nodes = [
    {
      id: `id-${nodeName}`,
      name: nodeName,
      type: 'trojan',
      server: 'example.com',
      port: 443,
      enabled: true,
      password: 'secret',
      network: 'tcp',
    },
  ]
  return config
}

describe('named subscriptions', () => {
  let env: Env
  let token: string

  beforeEach(async () => {
    env = {
      KV: createKv(),
      ASSETS: { fetch: vi.fn(async () => new Response('SPA')) } as unknown as Fetcher,
      ADMIN_PASSWORD: 'test-password',
      TOKEN_SECRET: 'subscription-test-secret-at-least-32-characters',
    }
    token = await generateToken(env.TOKEN_SECRET)
  })

  const request = (path: string, method = 'GET', body?: unknown, authenticated = true) =>
    app.request(
      path,
      {
        method,
        headers: {
          ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    )

  const create = async (name: string, path = name) => {
    const res = await request('/api/subscriptions', 'POST', { name, path })
    expect(res.status).toBe(201)
    return res.json<Subscription>()
  }

  const save = async (name: string, config: SubscriptionConfig) => {
    const base = name ? `/api/subscriptions/${name}` : '/api'
    const res = await request(`${base}/config`, 'PUT', { config })
    expect(res.status).toBe(200)
    return res.json<{ versionId: string; unchanged: boolean }>()
  }

  it('creates and lists subscriptions across KV pages, without duplicating or overwriting names', async () => {
    expect(await (await request('/api/subscriptions')).json()).toEqual([])
    await create('abcdefgh')
    await create('second')
    await create('third')
    await save('abcdefgh', makeConfig('PRESERVED'))
    expect((await request('/api/subscriptions', 'POST', { name: 'abcdefgh' })).status).toBe(409)
    const subscriptions = await (await request('/api/subscriptions')).json<Subscription[]>()
    expect(subscriptions.map((item) => item.name)).toEqual(['abcdefgh', 'second', 'third'])

    const yamlText = await (await request('/bus/abcdefgh', 'GET', undefined, false)).text()
    expect(parseYaml(yamlText)).toMatchObject({
      'proxy-groups': [{ name: 'PRESERVED' }],
    })
    const trailingText = await (await request('/bus/abcdefgh/', 'GET', undefined, false)).text()
    expect(trailingText).toBe(yamlText)
  })

  it('renames display names without changing links, current version, history or headers', async () => {
    const created = await create('家庭订阅', 'abcdefgh')
    expect(created).toMatchObject({ name: '家庭订阅', path: 'abcdefgh' })
    const saved = await save('abcdefgh', makeConfig('UNCHANGED'))
    await request('/api/subscriptions/abcdefgh/headers', 'PUT', { 'X-Config': 'family' })
    const before = await (await request('/api/subscriptions/abcdefgh/versions')).json()
    const renamed = await request('/api/subscriptions/abcdefgh', 'PATCH', { name: ' 工作订阅 ' })
    expect(renamed.status).toBe(200)
    expect(await renamed.json<Subscription>()).toEqual({ ...created, name: '工作订阅' })
    expect(await (await request('/api/subscriptions')).json()).toEqual([
      { ...created, name: '工作订阅' },
    ])
    const fetched = await (
      await request('/api/subscriptions/abcdefgh/config')
    ).json<ConfigApiResponse>()
    expect(fetched.versionId).toBe(saved.versionId)
    expect(fetched.config.settings.proxyGroupName).toBe('UNCHANGED')
    expect(await (await request('/api/subscriptions/abcdefgh/versions')).json()).toEqual(before)
    for (const path of ['/bus/abcdefgh', '/bus/abcdefgh/', '/bus/abcdefgh/download']) {
      const res = await request(path, 'GET', undefined, false)
      expect(res.status).toBe(200)
      expect(res.headers.get('X-Config')).toBe('family')
      expect(await res.text()).toContain('UNCHANGED')
    }
    expect(
      (await request('/bus/' + encodeURIComponent('工作订阅'), 'GET', undefined, false)).status,
    ).toBe(404)
  })

  it('allows duplicate display names while keeping paths unique and immutable', async () => {
    await create('同名订阅', 'first')
    await create('同名订阅', 'second')
    expect(
      (await request('/api/subscriptions', 'POST', { name: '不同名字', path: 'first' })).status,
    ).toBe(409)
    expect(
      (await request('/api/subscriptions/first', 'PATCH', { name: '新名字', path: 'moved' }))
        .status,
    ).toBe(400)
    expect(await (await request('/api/subscriptions')).json()).toMatchObject([
      { name: '同名订阅', path: 'first' },
      { name: '同名订阅', path: 'second' },
    ])
  })

  it('reads old metadata without a path and serves structured JSON across formats', async () => {
    const legacy = { name: 'legacy', createdAt: '2026-01-01T00:00:00.000Z' }
    await env.KV.put('subscription-meta:legacy', JSON.stringify(legacy), { metadata: legacy })
    const oldConfig = makeConfig('LegacyGrp', 'OldNode')
    oldConfig.customRules = [
      {
        id: 'r1',
        enabled: true,
        scope: 'all',
        type: 'DOMAIN-SUFFIX',
        value: 'edu.cn',
        action: 'DIRECT',
      },
    ]
    await env.KV.put(
      'subscription:legacy:version:01LEGACY',
      JSON.stringify({
        id: '01LEGACY',
        content: JSON.stringify(oldConfig, null, 2),
        message: 'legacy',
        createdAt: '2026-01-01T00:00:00.000Z',
        contentHash: 'abc',
      }),
    )
    await env.KV.put(
      'subscription:legacy:config:current',
      JSON.stringify({ versionId: '01LEGACY', updatedAt: '2026-01-01T00:00:00.000Z' }),
    )

    expect(
      (await request('/api/subscriptions/legacy', 'PATCH', { name: '旧订阅的新名称' })).status,
    ).toBe(200)
    expect(await env.KV.get('subscription-meta:legacy', 'json')).toEqual({
      ...legacy,
      name: '旧订阅的新名称',
      path: 'legacy',
    })

    const clashRes = await request('/bus/legacy', 'GET', undefined, false)
    expect(clashRes.status).toBe(200)
    const clashText = await clashRes.text()
    expect(clashText).toContain('OldNode')
    expect(clashText).toContain('DOMAIN-SUFFIX,edu.cn,DIRECT')

    const uriRes = await request('/bus/legacy?target=uri', 'GET', undefined, false)
    expect(uriRes.status).toBe(200)
    expect(uriRes.headers.get('Content-Type')).toContain('text/plain')
    expect(decodeBase64Utf8(await uriRes.text())).toContain('trojan://secret@example.com:443')
  })

  it('deletes all paginated data only for the selected path, then allows a fresh subscription there', async () => {
    await create('删除对象', 'one')
    await create('保留对象', 'one2')
    await save('', makeConfig('DEFAULT'))
    await save('one2', makeConfig('RETAINED'))
    const oldVersion = await save('one', makeConfig('FIRST'))
    await save('one', makeConfig('SECOND'))
    await save('one', makeConfig('THIRD'))
    await request('/api/subscriptions/one/headers', 'PUT', { 'X-Private': 'old' })
    const deleted = await request('/api/subscriptions/one', 'DELETE')
    expect(deleted.status).toBe(204)
    expect(await deleted.text()).toBe('')
    expect(await env.KV.get('subscription-meta:one')).toBeNull()
    expect((await env.KV.list({ prefix: 'subscription:one:' })).keys).toEqual([])
    expect(await (await request('/api/subscriptions')).json()).toMatchObject([
      { name: '保留对象', path: 'one2' },
    ])
    for (const path of [
      '/bus/one',
      '/bus/one/',
      '/bus/one/download',
      '/api/subscriptions/one/config',
      '/api/subscriptions/one/versions',
      '/api/subscriptions/one/headers',
    ]) {
      expect((await request(path)).status).toBe(404)
    }
    expect((await request('/api/subscriptions/one', 'DELETE')).status).toBe(404)
    expect((await request('/api/subscriptions/one', 'PATCH', { name: 'missing' })).status).toBe(404)
    expect(await (await request('/bus/one2', 'GET', undefined, false)).text()).toContain('RETAINED')
    expect(await (await request('/download', 'GET', undefined, false)).text()).toContain('DEFAULT')
    await create('重新创建', 'one')
    expect((await request(`/api/subscriptions/one/versions/${oldVersion.versionId}`)).status).toBe(
      404,
    )
    expect(await (await request('/api/subscriptions/one/headers')).json()).toEqual({})
    const versions = await (
      await request('/api/subscriptions/one/versions')
    ).json<{ keys: VersionListItem[] }>()
    expect(versions.keys).toHaveLength(1)
  })

  it('keeps a failed deletion retryable until all data is cleaned up', async () => {
    await create('待删除', 'retry')
    await save('retry', makeConfig('FIRST'))
    await save('retry', makeConfig('SECOND'))
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      vi.mocked(env.KV.delete).mockRejectedValueOnce(new Error('Temporary KV failure'))
      expect((await request('/api/subscriptions/retry', 'DELETE')).status).toBe(500)
      expect(await env.KV.get('subscription-meta:retry')).not.toBeNull()
      expect((await request('/api/subscriptions/retry', 'DELETE')).status).toBe(204)
      expect((await env.KV.list({ prefix: 'subscription:retry:' })).keys).toEqual([])
    } finally {
      errorLog.mockRestore()
    }
  })

  it.each(['', '   ', 'a'.repeat(129), 'line\nbreak', null, 123])(
    'rejects invalid display name %j',
    async (name) => {
      await create('unchanged', 'existing')
      expect((await request('/api/subscriptions', 'POST', { name, path: 'new' })).status).toBe(400)
      expect((await request('/api/subscriptions/existing', 'PATCH', { name })).status).toBe(400)
      expect(await (await request('/api/subscriptions')).json()).toMatchObject([
        { name: 'unchanged', path: 'existing' },
      ])
    },
  )

  it.each(['', 'a/b', '../bad', '中文', 'a'.repeat(65), null, 123])(
    'rejects invalid explicit path %j',
    async (path) => {
      expect(
        (await request('/api/subscriptions', 'POST', { name: 'valid-name', path })).status,
      ).toBe(400)
      expect(env.KV.put).not.toHaveBeenCalled()
    },
  )

  it('requires admin authentication for listing, creating, and all scoped APIs', async () => {
    await create('abcdefgh')
    const routes = [
      ['/api/subscriptions', 'GET'],
      ['/api/subscriptions', 'POST'],
      ['/api/subscriptions/abcdefgh', 'PATCH'],
      ['/api/subscriptions/abcdefgh', 'DELETE'],
      ['/api/subscriptions/abcdefgh/config', 'GET'],
      ['/api/subscriptions/abcdefgh/config', 'PUT'],
      ['/api/subscriptions/abcdefgh/config/preview', 'POST'],
      ['/api/subscriptions/abcdefgh/versions', 'GET'],
      ['/api/subscriptions/abcdefgh/versions/id', 'GET'],
      ['/api/subscriptions/abcdefgh/versions/id', 'PATCH'],
      ['/api/subscriptions/abcdefgh/versions/id', 'DELETE'],
      ['/api/subscriptions/abcdefgh/versions/id/rollback', 'POST'],
      ['/api/subscriptions/abcdefgh/headers', 'GET'],
      ['/api/subscriptions/abcdefgh/headers', 'PUT'],
    ]
    for (const [path, method] of routes) {
      expect((await request(path, method, undefined, false)).status).toBe(401)
    }
  })

  it('delivers Clash YAML or Base64 URI per User-Agent / ?target= with target-scoped ETags and Vary', async () => {
    await create('abcdefgh')
    await create('abcdefgh2')
    await save('', makeConfig('DEFAULT'))
    const first = await save('abcdefgh', makeConfig('FIRST', 'Alpha'))
    await save('abcdefgh2', makeConfig('SECOND', 'Beta'))
    expect((await save('abcdefgh', makeConfig('FIRST', 'Alpha'))).unchanged).toBe(true)
    await request('/api/headers', 'PUT', { 'X-Config': 'default' })
    await request('/api/subscriptions/abcdefgh/headers', 'PUT', { 'X-Config': 'first' })
    await request('/api/subscriptions/abcdefgh2/headers', 'PUT', { 'X-Config': 'second' })

    const clashRes = await app.request(
      '/bus/abcdefgh',
      { headers: { 'User-Agent': 'clash-verge/2.0' } },
      env,
    )
    expect(clashRes.status).toBe(200)
    expect(clashRes.headers.get('Content-Type')).toContain('text/yaml')
    expect(clashRes.headers.get('Vary')).toBe('User-Agent')
    expect(clashRes.headers.get('ETag')).toBe(`"${first.versionId}:clash"`)
    expect(clashRes.headers.get('X-Config')).toBe('first')
    expect(await clashRes.text()).toContain('Alpha')

    const karingRes = await app.request(
      '/bus/abcdefgh',
      { headers: { 'User-Agent': 'Karing/1.0' } },
      env,
    )
    expect(karingRes.status).toBe(200)
    expect(karingRes.headers.get('Content-Type')).toContain('application/json')
    expect(karingRes.headers.get('Vary')).toBe('User-Agent')
    expect(karingRes.headers.get('ETag')).toBe(`"${first.versionId}:singbox"`)
    const karingJson = (await karingRes.json()) as {
      outbounds: Array<{ tag: string }>
      route: { default_domain_resolver: string }
    }
    expect(karingJson.outbounds.some((o) => o.tag === 'Alpha')).toBe(true)
    expect(karingJson.route.default_domain_resolver).toBe('bootstrap-dns')

    const uriRes = await app.request(
      '/bus/abcdefgh',
      { headers: { 'User-Agent': 'Shadowrocket/2100' } },
      env,
    )
    expect(uriRes.status).toBe(200)
    expect(uriRes.headers.get('Content-Type')).toContain('text/plain')
    expect(uriRes.headers.get('Vary')).toBe('User-Agent')
    expect(uriRes.headers.get('ETag')).toBe(`"${first.versionId}:uri"`)
    expect(decodeBase64Utf8(await uriRes.text())).toContain('#Alpha')

    // Target-scoped ETag short-circuits only matching format
    expect(
      (
        await app.request(
          '/bus/abcdefgh',
          {
            headers: {
              'User-Agent': 'clash-verge/2.0',
              'If-None-Match': `"${first.versionId}:clash"`,
            },
          },
          env,
        )
      ).status,
    ).toBe(304)
    expect(
      (
        await app.request(
          '/bus/abcdefgh',
          {
            headers: {
              'User-Agent': 'Karing/1.0',
              'If-None-Match': `"${first.versionId}:clash"`,
            },
          },
          env,
        )
      ).status,
    ).toBe(200)

    const downloadYaml = await request('/bus/abcdefgh/download', 'GET', undefined, false)
    expect(downloadYaml.headers.get('Content-Disposition')).toBe(
      'attachment; filename="abcdefgh.yaml"',
    )
    const downloadSb = await request(
      '/bus/abcdefgh/download?target=singbox',
      'GET',
      undefined,
      false,
    )
    expect(downloadSb.headers.get('Content-Disposition')).toBe(
      'attachment; filename="abcdefgh.json"',
    )
    const downloadUri = await request('/bus/abcdefgh/download?target=uri', 'GET', undefined, false)
    expect(downloadUri.headers.get('Content-Disposition')).toBe(
      'attachment; filename="abcdefgh.txt"',
    )

    // Root path rejects unknown browsers but allows proxy UAs and explicit ?target=
    expect((await request('/', 'GET', undefined, false)).status).toBe(404)
    const rootHiddify = await app.request(
      '/',
      { headers: { 'User-Agent': 'HiddifyNext/2.0' } },
      env,
    )
    expect(rootHiddify.status).toBe(200)
    expect(rootHiddify.headers.get('Content-Type')).toContain('application/json')
    expect(await rootHiddify.text()).toContain('DEFAULT-node')

    const rootExplicit = await request('/?target=clash', 'GET', undefined, false)
    expect(rootExplicit.status).toBe(200)
    expect(await rootExplicit.text()).toContain('DEFAULT')
  })

  it('isolates history, pagination, rollback, message edits and deletion from every other subscription', async () => {
    await create('one')
    await create('two')
    await save('', makeConfig('DEFAULT'))
    const original = await save('one', makeConfig('ORIGINAL'))
    const latest = await save('one', makeConfig('LATEST'))
    await save('two', makeConfig('OTHER'))
    const firstPage = await (
      await request('/api/subscriptions/one/versions?limit=2')
    ).json<{ keys: VersionListItem[]; cursor: string }>()
    const secondPage = await (
      await request(`/api/subscriptions/one/versions?limit=2&cursor=${firstPage.cursor}`)
    ).json<{ keys: VersionListItem[] }>()
    const ids = [...firstPage.keys, ...secondPage.keys].map((item) => item.id)
    expect(new Set(ids).size).toBe(3)
    expect(ids).toContain(original.versionId)
    expect(ids).toContain(latest.versionId)
    const defaultList = await (await request('/api/versions')).json<{ keys: VersionListItem[] }>()
    expect(defaultList.keys).toHaveLength(1)

    for (const base of ['/api', '/api/subscriptions/two']) {
      for (const [suffix, method, body] of [
        ['', 'GET', undefined],
        ['', 'PATCH', { message: 'unauthorized scope' }],
        ['', 'DELETE', undefined],
        ['/rollback', 'POST', undefined],
      ] as const) {
        expect(
          (await request(`${base}/versions/${original.versionId}${suffix}`, method, body)).status,
        ).toBe(404)
      }
    }
    const path = `/api/subscriptions/one/versions/${original.versionId}`
    expect((await request(path, 'PATCH', { message: 'updated' })).status).toBe(200)
    expect(await (await request(path)).json()).toMatchObject({
      message: 'updated',
    })
    expect(
      (await request(`/api/subscriptions/one/versions/${latest.versionId}`, 'DELETE')).status,
    ).toBe(409)
    const rollback = await request(`${path}/rollback`, 'POST')
    expect(rollback.status).toBe(200)
    expect((await rollback.json<{ versionId: string }>()).versionId).not.toBe(original.versionId)
    expect(await (await request('/bus/one', 'GET', undefined, false)).text()).toContain('ORIGINAL')
    expect(await (await request('/bus/two', 'GET', undefined, false)).text()).toContain('OTHER')
    expect((await request(path, 'DELETE')).status).toBe(204)
    expect((await request(path)).status).toBe(404)
  })

  it('validates structured config and supports preview endpoint', async () => {
    await create('abcdefgh')
    const invalid = makeConfig('BAD')
    invalid.settings.mixedPort = 99999
    expect(
      (await request('/api/subscriptions/abcdefgh/config', 'PUT', { config: invalid })).status,
    ).toBe(400)

    const valid = makeConfig('GOOD', 'Node1')
    const previewUri = await request('/api/subscriptions/abcdefgh/config/preview', 'POST', {
      config: valid,
      target: 'uri',
    })
    expect(previewUri.status).toBe(200)
    const body = await previewUri.json<{ target: string; content: string; rawUriText?: string }>()
    expect(body.target).toBe('uri')
    expect(body.rawUriText).toContain('trojan://secret@example.com:443?type=tcp&security=tls#Node1')
    expect(decodeBase64Utf8(body.content)).toBe(body.rawUriText)
  })

  it('encodes Chinese Content-Disposition and syncs profile-title for clients', async () => {
    await create('家庭订阅', 'rabbit')
    await save('rabbit', makeConfig('PROXY', 'Node1'))

    // Default Chinese display name from subscription metadata
    const defaultRes = await request('/bus/rabbit', 'GET', undefined, false)
    expect(defaultRes.status).toBe(200)
    const defaultCd = defaultRes.headers.get('Content-Disposition') ?? ''
    const defaultTitle = defaultRes.headers.get('profile-title') ?? ''
    expect(defaultCd).toContain("filename*=UTF-8''")
    expect(extractContentDispositionDisplayName(defaultCd)).toBe('家庭订阅')
    expect(defaultTitle.startsWith('base64:')).toBe(true)
    expect(extractProfileTitleDisplayName(defaultTitle)).toBe('家庭订阅')

    // Reject CRLF in header values
    const badRes = await request('/api/subscriptions/rabbit/headers', 'PUT', {
      'Content-Disposition': '兔小兔\r\nX-Evil: 1',
    })
    expect(badRes.status).toBe(400)

    // Saving plain Chinese directly in Content-Disposition works and auto-syncs profile-title
    const putRes = await request('/api/subscriptions/rabbit/headers', 'PUT', {
      'Content-Disposition': '兔小兔的私人订阅',
    })
    expect(putRes.status).toBe(200)

    const subRes = await request('/bus/rabbit', 'GET', undefined, false)
    expect(subRes.status).toBe(200)
    const cd = subRes.headers.get('Content-Disposition') ?? ''
    const title = subRes.headers.get('profile-title') ?? ''
    expect(cd).toContain('filename="rabbit"')
    expect(cd).toContain("filename*=UTF-8''")
    expect(extractContentDispositionDisplayName(cd)).toBe('兔小兔的私人订阅')
    expect(extractProfileTitleDisplayName(title)).toBe('兔小兔的私人订阅')
  })
})
