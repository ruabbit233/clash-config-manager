import type { ProxyNode } from '../types'

export const dedupeNodeNames = (nodes: ProxyNode[]): Array<{ name: string; node: ProxyNode }> => {
  const counts = new Map<string, number>()
  return nodes.map((node) => {
    const base = node.name.trim() || `${node.server}:${node.port}`
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    const name = seen === 0 ? base : `${base} (${seen + 1})`
    return { name, node }
  })
}
