import { terminalBin } from './terminal-bin'
import type { TerminalCreateOptions } from '../runtime/terminal/launch/terminal-create-options'
import { randomUUID } from 'node:crypto'
import { isTurnEndEvent } from '../../shared/agent-hook-listener/provider-event-routing'
import type { AgentHookEventPayload } from '../../shared/agent-hook-listener/listener-event'
import { workbenchLease } from '../bots/managed/managed-session'
import {
  authorizeGatewayTurn,
  trackGatewayPane,
  pinGateway,
  type GatewayAccess,
  type GatewayAgent
} from '../bots/managed/model-gateway'
import { readTerminalWorld, terminalWorldVersion } from '../bots/managed/workbench-world'
import type { RpcCallerIdentity } from '../runtime/rpc/callers/rpc-caller-identity'

type Scope = {
  pane: string
  switching?: boolean
  boundPty?: string
  caller?: RpcCallerIdentity
  lease?: string
  launch?: { id: string; agent: GatewayAgent; model?: string; providerId?: string }
  turn?: { id: string; at: number; version: Promise<number | undefined> }
}
const terminals = new Map<string, Scope>()
const sessions = new Map<string, Scope>()
function clear(scope: Scope) {
  if (scope.launch) {
    sessions.delete(scope.launch.id)
    pinGateway(scope.launch.id, null)
  }
  scope.launch = undefined
  scope.turn = undefined
}

export function registerTerminal(pane: string, caller?: RpcCallerIdentity) {
  const ticket = randomUUID()
  const scope: Scope = { pane, caller, lease: workbenchLease(caller) }
  terminals.set(ticket, scope)
  return {
    ticket,
    attach(ptyId: string, paneKey = pane) {
      scope.pane = paneKey
      scope.boundPty = ptyId
    },
    close() {
      clear(scope)
      terminals.delete(ticket)
    }
  }
}

export function terminalScope(ticket: unknown) {
  const scope = typeof ticket === 'string' ? terminals.get(ticket) : undefined
  return scope?.caller?.kind === 'paired-device' && !live(scope) ? undefined : scope
}

function live(scope: Scope) {
  return !!scope.lease && workbenchLease(scope.caller) === scope.lease
}

export function beginTerminalSession(
  scope: Scope,
  agent: GatewayAgent,
  access: GatewayAccess | null,
  id: string
) {
  clear(scope)
  if (!live(scope)) {
    return
  }
  scope.launch = { id, agent, model: access?.model }
  sessions.set(id, scope)
  pinGateway(id, access)
  return id
}

export function terminalBoundary(event: AgentHookEventPayload) {
  if (
    event.executionHost === 'shared' ||
    event.executionHost === 'unverifiable' ||
    event.connectionId ||
    event.restoredUnconfirmed ||
    event.isReplay ||
    event.toolAgentId ||
    event.providerSessionOnly ||
    !event.source
  ) {
    return
  }
  for (const scope of sessions.values()) {
    if (scope.pane !== event.paneKey || scope.launch?.agent !== event.source) {
      continue
    }
    const nativeId = event.providerSession?.id
    if (nativeId && scope.launch.providerId && nativeId !== scope.launch.providerId) {
      continue
    }
    if (event.hookEventName === 'SessionEnd') {
      clear(scope)
      continue
    }
    if (event.hookEventName === 'UserPromptSubmit' || event.opensTurn) {
      scope.launch.providerId ??= nativeId
      if (!scope.lease || !live(scope)) {
        clear(scope)
        continue
      }
      const id = randomUUID()
      scope.turn = {
        id,
        at: Date.now(),
        version: terminalWorldVersion(scope.lease, scope.launch.id, id).catch(() => undefined)
      }
    } else if (isTurnEndEvent(event.source, event.hookEventName) || event.payload.sessionBoundary) {
      scope.turn = undefined
    }
  }
}

export async function terminalRead(id: string, args: unknown) {
  const scope = sessions.get(id)
  const launch = scope?.launch
  const turn = scope?.turn
  if (!scope || !turn || !launch || !scope.lease || launch.id !== id) {
    throw new Error('SCP_TURN_REQUIRED')
  }
  const valid = () =>
    live(scope) &&
    scope.launch === launch &&
    scope.turn === turn &&
    Date.now() - turn.at < 30 * 60_000
  if (!valid()) {
    throw new Error('SCP_EXPIRED')
  }
  const version = await turn.version
  if (version === undefined || !valid()) {
    throw new Error('SCP_FORBIDDEN')
  }
  await authorizeGatewayTurn(id, launch.agent, launch.model)
  if (!valid()) {
    throw new Error('SCP_EXPIRED')
  }
  return readTerminalWorld(scope.lease, id, { id: turn.id, version }, args, valid)
}

export function terminalRegistration(options: TerminalCreateOptions, remote: boolean) {
  const caller = options.terminalCaller
  const local =
    caller?.kind === 'local-cli' || caller?.kind === 'desktop' || !!workbenchLease(caller)
  let pending: ReturnType<typeof registerTerminal> | undefined
  return {
    start(pane: string) {
      pending?.close()
      if (
        terminalBin() &&
        local &&
        !remote &&
        !options.holder &&
        !options.shellOverride?.toLowerCase().includes('wsl')
      ) {
        pending = registerTerminal(pane, caller)
        return pending.ticket
      }
      return undefined
    },
    attach(
      id: string,
      adopted: boolean | undefined,
      onExit: (close: () => void) => void,
      viaGateway: boolean,
      paneKey: string
    ) {
      if (viaGateway && !adopted) {
        onExit(trackGatewayPane(paneKey))
      }
      if (pending && !adopted) {
        pending.attach(id, paneKey)
        onExit(pending.close)
        pending = undefined
      }
    },
    dispose() {
      pending?.close()
    }
  }
}
