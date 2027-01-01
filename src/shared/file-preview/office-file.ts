import { filePreviewExtension } from './file-preview-kind'

export const OFFICE_EXTENSIONS = [
  '.doc',
  '.docx',
  '.odt',
  '.xls',
  '.xlsx',
  '.ods',
  '.ppt',
  '.pptx',
  '.odp'
] as const

export function officeExtension(path: string) {
  const extension = filePreviewExtension(path)
  return OFFICE_EXTENSIONS.find((candidate) => candidate === extension)
}
