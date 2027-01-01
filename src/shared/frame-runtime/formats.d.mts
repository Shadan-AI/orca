export type SourceFormat =
  | 'mermaid'
  | 'graphviz'
  | 'echarts'
  | 'plantuml'
  | 'mindmap'
  | 'svg'
  | 'html'
export type SourceDocument = { format: SourceFormat; text: string; preset?: string }
export declare const sourceFormats: Record<
  SourceFormat,
  { label: string; presets?: Record<string, string>; extensions: string[]; example: string }
>
export declare const vectorSources: string[]
export function validateSource(format: string, text: unknown, preset?: string): void
export function sourceFileFormat(name: string): SourceFormat | undefined
export function detectSource(value: string): SourceDocument | undefined
export function fenceFormat(language?: string): SourceFormat | undefined
