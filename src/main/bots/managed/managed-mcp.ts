import type { CallToolRequest } from '@modelcontextprotocol/sdk/types.js'
import { managedToolFailed, type ManagedTool } from './managed-session'

/** Preserve the exact input schemas whose hashes the client verified. Only the
 * provider adapter can supply the native call identity. */
export async function managedMcpServer(
  tools: ManagedTool[],
  call: (params: CallToolRequest['params']) => Promise<unknown>
) {
  const [{ McpServer }, { CallToolRequestSchema, ListToolsRequestSchema }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/mcp.js'),
    import('@modelcontextprotocol/sdk/types.js')
  ])
  const instance = new McpServer(
    { name: 'cogniton', version: '2.0.0' },
    { capabilities: { tools: {} } }
  )
  instance.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }))
  instance.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      if (!tools.some((tool) => tool.name === params.name)) {
        throw new Error('TOOL_FORBIDDEN')
      }
      const result = await call(params)
      const failed = managedToolFailed(result)
      return {
        ...(failed ? { isError: true } : {}),
        content: [{ type: 'text', text: JSON.stringify(result ?? null) }]
      }
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'TOOL_DENIED' }] }
    }
  })
  return instance
}
