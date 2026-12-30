import { serializeNodesToBase64 } from '@shared/uri'
import type { SubscriptionConfig, SubscriptionTarget } from '../types'
import { renderClashYaml } from './clash'
import { renderSingboxJson } from './singbox'

export interface RenderedSubscription {
  body: string
  contentType: string
  extension: string
}

export const renderSubscription = (
  config: SubscriptionConfig,
  target: SubscriptionTarget,
): RenderedSubscription => {
  if (target === 'uri') {
    return {
      body: serializeNodesToBase64(config.nodes),
      contentType: 'text/plain; charset=utf-8',
      extension: 'txt',
    }
  }

  if (target === 'singbox') {
    return {
      body: renderSingboxJson(config),
      contentType: 'application/json; charset=utf-8',
      extension: 'json',
    }
  }

  return {
    body: renderClashYaml(config),
    contentType: 'text/yaml; charset=utf-8',
    extension: 'yaml',
  }
}
