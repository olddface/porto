import type { H3Event } from 'h3'

function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  if (aBytes.length !== bBytes.length) return false

  let diff = 0
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i]! ^ bBytes[i]!
  }
  return diff === 0
}

function isLocalHost(event: H3Event): boolean {
  const host = (getRequestHeader(event, 'host') ?? '').toLowerCase()
  const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

export function requireMcpAuth(event: H3Event): void {
  const config = useRuntimeConfig(event)
  const expectedToken = (config.mcpToken || '').trim()

  if (!expectedToken) {
    if (import.meta.dev && isLocalHost(event)) return
    throw createError({
      statusCode: import.meta.dev ? 401 : 503,
      statusMessage: 'NUXT_MCP_TOKEN is not configured',
    })
  }

  const authHeader = getRequestHeader(event, 'authorization') ?? ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  const providedToken = match?.[1]?.trim() ?? ''

  if (!providedToken || !safeEqual(providedToken, expectedToken)) {
    setResponseHeader(event, 'www-authenticate', 'Bearer')
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
}
