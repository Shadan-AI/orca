import { localBuildTool } from './managed-build'
import { documentTool } from './managed-workspace'
import { databaseRequest } from './managed-database'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export const managedBotRequest = lazyZodSchema(() => {
  const text = z.string().min(1).max(256)
  const operation = z.string().regex(/^\d{13}-[a-f0-9]{32}$/)
  const address = {
    hostId: text,
    botId: text,
    bindingId: z.uuid(),
    scope: z.string().regex(/^[a-f0-9]{64}$/),
    accountId: text.optional(),
    shareId: text.optional()
  }
  const session = { ...address, sessionId: text }
  return z.discriminatedUnion('action', [
    databaseRequest,
    z.strictObject({
      action: z.literal('companion'),
      hostId: text,
      key: z.string().regex(/^[a-f0-9]{64}$/),
      agent: z.enum(['claude', 'codex', 'codebuddy'])
    }),
    z.strictObject({
      action: z.literal('catalog'),
      hostId: text,
      botId: text,
      local: z.literal(true).optional()
    }),
    z.strictObject({ action: z.literal('list'), accountId: text.optional() }),
    z.strictObject({
      ...address,
      action: z.literal('open'),
      agent: z.enum(['codex', 'claude', 'codebuddy', 'cursor']),
      title: text,
      ownerNative: z.literal(true).optional(),
      turnProtocol: z.literal('bot-turn-tools/v2').optional(),
      instructions: z.string().min(1).max(128000).optional(),
      model: text.optional(),
      profile: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
      choice: z
        .strictObject({
          model: text.nullable(),
          target: z
            .strictObject({
              agent: z.enum(['codex', 'claude', 'codebuddy']),
              source: z.enum(['local', 'personal', 'organization']),
              grant: z.string().regex(/^[a-f0-9]{64}$/)
            })
            .optional(),
          revision: z.string().regex(/^[a-f0-9]{64}$/),
          effort: text.max(64).optional()
        })
        .optional(),
      purpose: z.enum(['main', 'work', 'project', 'research']),
      build: z
        .strictObject({ project: z.string().regex(/^project:[a-f0-9]{32}$/), network: z.boolean() })
        .optional(),
      documents: z
        .strictObject({ path: z.string().min(1).max(2048), access: z.literal('read-only') })
        .optional(),
      tools: z
        .array(
          z.strictObject({
            name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/),
            description: z.string().max(16384),
            inputSchema: z.record(z.string(), z.unknown())
          })
        )
        .max(64)
    }),
    z.strictObject({ ...session, action: z.literal('locate') }),
    z.strictObject({ ...session, action: z.literal('inspect') }),
    z.strictObject({
      ...session,
      action: z.literal('send'),
      operationId: operation,
      fence: z.number().int().nonnegative(),
      text: z.string().min(1).max(200000),
      files: z
        .array(
          z.strictObject({
            name: z.string().min(1).max(240),
            base64: z
              .string()
              .min(4)
              .max(16 * 1024 * 1024)
          })
        )
        .min(1)
        .max(12)
        .optional()
    }),
    z.strictObject({ ...session, action: z.literal('receipt'), operationId: operation }),
    z.strictObject({
      ...session,
      action: z.literal('stop'),
      operationId: operation,
      stopId: operation,
      turnId: text,
      fence: z.number().int().nonnegative()
    })
  ])
})

export function checkResourceScope(
  selection: Extract<z.infer<typeof managedBotRequest>, { action: 'open' }>
) {
  if ((selection.purpose === 'project') !== !!selection.turnProtocol) {
    throw new Error('TURN_CONTRACT_REQUIRED')
  }
  const { documents, build } = selection
  if (selection.agent === 'cursor' && (!selection.ownerNative || build || selection.choice)) {
    throw new Error('BOT_FORBIDDEN')
  }
  if (
    Boolean(selection.ownerNative) !==
      selection.tools.some((t) => t.name === 'thinkgs_world_send_file') ||
    (selection.ownerNative &&
      (selection.accountId ||
        selection.shareId ||
        !selection.profile ||
        documents ||
        selection.purpose !== 'project' ||
        !selection.turnProtocol ||
        !selection.tools.some(
          (t) => t.name === 'thinkgs_world_query' || t.name === 'thinkgs_scp_read'
        )))
  ) {
    throw new Error('BOT_FORBIDDEN')
  }
  if (
    documents ||
    selection.purpose === 'research' ||
    selection.tools.some((tool) => tool.name === documentTool)
  ) {
    if (
      !documents ||
      selection.accountId ||
      !['research', 'work'].includes(selection.purpose) ||
      selection.tools.length !== 1 ||
      selection.tools[0].name !== documentTool
    ) {
      throw new Error('DOCUMENT_FORBIDDEN')
    }
  }
  if (
    !!build !== selection.tools.some((t) => t.name === localBuildTool) ||
    (build &&
      (selection.purpose !== 'project' || selection.accountId || selection.shareId || documents))
  ) {
    throw new Error('BUILD_NOT_APPROVED')
  }
}
