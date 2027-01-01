import type { SourceDocument } from './formats.mjs'
export function renderVisualSource(
  source: SourceDocument,
  name?: string,
  signal?: AbortSignal
): Promise<string>
export function sourceImage(source: SourceDocument, signal?: AbortSignal): Promise<string>
export function renderFrameBody(
  frame: { source?: SourceDocument; html: string },
  signal?: AbortSignal
): Promise<string>
