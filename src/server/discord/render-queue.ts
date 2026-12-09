// Single writer per raid. Changes are coalesced with a trailing throttle: the first change of a
// burst arms a timer, the render then reads the latest state once. Work on one raid never
// overlaps, so Discord sees edits in order.

export interface RenderQueueOptions {
  /** Delay between the first change of a burst and the render. */
  delayMs: number
  render: (raidId: number) => Promise<unknown>
  /** Errors of scheduled renders (no caller to return them to). */
  onError: (raidId: number, err: unknown) => void
}

const noop = () => {}

export class RenderQueue {
  private readonly options: RenderQueueOptions
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>()
  private readonly chains = new Map<number, Promise<void>>()
  private stopped = false

  constructor(options: RenderQueueOptions) {
    this.options = options
  }

  /** Renders the raid after the throttle delay, unless a render is already pending. */
  schedule(raidId: number, delayMs = this.options.delayMs): void {
    if (this.stopped || this.timers.has(raidId)) return
    const timer = setTimeout(() => {
      this.timers.delete(raidId)
      this.exclusive(raidId, () => this.options.render(raidId)).catch((err: unknown) => this.options.onError(raidId, err))
    }, delayMs)
    this.timers.set(raidId, timer)
  }

  /**
   * Runs task once the raid's current work is done. A pending scheduled render is dropped: the
   * task is expected to leave the message up to date. Errors go to the caller.
   */
  exclusive<T>(raidId: number, task: () => Promise<T>): Promise<T> {
    this.cancel(raidId)
    const previous = this.chains.get(raidId) ?? Promise.resolve()
    const result = previous.then(task)
    const settled = result.then(noop, noop)
    this.chains.set(raidId, settled)
    void settled.then(() => {
      if (this.chains.get(raidId) === settled) this.chains.delete(raidId)
    })
    return result
  }

  /** Drops a pending scheduled render. */
  cancel(raidId: number): void {
    const timer = this.timers.get(raidId)
    if (timer) clearTimeout(timer)
    this.timers.delete(raidId)
  }

  /** Runs the pending renders now and waits for all work in progress. */
  async flush(): Promise<void> {
    const pending = [...this.timers.keys()]
    for (const raidId of pending) this.cancel(raidId)
    const runs = pending.map((raidId) =>
      this.exclusive(raidId, () => this.options.render(raidId)).catch((err: unknown) => this.options.onError(raidId, err)),
    )
    await Promise.all([...runs, ...this.chains.values()])
  }

  /** Refuses new scheduled renders and drops the pending ones (flush first to keep them). */
  stop(): void {
    this.stopped = true
    for (const raidId of [...this.timers.keys()]) this.cancel(raidId)
  }

  /** Raids with a render waiting for its timer. */
  get pendingCount(): number {
    return this.timers.size
  }
}
