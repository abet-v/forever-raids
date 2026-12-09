import { EventEmitter } from 'node:events'
import type { LiveEvent } from '../shared/types.ts'

/**
 * In-process event bus. Routes and the Discord bot emit after every change; listeners
 * (the SSE stream for browsers, the Discord announcement updater) react.
 */
class Bus {
  private readonly emitter = new EventEmitter()

  constructor() {
    this.emitter.setMaxListeners(1000)
  }

  emit(event: LiveEvent): void {
    this.emitter.emit('event', event)
  }

  on(listener: (event: LiveEvent) => void): () => void {
    this.emitter.on('event', listener)
    return () => this.emitter.off('event', listener)
  }
}

export type { Bus }
export function createBus(): Bus {
  return new Bus()
}
