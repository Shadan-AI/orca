import type { BuildRoot, BuildReceipt } from './managed-build'
import type { ReadRoot } from './managed-workspace'
import { createHash } from 'node:crypto'
import type { ManagedTool } from './managed-session'
import type { BotsDbWorkerClient } from '../db-worker/bots-db-worker-client'
import type { ManagedBindingDatabase, BindingOperation } from './managed-binding-database'

export type Binding = {
  hostId: string
  botId: string
  bindingId: string
  scope: string
  agent: string
  accountId?: string
  shareId?: string
  sessionId: string
  documents?: ReadRoot
  build?: BuildRoot
  ownerNative?: true
  turnProtocol?: string
  instructions?: string
  profile?: string
  choice?: {
    target?: {
      agent: 'codex' | 'claude' | 'codebuddy'
      source: 'local' | 'personal' | 'organization'
      grant: string
    }
    model: string | null
    revision: string
    effort?: string
  }
  model?: string
  tools: ManagedTool[]
  purpose: 'main' | 'project' | 'work' | 'research'
}
export type ManagedSend = {
  operationId: string
  sessionId: string
  fingerprint: string
  source: 'native' | 'control'
  leaseId?: string
  providerSessionId?: string
  fence?: number
  authorization?: { manifest: string; tools: string[] }
  admittedOptions?: { model?: string; effort?: string }
  reason?: 'NEW_SESSION_REQUIRED' | 'MODEL_CHANGED' | 'AGENT_SIGN_IN_REQUIRED' | 'GATEWAY_DENIED'
  state: 'registered' | 'admitting' | 'denied' | 'authorized'
  messageId?: string
  bodyHash?: string
}

export function digest(value: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, v) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((key) => [key, v[key]])
            )
          : v
      )
    )
    .digest('hex')
}

// The supervisor's synchronous routing hooks need only confirmed bindings and protection indexes.
// Keep operation bodies, receipts and all conditional writes in the runtime's existing DB worker.
export class ManagedBindingStore {
  private readonly bindings = new Map<string, Binding>()
  private readonly missing = new Set<string>()
  private readonly providers = new Set<string>()
  private constructor(
    private client: BotsDbWorkerClient,
    private path: string
  ) {}

  private request<K extends BindingOperation>(
    op: K,
    ...args: Parameters<ManagedBindingDatabase[K]>
  ): Promise<ReturnType<ManagedBindingDatabase[K]>>
  private request(op: BindingOperation, ...args: unknown[]) {
    return this.client.call('bindings', this.path, op, args)
  }
  static async open(client: BotsDbWorkerClient, path: string) {
    const store = new ManagedBindingStore(client, path)
    const snapshot = await store.request('snapshot')
    for (const binding of snapshot.bindings) {
      store.bindings.set(binding.sessionId, binding)
    }
    for (const id of snapshot.missing) {
      store.missing.add(id)
    }
    for (const id of snapshot.providers) {
      store.providers.add(id)
    }
    return store
  }
  private opening = new Map<string, Binding>()
  async creating(binding: Binding, start: () => Promise<string>) {
    this.opening.set(binding.sessionId, binding)
    try {
      await start()
    } finally {
      this.opening.delete(binding.sessionId)
    }
  }
  launchBinding(id: string) {
    return this.opening.get(id) ?? this.bindings.get(id)
  }
  reserve(input: Omit<Binding, 'sessionId'>) {
    return this.request('reserve', input)
  }
  async confirm(id: string) {
    const binding = await this.request('confirm', id)
    this.bindings.set(id, binding)
  }
  lookup(id: string) {
    const binding = this.bindings.get(id)
    if (!binding) {
      throw new Error('BINDING_UNKNOWN')
    }
    return structuredClone(binding)
  }
  protectsProvider(id: string) {
    return this.providers.has(id)
  }
  canContinue(id: string) {
    return !this.missing.has(id)
  }
  async missingHistory(id: string): Promise<never> {
    this.lookup(id)
    this.missing.add(id)
    await this.request('missingHistory', id)
    throw new Error('NEW_SESSION_REQUIRED')
  }
  operation(id: string) {
    return this.request('operation', id)
  }
  record(send: ManagedSend) {
    if (send.providerSessionId) {
      this.providers.add(send.providerSessionId)
    }
    return this.request('record', send)
  }
  advance(...args: Parameters<ManagedBindingDatabase['advance']>) {
    const provider = args[2]?.providerSessionId
    if (provider) {
      this.providers.add(provider)
    }
    return this.request('advance', ...args)
  }
  beginBuild(operation: string, receipt: BuildReceipt) {
    return this.request('beginBuild', operation, receipt)
  }
  finishBuild(operation: string, receipt: BuildReceipt) {
    return this.request('finishBuild', operation, receipt)
  }
  builds(operation: string) {
    return this.request('builds', operation)
  }
  recordRead(id: string, call: string, fingerprint: string) {
    return this.request('recordRead', id, call, fingerprint)
  }
}
