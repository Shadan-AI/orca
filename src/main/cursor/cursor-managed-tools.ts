import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { digest } from '../bots/managed/managed-binding-store'

const input = lazyZodSchema(() =>
  z.object({
    providerIdentifier: z.literal('cogniton'),
    toolName: z.string().min(1),
    args: z.record(z.string(), z.unknown())
  })
)
export function cursorToolInput(raw: unknown) {
  return input.safeParse(raw).data
}

export function matchesCursorTool(raw: unknown, name: string, args: Record<string, unknown>) {
  const parsed = input.safeParse(raw)
  return (
    parsed.success && parsed.data.toolName === name && digest(parsed.data.args) === digest(args)
  )
}
