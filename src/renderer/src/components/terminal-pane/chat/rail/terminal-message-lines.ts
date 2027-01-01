import type { IBuffer, IBufferCell, Terminal } from '@xterm/xterm'
import type { NativeChatRailItem } from '../../../native-chat/viewport/rail/native-chat-message-rail-items'

function compact(text: string): string {
  return text.replace(/[\s\u200b]+/gu, '').normalize()
}

// Only decode candidate prompt lines, even when searching many thousands of scrollback rows.
function readPrompt(buffer: IBuffer, row: number, cell: IBufferCell): string | null {
  const line = buffer.getLine(row)
  if (!line || line.isWrapped || row === buffer.baseY + buffer.cursorY) {
    return null
  }
  let border = false
  for (let column = 0; column < line.length; column++) {
    const char = line.getCell(column, cell)?.getChars().trim()
    if (!char) {
      continue
    }
    if (!border && (char === '│' || char === '┃')) {
      border = true
      continue
    }
    return '›❯»>'.includes(char) ? compact(line.translateToString(true, column + 1)) : null
  }
  return null
}

/** The CLI and xterm can independently hard-wrap, reflow and indent a multiline prompt. */
function matches(buffer: IBuffer, row: number, prompt: string, text: string): boolean {
  let offset = prompt.length
  if (!text.startsWith(prompt)) {
    return false
  }
  while (offset < text.length) {
    row += 1
    const next = buffer.getLine(row)
    if (!next || row === buffer.baseY + buffer.cursorY) {
      return false
    }
    const continuation = compact(next.translateToString(true))
    if (!continuation || !text.startsWith(continuation, offset)) {
      return false
    }
    offset += continuation.length
  }
  return true
}

export function terminalRailPrompts(items: readonly NativeChatRailItem[]) {
  return items.map(({ id, text }) => ({ id, text: compact(text) }))
}

type Prompts = ReturnType<typeof terminalRailPrompts>

/** Pair identical prompts in transcript order, for both jumps and scroll tracking. */
function promptLines(buffer: IBuffer, text: string, count: number): number[] {
  const lines: number[] = []
  const cell = buffer.getNullCell()
  for (let row = buffer.length - 1; row >= 0; row--) {
    const prompt = readPrompt(buffer, row, cell)
    if (prompt && matches(buffer, row, prompt, text)) {
      lines.push(row)
      if (count === 1 || lines.length > count) {
        break
      }
    }
  }
  // A fullscreen CLI may have dropped either end of a repeated sequence. Chat knows the exact id.
  return lines.length === count ? lines.toReversed() : []
}

export function findTerminalMessageLine(
  terminal: Terminal,
  prompts: Prompts,
  id: string
): number | null {
  const text = prompts.find((item) => item.id === id)?.text
  if (!text) {
    return null
  }
  const same = prompts.filter((item) => item.text === text)
  const lines = promptLines(terminal.buffer.active, text, same.length)
  return lines[same.findIndex((item) => item.id === id)] ?? null
}

export function visibleTerminalMessage(
  terminal: Terminal,
  prompts: Prompts,
  selected: string | null
): string | null {
  const buffer = terminal.buffer.active
  const atEnd = buffer.type === 'normal' && buffer.viewportY === buffer.baseY
  if (atEnd && !selected) {
    return prompts.at(-1)?.id ?? null
  }
  const end = Math.min(buffer.length, buffer.viewportY + terminal.rows)
  const selectedItem = selected && prompts.find((item) => item.id === selected)
  const cell = buffer.getNullCell()
  let first: { row: number; text: string } | null = null
  let last: string | null = null
  for (let row = buffer.viewportY; row < end; row++) {
    const prompt = readPrompt(buffer, row, cell)
    if (!prompt) {
      continue
    }
    if (selectedItem && matches(buffer, row, prompt, selectedItem.text)) {
      return selectedItem.id
    }
    const item = prompts.findLast(({ text }) => matches(buffer, row, prompt, text))
    if (item) {
      first ??= { row, text: item.text }
      last = item.id
    }
  }
  const latest = prompts.at(-1)?.id ?? null
  if (atEnd || (buffer.type === 'alternate' && last === latest)) {
    return latest
  }
  if (!first) {
    return null
  }
  const { row, text } = first
  const same = prompts.filter((item) => item.text === text)
  if (same.length === 1) {
    return same[0].id
  }
  const lines = promptLines(buffer, text, same.length)
  return same[lines.indexOf(row)]?.id ?? null
}
