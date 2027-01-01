import { parse, type ParseError } from 'jsonc-parser'
import { basename } from '@/lib/path'
import {
  isPosixAbsolutePath,
  isWindowsAbsolutePathLike
} from '../../../../../shared/file-access/cross-platform-path'
import { translate } from '@/i18n/i18n'

export type FolderRef = { name: string; path: string }
function absolute(path: string) {
  return isPosixAbsolutePath(path) || isWindowsAbsolutePathLike(path)
}

function resolveFolder(raw: string, base: string) {
  if (!absolute(raw) && (!absolute(base) || /\p{Cc}|\$\{/u.test(base))) {
    throw new Error(
      translate(
        'sidebar.projectView.relative',
        'Choose the folder containing the project file on this device.'
      )
    )
  }
  const root = absolute(raw) ? raw : base
  const win = isWindowsAbsolutePathLike(root)
  const prefix = win
    ? root.match(/^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?)/)?.[0]
    : '/'
  if (!prefix) {
    throw invalid()
  }
  const segments: string[] = []
  const parts = absolute(raw) ? root.slice(prefix.length) : `${root.slice(prefix.length)}/${raw}`
  for (const part of parts.split(win ? /[\\/]/ : /\//)) {
    if (!part || part === '.') {
      continue
    }
    if (part === '..') {
      segments.pop()
    } else {
      segments.push(part)
    }
  }
  const separator = win && prefix.includes('\\') ? '\\' : '/'
  return segments.length
    ? prefix.replace(/[\\/]+$/, '') + separator + segments.join(separator)
    : prefix
}

function invalid() {
  return new Error(
    translate(
      'sidebar.projectView.invalid',
      'Choose a .code-workspace file with 1–128 folder paths. Remote URIs and variables are not supported.'
    )
  )
}
function workspaceEntries(text: string): FolderRef[] {
  const errors: ParseError[] = []
  const value: unknown = parse(text.replace(/^\uFEFF/, ''), errors, { allowTrailingComma: true })
  if (
    errors.length ||
    !value ||
    typeof value !== 'object' ||
    !('folders' in value) ||
    !Array.isArray(value.folders) ||
    !value.folders.length ||
    value.folders.length > 128
  ) {
    throw invalid()
  }
  const entries: FolderRef[] = []
  for (const item of value.folders) {
    if (
      !item ||
      typeof item.path !== 'string' ||
      !item.path.trim() ||
      /\p{Cc}|\$\{|^[a-z][\w+.-]+:/iu.test(item.path)
    ) {
      throw invalid()
    }
    entries.push({ path: item.path, name: typeof item.name === 'string' ? item.name.trim() : '' })
  }
  return entries
}

export function needsWorkspaceBase(text: string): boolean {
  return workspaceEntries(text).some(({ path }) => !absolute(path))
}

export function parseWorkspaceFile(text: string, base: string): FolderRef[] {
  const folders = new Map<string, FolderRef>()
  for (const { path: raw, name } of workspaceEntries(text)) {
    const path = resolveFolder(raw, base.trim())
    if (!folders.has(path)) {
      folders.set(path, { path, name: name || basename(path) || path })
    }
  }
  return [...folders.values()]
}
