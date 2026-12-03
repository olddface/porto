import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { callMcpTool, mcpTools } from '../utils/portfolioMcp'
import { isLocalMcpRequest } from '../utils/mcpLocal'

const GUIDE_URI = 'portfolio://guide'

const PROTOCOL_VERSION = '2025-03-26'

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

function rpcResult(id: JsonRpcRequest['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result }
}

function rpcError(id: JsonRpcRequest['id'], code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }
}

async function handleMessage(message: JsonRpcRequest) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcError(message?.id, -32600, 'Invalid JSON-RPC request')
  }

  const isNotification = message.id === undefined || message.id === null
  if (message.method.startsWith('notifications/')) return null

  try {
    if (message.method === 'initialize') {
      const requested = (message.params?.protocolVersion as string | undefined) || PROTOCOL_VERSION
      return rpcResult(message.id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false }, resources: {} },
        serverInfo: { name: 'portfolio', version: '1.0.0' },
        instructions:
          'Read resource portfolio://guide. Call list_projects before upsert_project so an existing slug is updated instead of duplicated.',
      })
    }

    if (message.method === 'ping') return rpcResult(message.id, {})

    if (message.method === 'tools/list') return rpcResult(message.id, { tools: mcpTools })

    if (message.method === 'resources/list') {
      return rpcResult(message.id, {
        resources: [
          {
            uri: GUIDE_URI,
            name: 'Portfolio MCP guide',
            description: 'How to list existing projects and insert or update one.',
            mimeType: 'text/markdown',
          },
        ],
      })
    }

    if (message.method === 'resources/read') {
      const uri = message.params?.uri
      if (uri !== GUIDE_URI) return rpcError(message.id, -32002, `Resource not found: ${String(uri)}`)
      return rpcResult(message.id, {
        contents: [
          {
            uri: GUIDE_URI,
            mimeType: 'text/markdown',
            text: readFileSync(resolve(process.cwd(), 'MCP.md'), 'utf8'),
          },
        ],
      })
    }

    if (message.method === 'tools/call') {
      const params = message.params ?? {}
      const name = params.name
      const args = (params.arguments ?? {}) as Record<string, unknown>
      if (typeof name !== 'string') return rpcError(message.id, -32602, 'Tool name is required')
      try {
        const data = await callMcpTool(name, args)
        return rpcResult(message.id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        })
      } catch (error) {
        const text = error instanceof Error ? error.message : 'Tool failed'
        return rpcResult(message.id, {
          content: [{ type: 'text', text }],
          isError: true,
        })
      }
    }

    if (isNotification) return null
    return rpcError(message.id, -32601, `Method not found: ${message.method}`)
  } catch (error) {
    const text = error instanceof Error ? error.message : 'Internal error'
    return rpcError(message.id, -32603, text)
  }
}

export default defineEventHandler(async (event) => {
  if (!isLocalMcpRequest(event)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const method = getMethod(event)
  if (method === 'GET' || method === 'DELETE') {
    setResponseStatus(event, 405)
    setResponseHeader(event, 'allow', 'POST')
    return { error: 'POST JSON-RPC messages to this endpoint' }
  }
  if (method !== 'POST') {
    throw createError({ statusCode: 405, statusMessage: 'Method not allowed' })
  }

  const body = await readBody<JsonRpcRequest | JsonRpcRequest[]>(event)
  const messages = Array.isArray(body) ? body : [body]
  const responses = []
  for (const message of messages) {
    const response = await handleMessage(message)
    if (response) responses.push(response)
  }

  setResponseHeader(event, 'content-type', 'application/json')
  if (!responses.length) {
    setResponseStatus(event, 202)
    return null
  }
  return Array.isArray(body) ? responses : responses[0]
})
