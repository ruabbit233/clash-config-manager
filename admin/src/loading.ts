import { t } from './i18n'
import { iconAlert, iconRefresh } from './icons'

export const renderLoadingBar = (text: string): string => `
  <div class="loading-bar" role="status" aria-live="polite">
    <span class="loading-spinner" aria-hidden="true"></span>
    <span class="loading-bar-text">${text}</span>
  </div>
`

export const renderNodeSkeletons = (count = 4): string => {
  const cards = Array.from(
    { length: count },
    () => `
      <div class="node-card card skeleton-node-card" aria-hidden="true">
        <div class="skeleton skeleton-switch"></div>
        <div class="skeleton-node-body">
          <div class="skeleton-node-title">
            <span class="skeleton skeleton-line skeleton-w-35"></span>
            <span class="skeleton skeleton-pill"></span>
            <span class="skeleton skeleton-pill"></span>
          </div>
          <span class="skeleton skeleton-line skeleton-w-50"></span>
        </div>
        <div class="skeleton-node-actions">
          <span class="skeleton skeleton-icon-btn"></span>
          <span class="skeleton skeleton-icon-btn"></span>
          <span class="skeleton skeleton-icon-btn"></span>
        </div>
      </div>
    `,
  ).join('')
  return `
    <div class="skeleton-nodes-wrap" aria-hidden="true">
      <div class="skeleton-nodes-overview">
        <div class="card skeleton-stat-card">
          <span class="skeleton skeleton-line skeleton-w-50"></span>
          <span class="skeleton skeleton-stat-value"></span>
          <span class="skeleton skeleton-line skeleton-w-70"></span>
        </div>
        <div class="card skeleton-stat-card">
          <span class="skeleton skeleton-line skeleton-w-50"></span>
          <span class="skeleton skeleton-line skeleton-w-70"></span>
          <span class="skeleton skeleton-line skeleton-w-60"></span>
        </div>
        <div class="card skeleton-stat-card">
          <span class="skeleton skeleton-line skeleton-w-50"></span>
          <span class="skeleton skeleton-line skeleton-w-70"></span>
        </div>
      </div>
      <div class="skeleton-list">${cards}</div>
    </div>
  `
}

export const renderRulesSkeleton = (): string => `
  <div class="skeleton-rules-wrap" aria-hidden="true">
    <div class="skeleton-overview-grid">
      <div class="card skeleton-stat-card">
        <span class="skeleton skeleton-line skeleton-w-50"></span>
        <span class="skeleton skeleton-stat-value"></span>
        <span class="skeleton skeleton-line skeleton-w-70"></span>
      </div>
      <div class="card skeleton-stat-card">
        <span class="skeleton skeleton-line skeleton-w-50"></span>
        <span class="skeleton skeleton-stat-value"></span>
        <span class="skeleton skeleton-line skeleton-w-60"></span>
      </div>
      <div class="card skeleton-stat-card">
        <span class="skeleton skeleton-line skeleton-w-50"></span>
        <span class="skeleton skeleton-stat-value"></span>
        <span class="skeleton skeleton-line skeleton-w-70"></span>
      </div>
      <div class="card skeleton-stat-card">
        <span class="skeleton skeleton-line skeleton-w-50"></span>
        <span class="skeleton skeleton-stat-value"></span>
        <span class="skeleton skeleton-line skeleton-w-60"></span>
      </div>
    </div>
    <div class="skeleton-tabs-bar">
      <span class="skeleton skeleton-tab-pill"></span>
      <span class="skeleton skeleton-tab-pill"></span>
      <span class="skeleton skeleton-tab-pill"></span>
      <span class="skeleton skeleton-tab-pill"></span>
    </div>
    <div class="rules-card card skeleton-rules-card">
      <span class="skeleton skeleton-title"></span>
      <div class="skeleton-rules-grid">
        <span class="skeleton skeleton-block"></span>
        <span class="skeleton skeleton-block"></span>
        <span class="skeleton skeleton-block"></span>
      </div>
      <span class="skeleton skeleton-row"></span>
      <span class="skeleton skeleton-row"></span>
    </div>
    <div class="rules-card card skeleton-rules-card">
      <span class="skeleton skeleton-title"></span>
      <div class="skeleton-rules-grid-two">
        <span class="skeleton skeleton-preset-card"></span>
        <span class="skeleton skeleton-preset-card"></span>
        <span class="skeleton skeleton-preset-card"></span>
        <span class="skeleton skeleton-preset-card"></span>
      </div>
    </div>
  </div>
`

export const renderHeaderSkeletons = (count = 3): string =>
  Array.from(
    { length: count },
    () => `
      <div class="skeleton-header-row" aria-hidden="true">
        <span class="skeleton skeleton-block"></span>
        <span class="skeleton skeleton-block"></span>
        <span class="skeleton skeleton-icon-btn"></span>
      </div>
    `,
  ).join('')

export const createLoadErrorCard = (message: string, onRetry: () => void): HTMLDivElement => {
  const card = document.createElement('div')
  card.className = 'load-error-card card'
  card.setAttribute('role', 'alert')

  const icon = document.createElement('span')
  icon.className = 'load-error-icon'
  icon.innerHTML = iconAlert

  const title = document.createElement('div')
  title.className = 'load-error-title'
  title.textContent = t.app.loadFailed

  const detail = document.createElement('div')
  detail.className = 'load-error-detail'
  detail.textContent = message

  const retryBtn = document.createElement('button')
  retryBtn.type = 'button'
  retryBtn.className = 'btn btn-secondary btn-sm'
  retryBtn.innerHTML = `${iconRefresh} ${t.app.retry}`
  retryBtn.addEventListener('click', onRetry)

  card.append(icon, title, detail, retryBtn)
  return card
}
