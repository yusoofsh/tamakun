import { describe, expect, it, vi } from "vitest"
import { getBrowserWorkerCount, runBrowserBatchPool } from "./browser-worker-pool"

describe("getBrowserWorkerCount", () => {
  it("uses a small bounded pool instead of creating one Worker per batch", () => {
    expect(getBrowserWorkerCount(20, 32)).toBe(8)
    expect(getBrowserWorkerCount(20, 2)).toBe(1)
    expect(getBrowserWorkerCount(3, 32)).toBe(3)
  })

  it("uses a conservative default when hardware concurrency is unavailable", () => {
    expect(getBrowserWorkerCount(20, Number.NaN)).toBe(4)
  })
})

describe("runBrowserBatchPool", () => {
  it("reuses a bounded Worker for sequential ranges and preserves each result", async () => {
    type WorkerMessage = { input: { batchIndex: number; start: number; end: number } }
    type FakeWorker = {
      onmessage: ((event: MessageEvent<unknown>) => void) | null
      onerror: (() => void) | null
      messages: WorkerMessage[]
      postMessage: (message: WorkerMessage) => void
      terminate: () => void
    }
    const workers: FakeWorker[] = []
    const terminationSpies: ReturnType<typeof vi.fn>[] = []
    const createWorker = () => {
      const terminate = vi.fn()
      const worker: FakeWorker = {
        onmessage: null,
        onerror: null,
        messages: [],
        postMessage(message) {
          this.messages.push(message)
          queueMicrotask(() => this.onmessage?.({ data: { ok: true, result: { ...message.input, processed: 1, personalized: 1, checksum: "fnv1a32-test", samples: [] } } } as MessageEvent<unknown>))
        },
        terminate: () => terminate(),
      }
      workers.push(worker)
      terminationSpies.push(terminate)
      return worker
    }
    const states: string[] = []

    const results = await runBrowserBatchPool({
      ranges: [
        { batchIndex: 0, start: 1, end: 1 },
        { batchIndex: 1, start: 2, end: 2 },
        { batchIndex: 2, start: 3, end: 3 },
      ],
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
      hardwareConcurrency: 2,
      createWorker,
      onBatchStateChange: (range, state) => states.push(`${range.batchIndex}:${state}`),
    })

    expect(workers).toHaveLength(1)
    expect(workers[0].messages).toHaveLength(3)
    expect(results.map((result) => result.batchIndex)).toEqual([0, 1, 2])
    expect(states).toEqual(["0:running", "0:complete", "1:running", "1:complete", "2:running", "2:complete"])
    expect(terminationSpies[0]).toHaveBeenCalledOnce()
  })

  it("rejects and terminates the pool when reusing a Worker throws during postMessage", async () => {
    let messages = 0
    const terminate = vi.fn()
    const worker = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      onerror: null,
      postMessage(message: { input: { batchIndex: number; start: number; end: number } }) {
        messages += 1
        if (messages === 2) throw new Error("clone failed")
        queueMicrotask(() => this.onmessage?.({ data: { ok: true, result: { ...message.input, processed: 1, personalized: 1, checksum: "fnv1a32-test", samples: [] } } } as MessageEvent<unknown>))
      },
      terminate: () => terminate(),
    }

    await expect(runBrowserBatchPool({
      ranges: [{ batchIndex: 0, start: 1, end: 1 }, { batchIndex: 1, start: 2, end: 2 }],
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
      hardwareConcurrency: 2,
      createWorker: () => worker,
      onBatchStateChange: () => undefined,
    })).rejects.toMatchObject({ code: "BROWSER_WORKER_FAILED" })
    expect(terminate).toHaveBeenCalledOnce()
  })

  it("stops creating Workers after the first synchronous startup post failure", async () => {
    const terminate = vi.fn()
    let created = 0

    await expect(runBrowserBatchPool({
      ranges: [{ batchIndex: 0, start: 1, end: 1 }, { batchIndex: 1, start: 2, end: 2 }, { batchIndex: 2, start: 3, end: 3 }],
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
      hardwareConcurrency: 4,
      createWorker: () => {
        created += 1
        return {
          onmessage: null,
          onerror: null,
          postMessage: () => { throw new Error("clone failed") },
          terminate: () => terminate(),
        } as never
      },
      onBatchStateChange: () => undefined,
    })).rejects.toMatchObject({ code: "BROWSER_WORKER_FAILED" })

    expect(created).toBe(1)
    expect(terminate).toHaveBeenCalledOnce()
  })

  it("cleans up every active Worker when concurrent batches finish out of order and one fails", async () => {
    type TestWorker = {
      onmessage: ((event: MessageEvent<unknown>) => void) | null
      onerror: (() => void) | null
      postMessage: (message: { input: { batchIndex: number; start: number; end: number } }) => void
      terminate: () => void
      messages: Array<{ input: { batchIndex: number; start: number; end: number } }>
    }
    const terminationSpies: ReturnType<typeof vi.fn>[] = []
    const workers: TestWorker[] = Array.from({ length: 2 }, (): TestWorker => {
      const terminate = vi.fn()
      terminationSpies.push(terminate)
      return {
        onmessage: null,
        onerror: null,
        messages: [],
        postMessage(message) { this.messages.push(message) },
        terminate: () => terminate(),
      }
    })
    let nextWorker = 0
    const completion = expect(runBrowserBatchPool({
      ranges: [
        { batchIndex: 0, start: 1, end: 1 },
        { batchIndex: 1, start: 2, end: 2 },
        { batchIndex: 2, start: 3, end: 3 },
      ],
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
      hardwareConcurrency: 3,
      createWorker: () => workers[nextWorker++] as never,
      onBatchStateChange: () => undefined,
    })).rejects.toMatchObject({ code: "BROWSER_WORKER_FAILED" })

    workers[0].onmessage?.({ data: { ok: true, result: { batchIndex: 0, start: 1, end: 1, processed: 1, personalized: 1, checksum: "fnv1a32-test", samples: [] } } } as MessageEvent<unknown>)
    expect(workers[0].messages).toHaveLength(2)
    workers[1].onerror?.()
    await completion

    expect(terminationSpies[0]).toHaveBeenCalledOnce()
    expect(terminationSpies[1]).toHaveBeenCalledOnce()
  })
})
