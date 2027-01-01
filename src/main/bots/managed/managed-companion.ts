import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { supportsManagedAgent } from './managed-roster'

export async function ensureCompanion(
  runtime: OrcaRuntimeService,
  hostId: string,
  input: { hostId: string; key: string; agent: 'claude' | 'codex' | 'codebuddy' }
) {
  runtime.bots.assertEnabled()
  if (input.hostId !== hostId || !(await supportsManagedAgent(input.agent))) {
    throw new Error('AGENT_UNAVAILABLE')
  }
  const bot = await runtime.bots.create(
    {
      name: '小智',
      agent: input.agent,
      seed: {
        purpose: '我是智元世界的内置伙伴，帮助你理解和维护自己的世界。',
        does: '平台连接器自动核对设备、Agent、伙伴与部署关系。涉及 AI 的工作按本轮授权执行。'
      }
    },
    { cognitonCompanion: input.key }
  )
  return { botId: bot.id }
}
