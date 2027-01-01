import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '../ui/dropdown-menu'
import { EmbeddedDispatch } from '../agent/EmbeddedDispatch'
import { Button } from '../ui/button'
import { isBotAgent, type BotAgent } from '../../../../shared/bot-types'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { BotAgentLaunchInherit, BotAgentSetup } from './BotAgentLaunchPicker'
export function EmbeddedBotSetup({
  menuOpen,
  setMenuOpen,
  disabled,
  inherit,
  value,
  entries,
  choices,
  setCatalogAgent,
  onChange
}: {
  menuOpen: boolean
  setMenuOpen: (open: boolean) => void
  disabled?: boolean
  inherit: BotAgentLaunchInherit
  value: BotAgentSetup
  entries: AgentPickerEntry[]
  choices: readonly BotAgent[]
  setCatalogAgent: (agent: AgentPickerEntry['agent']) => void
  onChange: (value: BotAgentSetup) => void
}) {
  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger asChild>
        <Button disabled={disabled} variant="outline">
          {inherit.chosen
            ? inherit.label
            : [value.agent, value.launch?.model].filter(Boolean).join(' · ')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="flex w-96 max-w-[var(--radix-dropdown-menu-content-available-width)] flex-col overflow-hidden">
        <DropdownMenuItem onSelect={inherit.onChoose}>{inherit.label}</DropdownMenuItem>
        <EmbeddedDispatch
          entries={entries}
          agent={value.agent}
          model={value.launch?.model}
          modelKey={value.launch?.dispatchKey}
          effort={value.launch?.options?.effort}
          browse={setCatalogAgent}
          close={() => setMenuOpen(false)}
          pick={async ({ agent, model, effort, modelKey }) => {
            if (!isBotAgent(agent) || !choices.includes(agent)) {
              return false
            }
            onChange({
              agent,
              launch: { model, dispatchKey: modelKey, options: effort ? { effort } : undefined }
            })
            return true
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
