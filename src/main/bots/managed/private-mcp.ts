import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { managedMcpServer } from './managed-mcp'

export async function privateMcp(create: () => ReturnType<typeof managedMcpServer>) {
  let open = true
  const { StreamableHTTPServerTransport } =
    await import('@modelcontextprotocol/sdk/server/streamableHttp.js')
  const token = `Bearer ${randomBytes(32).toString('base64url')}`
  const http = createServer(
    { requestTimeout: 15000, headersTimeout: 5000, maxHeaderSize: 8192 },
    async (req, res) => {
      if (
        !open ||
        req.socket.remoteAddress !== '127.0.0.1' ||
        req.method !== 'POST' ||
        req.url !== '/mcp' ||
        req.headers.host !== authority ||
        req.headers.origin ||
        req.headers.cookie ||
        req.headers.authorization !== token
      ) {
        res.writeHead(404).end()
        return
      }
      try {
        const mcp = await create()
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true
        })
        res.once('close', () => void mcp.close().catch(() => {}))
        await mcp.connect(transport)
        await transport.handleRequest(req, res)
      } catch {
        if (!res.headersSent) {
          res.writeHead(400)
        }
        res.end()
      }
    }
  )
  let authority = ''
  http.maxConnections = 32
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  http.unref()
  const address = http.address()
  if (!address || typeof address === 'string') {
    http.close()
    throw new Error('MCP_UNAVAILABLE')
  }
  authority = `127.0.0.1:${address.port}`
  return {
    url: `http://${authority}/mcp`,
    token,
    close() {
      if (!open) {
        return
      }
      open = false
      http.close()
      http.closeAllConnections()
    }
  }
}
