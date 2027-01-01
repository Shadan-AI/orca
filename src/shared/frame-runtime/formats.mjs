// A format describes its authoring input. The host supplies the actual renderer.
// Native trees and web frames are read in place, never mirrored into a second field.
export const sourceFormats = {
  mermaid: {
    label: 'Mermaid',
    extensions: ['mmd', 'mermaid'],
    example: 'flowchart LR\n  A[开始] --> B[完成]'
  },
  graphviz: {
    label: 'Graphviz DOT',
    presets: { dot: '分层布局', circo: '环形布局', neato: '弹簧布局' },
    extensions: ['gv', 'dot'],
    example: 'digraph G {\n  rankdir=LR;\n  A -> B -> C;\n}'
  },
  echarts: {
    label: 'ECharts JSON',
    presets: { default: '默认配色', dark: '深色配色' },
    extensions: ['echarts', 'echarts.json'],
    example:
      '{\n  "xAxis": {"type":"category", "data":["一月","二月","三月"]},\n  "yAxis": {"type":"value"},\n  "series": [{"type":"bar","data":[12,28,19]}]\n}'
  },
  plantuml: {
    label: 'PlantUML',
    presets: { default: '浅色配色', dark: '深色配色' },
    extensions: ['puml', 'plantuml'],
    example: '@startuml\nAlice -> Bob: Hello\nBob --> Alice: OK\n@enduml'
  },
  mindmap: {
    label: '脑图 JSON',
    extensions: ['mindmap.json'],
    example: '{\n  "text":"中心主题",\n  "children":[{"text":"想法一"},{"text":"想法二"}]\n}'
  },
  svg: {
    label: 'SVG',
    extensions: ['svg'],
    example:
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160">\n  <circle cx="120" cy="80" r="64" fill="#4477ee"/>\n</svg>'
  },
  html: {
    label: 'HTML',
    extensions: ['html', 'htm'],
    example: '<!doctype html>\n<html lang="zh-CN"><body><h1>你好，世界</h1></body></html>'
  }
}
export const vectorSources = Object.keys(sourceFormats).filter(
  (k) => !['mindmap', 'html'].includes(k)
)
export function validateSource(format, text, preset) {
  if (
    preset !== undefined &&
    (typeof preset !== 'string' || !Object.hasOwn(sourceFormats[format]?.presets || {}, preset))
  ) {
    throw new Error('该格式不支持选定的模板')
  }

  if (
    typeof format !== 'string' ||
    !Object.hasOwn(sourceFormats, format) ||
    typeof text !== 'string' ||
    !text.trim()
  ) {
    throw new Error('请选择有效格式并填写源码')
  }
  if (text.length > (format === 'html' ? 2097152 : 100000)) {
    throw new Error('源码过长，请拆分后导入')
  }
}
export function sourceFileFormat(name) {
  return Object.keys(sourceFormats).find((k) =>
    sourceFormats[k].extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`))
  )
}
function languageFormat(key) {
  return Object.hasOwn(sourceFormats, key) ? key : sourceFileFormat(`input.${key}`)
}

// Code in a conversation never implicitly requests an executable webpage.
export function fenceFormat(language) {
  if (!language) {
    return
  }
  const format = languageFormat(language.toLowerCase())
  if (format !== 'html') {
    return format
  }
}

// Do not consume arbitrary JSON, prose, or HTML pasted as text.
export function detectSource(value) {
  const text = value.trim()
  const fenced = /^(`{3,}|~{3,})([\w.-]+)[ \t]*\r?\n([\s\S]+?)\r?\n\1$/i.exec(text)
  if (fenced) {
    const key = fenced[2].toLowerCase()
    const format = languageFormat(key)
    if (format && !/[\r\n](?:`{3}|~{3})/.test(fenced[3])) {
      return { format, text: fenced[3] }
    }
  }
  if (/^@startuml\b/i.test(text) && /@enduml$/i.test(text)) {
    return { format: 'plantuml', text }
  }
  if (/^(?:strict\s+)?(?:di)?graph\s*(?:[\w-]+|"[^"]*")?\s*\{[\s\S]*\}$/i.test(text)) {
    return { format: 'graphviz', text }
  }
}
