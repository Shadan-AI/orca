type View = { active: number; changing: boolean }
type Reader = (confirm: boolean) => Promise<View>

/** Local supervisor IPC only. A tray restart must include the interval between
 * registering a native operation, authorizing it and publishing a journal row. */
export class ManagedActivity {
  private pending = 0
  private revision = 0
  private heldUntil = 0

  command<T>(command: unknown, run: () => Promise<T>) {
    const action =
      command && typeof command === 'object' && 'action' in command ? command.action : undefined
    return action === 'database' || action === 'open' || action === 'send' || action === 'stop'
      ? this.track(run)
      : run()
  }

  async track<T>(run: () => Promise<T>): Promise<T> {
    if (Date.now() < this.heldUntil) {
      throw new Error('HOST_RESTARTING')
    }
    this.pending++
    this.revision++
    try {
      return await run()
    } finally {
      this.pending--
    }
  }

  async inspect(read: Reader, deadline?: number) {
    const revision = this.revision
    const busy = this.pending > 0
    const { active, changing } = await read(deadline !== undefined)
    const now = Date.now()
    const inFlight = busy || this.pending > 0 || revision !== this.revision
    const blocked = !!active || changing || inFlight || this.heldUntil > now
    if (deadline !== undefined && !blocked && deadline > now && deadline <= now + 5000) {
      // If the reply is lost, never leave the user's host permanently paused.
      this.heldUntil = deadline + 2000
      return { active, changing: false, heldUntil: this.heldUntil }
    }
    return { active, changing: changing || inFlight || this.heldUntil > now }
  }
}
