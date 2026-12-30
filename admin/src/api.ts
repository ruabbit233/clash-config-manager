import { AuthError, handleAuthError } from './auth'
import type {
  ConfigApiResponse,
  HeadersConfig,
  PreviewApiResponse,
  Subscription,
  SubscriptionConfig,
  SubscriptionTarget,
  VersionListItem,
  VersionSnapshot,
} from '@shared/types'

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export interface LoginResponse {
  token: string
  expiresAt: string
}
export type ConfigResponse = ConfigApiResponse
export interface SaveConfigResponse {
  versionId: string
  contentHash: string
  createdAt: string
  unchanged?: boolean
}
export interface UpdateVersionResponse {
  id: string
  message: string
  createdAt: string
  contentHash: string
}

export class ApiClient {
  private baseUrl: string
  private getToken: () => string | null

  constructor(
    baseUrl: string,
    getToken: () => string | null,
    readonly subscription = '',
  ) {
    this.baseUrl = baseUrl
    this.getToken = getToken
  }

  get publicPath(): string {
    return this.subscription ? `/bus/${encodeURIComponent(this.subscription)}` : '/'
  }

  get downloadPath(): string {
    return this.subscription ? `${this.publicPath}/download` : '/download'
  }

  publicUrlWithTarget(target?: SubscriptionTarget): string {
    const url = new URL(this.publicPath, window.location.origin)
    if (target) url.searchParams.set('target', target)
    return url.href
  }

  private get configBase(): string {
    return this.subscription
      ? `/api/subscriptions/${encodeURIComponent(this.subscription)}`
      : '/api'
  }

  async listSubscriptions(): Promise<Subscription[]> {
    return this.fetch<Subscription[]>('/api/subscriptions')
  }

  async createSubscription(name: string, path: string): Promise<Subscription> {
    return this.fetch<Subscription>('/api/subscriptions', {
      method: 'POST',
      body: JSON.stringify({ name, path }),
    })
  }

  async renameSubscription(name: string): Promise<Subscription> {
    if (!this.subscription) throw new ApiError('A subscription is required', 400)
    return this.fetch<Subscription>(`${this.configBase}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    })
  }

  async deleteSubscription(): Promise<void> {
    if (!this.subscription) throw new ApiError('The default subscription cannot be deleted', 400)
    await this.fetch<void>(`${this.configBase}`, { method: 'DELETE' })
  }

  private async fetch<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers || {})
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json')
    }
    const token = this.getToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
      credentials: 'same-origin',
    })

    if (!res.ok) {
      if (res.status === 401) {
        handleAuthError()
        throw new AuthError()
      }
      const errText = await res.text()
      let errMsg = res.statusText
      let errCode: string | undefined
      try {
        const errJson = JSON.parse(errText)
        errMsg = errJson.error || errJson.message || errMsg
        if (typeof errJson.code === 'string') errCode = errJson.code
      } catch {
        if (errText) errMsg = errText
      }
      throw new ApiError(errMsg, res.status, errCode)
    }

    if (res.status === 204) return {} as T
    return await res.json()
  }

  async login(password: string): Promise<LoginResponse> {
    return this.fetch<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
  }

  async logout(): Promise<void> {
    await this.fetch<void>('/api/auth/logout', { method: 'POST' })
  }

  async verifyToken(token: string): Promise<{ valid: boolean; expiresAt: string }> {
    return this.fetch<{ valid: boolean; expiresAt: string }>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
  }

  async getConfig(): Promise<ConfigResponse> {
    return this.fetch<ConfigResponse>(`${this.configBase}/config`)
  }

  async saveConfig(config: SubscriptionConfig, message?: string): Promise<SaveConfigResponse> {
    return this.fetch<SaveConfigResponse>(`${this.configBase}/config`, {
      method: 'PUT',
      body: JSON.stringify({ config, message }),
    })
  }

  async previewConfig(
    config: SubscriptionConfig,
    target: SubscriptionTarget,
  ): Promise<PreviewApiResponse> {
    return this.fetch<PreviewApiResponse>(`${this.configBase}/config/preview`, {
      method: 'POST',
      body: JSON.stringify({ config, target }),
    })
  }

  async listVersions(
    limit?: number,
    cursor?: string,
  ): Promise<{ keys: VersionListItem[]; cursor?: string }> {
    const params = new URLSearchParams()
    if (limit) params.set('limit', limit.toString())
    if (cursor) params.set('cursor', cursor)
    return this.fetch<{ keys: VersionListItem[]; cursor?: string }>(
      `${this.configBase}/versions?${params.toString()}`,
    )
  }

  async getVersion(id: string): Promise<VersionSnapshot> {
    return this.fetch<VersionSnapshot>(`${this.configBase}/versions/${id}`)
  }

  async rollbackVersion(id: string): Promise<SaveConfigResponse> {
    return this.fetch<SaveConfigResponse>(`${this.configBase}/versions/${id}/rollback`, {
      method: 'POST',
    })
  }

  async updateVersionMessage(id: string, message: string): Promise<UpdateVersionResponse> {
    return this.fetch<UpdateVersionResponse>(`${this.configBase}/versions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ message }),
    })
  }

  async deleteVersion(id: string): Promise<void> {
    await this.fetch<void>(`${this.configBase}/versions/${id}`, { method: 'DELETE' })
  }

  async getHeaders(): Promise<HeadersConfig> {
    return this.fetch<HeadersConfig>(`${this.configBase}/headers`)
  }

  async setHeaders(headers: HeadersConfig): Promise<void> {
    return this.fetch<void>(`${this.configBase}/headers`, {
      method: 'PUT',
      body: JSON.stringify(headers),
    })
  }
}
