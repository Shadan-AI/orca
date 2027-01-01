import type { Translate } from '@/i18n/use-translate'
import {
  createFrame,
  type FrameDocument,
  type FrameField
} from '../../../../../../shared/frame-runtime/frame.mjs'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { NativeChatVisualDocument } from './native-chat-visual-read-client'

// Only the static Hyperframes 1.0 card has this schema. Other HTML remains display-only.
export function legacyVideoSettingsFrame(
  file: string,
  visual: NativeChatVisualDocument,
  timestamp: number | null,
  t: Translate
): FrameDocument | null {
  if (
    !/^video-settings-[a-f0-9]{6}\.html$/.test(file) ||
    !timestamp ||
    !visual.html.includes('<title>出片设置</title>') ||
    !visual.html.includes('出片设置已确认：') ||
    !visual.html.includes('Ctrl+C')
  ) {
    return null
  }
  try {
    // Inert template content must never be mounted in the host document.
    const template = document.createElement('template')
    template.innerHTML = visual.html
    const root = template.content
    const line = root.querySelector('.pick > #line')
    if (
      !line ||
      root.querySelector('script,iframe,object,embed') ||
      !root.querySelector('input#customDuration[type=number]') ||
      !root.querySelector('#dcustom[name=dur]')
    ) {
      return null
    }
    const labels = new Map(
      Array.from(
        line.querySelectorAll('span[data-when]'),
        (span) =>
          [span.getAttribute('data-when'), span.firstChild?.textContent?.trim() ?? ''] as const
      )
    )
    const options = (group: string) =>
      Array.from(
        root.querySelectorAll<HTMLInputElement>(`input.ri[type=radio][name="${group}"]`),
        ({ id, value }) => {
          if (group === 'nar') {
            return {
              id,
              label:
                id === 'n-no'
                  ? t('frame.video.none', 'No narration')
                  : id === 'svc-edge'
                    ? 'edge-tts'
                    : 'MiniMax',
              value: id === 'n-no' ? 'none' : id.slice(4)
            }
          }
          return {
            id,
            label: labels.get(id) ?? '',
            value: id === 'dcustom' ? 'custom' : id === 't-none' ? 'none' : value || id
          }
        }
      )
    const narration = options('nar')
    if (
      narration
        .map((o) => o.id)
        .sort()
        .join(',') !== 'n-no,svc-edge,svc-minimax'
    ) {
      return null
    }
    const fields: FrameField[] = [
      { key: 'format', label: t('frame.video.format', 'Format'), options: options('fmt') },
      { key: 'duration', label: t('frame.video.duration', 'Duration'), options: options('dur') },
      {
        key: 'seconds',
        label: t('frame.video.seconds', 'Seconds'),
        id: 'customDuration',
        min: 1,
        max: 1800,
        when: { key: 'duration', in: ['custom'] }
      },
      { key: 'template', label: t('frame.video.template', 'Template'), options: options('tpl') },
      { key: 'narration', label: t('frame.video.narration', 'Narration'), options: narration },
      ...['edge', 'minimax'].map((service) => ({
        key: `${service}Voice`,
        label: t('frame.video.voice', 'Voice'),
        options: options(`voice-${service}`),
        when: { key: 'narration', in: [service] }
      })),
      {
        key: 'rate',
        label: t('frame.video.rate', 'Speech rate'),
        options: options('rate'),
        when: { key: 'narration', in: ['edge', 'minimax'] }
      }
    ]
    const digest = structuredAgentSessionPayloadFingerprint({
      method: 'hyperframes.settings.v1',
      sessionId: '',
      fields: { file, revision: visual.revision.split('+')[0] }
    })
    const id = [
      digest.slice(0, 8),
      digest.slice(8, 12),
      digest.slice(12, 16),
      digest.slice(16, 20),
      digest.slice(20, 32)
    ].join('-')
    const html = visual.html
      .replace(
        '选好后把最下面「你的选择」那一行复制，粘贴发给助手。',
        '选好后在下方核对并确认发送。'
      )
      .replace('选「自定」时，「你的选择」那行后面请自己补上秒数。', '')
      .replace(/<div class="pick">[\s\S]*?<\/div>\s*<p class="hint">[^<]*<\/p>\s*<\/div>/, '')
      .replace('下面放大预览和「你的选择」里还在', '仍会保留你的选择')
    const frame = {
      id,
      created: timestamp,
      revision: 1,
      title: t('frame.video.title', 'Video settings'),
      fields,
      html,
      closed: false,
      isolated: true
    }
    createFrame(frame)
    return frame
  } catch {
    return null
  }
}
