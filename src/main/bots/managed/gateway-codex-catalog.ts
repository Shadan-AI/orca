import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Conservative client limits for text-only GLM requests over the Responses adapter.
export async function gatewayCodexCatalog(ids: string[], selected: string) {
  const glmIds = ids.filter((id) => /^glm-[0-9]/i.test(id))
  if (!glmIds.includes(selected)) {
    return
  }
  const models = glmIds.map((slug, priority) => ({
    slug,
    display_name: slug,
    description: 'GLM · Magpie',
    priority,
    default_reasoning_level: null,
    supported_reasoning_levels: [],
    shell_type: 'unified_exec',
    visibility: 'list',
    supported_in_api: true,
    base_instructions:
      'You are a coding agent. Follow the current user request, tool permissions and workspace instructions.',
    default_reasoning_summary: 'none',
    support_verbosity: false,
    apply_patch_tool_type: 'freeform',
    web_search_tool_type: 'text',
    truncation_policy: { mode: 'tokens', limit: 10000 },
    supports_image_detail_original: false,
    context_window: 128000,
    experimental_supported_tools: [],
    input_modalities: ['text'],
    // Codex runs tool search locally. Inlining every MCP schema can exhaust GLM before turn one.
    supports_search_tool: true
  }))
  const data = JSON.stringify({ models })
  const directory = join(homedir(), '.cogniton', 'gateway', 'catalogs')
  const path = join(directory, `${createHash('sha256').update(data).digest('hex')}.json`)
  if ((await readFile(path, 'utf8').catch(() => null)) === data) {
    return path
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = `${path}.${randomUUID()}`
  try {
    await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
    await rename(temp, path)
  } finally {
    await unlink(temp).catch(() => undefined)
  }
  return path
}
