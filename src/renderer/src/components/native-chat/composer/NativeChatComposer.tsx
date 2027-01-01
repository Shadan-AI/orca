import { useFrameSender } from '../media/visuals/frame-session'
import { NativeChatTextAttachmentScope } from '../media/text/NativeChatTextAttachments'
import { forwardRef } from 'react'
import { NativeChatComposerPane } from './NativeChatComposerPane'
import type {
  NativeChatComposerHandle,
  NativeChatComposerProps
} from './native-chat-composer-types'

export const NativeChatComposer = forwardRef<NativeChatComposerHandle, NativeChatComposerProps>(
  function NativeChatComposer(props, ref): React.JSX.Element {
    useFrameSender(
      props.terminalTabId,
      props.structuredTransport,
      props.canSend !== false &&
        !props.room &&
        !props.editSession &&
        !props.workspacePending &&
        !props.isWorking &&
        !props.isStopping &&
        !props.inputOwnedByCard
    )
    return (
      <NativeChatTextAttachmentScope enabled>
        <NativeChatComposerPane {...props} ref={ref} />
      </NativeChatTextAttachmentScope>
    )
  }
)
