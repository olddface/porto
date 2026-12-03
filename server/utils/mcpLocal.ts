import type { H3Event } from 'h3'

export function isLocalMcpRequest(event: H3Event): boolean {
  if (!import.meta.dev) return false

  const host = (getRequestHeader(event, 'host') ?? '').toLowerCase()
  const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}
