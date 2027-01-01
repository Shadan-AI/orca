import type { SourceDocument } from './formats.mjs'
export * from './formats.mjs'
export type FrameState = Record<string, string>
export type FrameField = {
  key: string
  label: string
  id?: string
  options?: { id: string; label: string; value: string }[]
  min?: number
  max?: number
  when?: { key: string; in: string[] }
}
export type FrameDocument = {
  id: string
  revision: number
  created: number
  title: string
  fields: FrameField[]
  isolated?: boolean
  closed: boolean
  initial?: FrameState
  source?: SourceDocument
  html: string
}
export function createFrame(
  input: Partial<FrameDocument> & { title: string } & (
      | { html: string }
      | { source: SourceDocument }
    )
): string
export function parseFrame(source: string): FrameDocument | null
export function feedback(
  frame: FrameDocument,
  state: FrameState
): { summary: string; values: FrameState; text: string } | null
export function assembleDocument(html: string, bridge: string): string
export function seekMedia(
  seconds: number,
  animations: Animation[],
  interactive?: boolean,
  receivedInput?: boolean,
  timelineAnimations?: Set<Animation>
): void
export type InteractionView = {
  status:
    | 'checking'
    | 'expired'
    | 'offline'
    | 'unconfirmed'
    | 'ready'
    | 'storage'
    | 'cancelled'
    | 'returned'
    | 'sending'
    | 'recorded'
  reply: ReturnType<typeof feedback>
  state: FrameState
}
export type FrameHost = {
  key: string
  verify: () => Promise<'ready' | 'recorded' | 'expired'>
  submit: (text: string) => Promise<'recorded' | 'returned' | 'unconfirmed'>
}
export function frameControlScript(
  channel: string,
  fields: FrameField[],
  initial: FrameState
): string
export function createInteraction(
  frame: FrameDocument,
  host: FrameHost,
  render: (view: InteractionView) => void
): {
  initial: FrameState
  receive: (raw: unknown) => void
  confirm: () => void
  refresh: () => void
  cancel: () => void
  dispose: () => void
}

export function restoreFields(fields: FrameField[], initial: FrameState): void
