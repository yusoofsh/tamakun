import { describe, expect, it } from "vitest"
import { BATCH_COUNT, BATCH_SIZE, runDryRunBatch } from "./dry-run"
import { DryRunJob, type DryRunJobState } from "./job-coordinator"

class MemoryStorage {
  private values = new Map<string, unknown>()

  async get<T>(key: string) {
    return this.values.get(key) as T | undefined
  }

  async put<T>(key: string, value: T) {
    this.values.set(key, value)
  }
}

describe("DryRunJob", () => {
  it("aggregates every batch and exposes a complete proof", async () => {
    const state = { storage: new MemoryStorage(), acceptWebSocket: () => undefined, getWebSockets: () => [] }
    const coordinator = new DryRunJob(state as never)
    const initial: DryRunJobState = {
      jobId: "job-1",
      status: "queued",
      totalBatches: BATCH_COUNT,
      completedBatches: 0,
      processed: 0,
      personalized: 0,
      startedAt: Date.now(),
      samples: {},
      batchResults: {},
    }

    await coordinator.fetch(new Request("https://job/init", { method: "POST", body: JSON.stringify(initial) }))
    await coordinator.fetch(new Request("https://job/start", { method: "POST", body: JSON.stringify({ batchIndex: 0 }) }))
    const runningResponse = await coordinator.fetch(new Request("https://job/state"))
    expect((await runningResponse.json() as DryRunJobState).batchStates?.[0]).toBe("running")
    for (let batchIndex = 0; batchIndex < BATCH_COUNT; batchIndex += 1) {
      const start = batchIndex * BATCH_SIZE + 1
      const batch = runDryRunBatch({ batchIndex, subject: "Hello {{name}}", body: "Hi {{name}}", start, end: start + BATCH_SIZE - 1 })
      await coordinator.fetch(new Request("https://job/batch", { method: "POST", body: JSON.stringify(batch) }))
    }

    const response = await coordinator.fetch(new Request("https://job/state"))
    const result = (await response.json()) as DryRunJobState
    expect(result.status).toBe("complete")
    expect(result.completedBatches).toBe(BATCH_COUNT)
    expect(result.processed).toBe(1_000_000)
    expect(result.result?.samples.map((sample) => sample.index)).toEqual([1, 500_000, 1_000_000])
    expect(result.result?.checksum).toMatch(/^fnv1a32-batches-[0-9a-f]{8}$/)
    expect(result.batchStates?.[0]).toBe("complete")
  }, 15_000)

  it("ignores a duplicate batch delivery", async () => {
    const state = { storage: new MemoryStorage(), acceptWebSocket: () => undefined, getWebSockets: () => [] }
    const coordinator = new DryRunJob(state as never)
    const initial: DryRunJobState = {
      jobId: "job-2",
      status: "queued",
      totalBatches: 1,
      completedBatches: 0,
      processed: 0,
      personalized: 0,
      startedAt: Date.now(),
      samples: {},
      batchResults: {},
    }
    const batch = runDryRunBatch({ batchIndex: 0, subject: "Hello {{name}}", body: "Hi {{name}}", start: 1, end: 1 })
    await coordinator.fetch(new Request("https://job/init", { method: "POST", body: JSON.stringify(initial) }))
    await coordinator.fetch(new Request("https://job/batch", { method: "POST", body: JSON.stringify(batch) }))
    await coordinator.fetch(new Request("https://job/batch", { method: "POST", body: JSON.stringify(batch) }))

    const response = await coordinator.fetch(new Request("https://job/state"))
    const result = (await response.json()) as DryRunJobState
    expect(result.completedBatches).toBe(1)
    expect(result.processed).toBe(1)
  })
})
