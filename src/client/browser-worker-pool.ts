import type { DryRunBatchInput, DryRunBatchResult } from "../worker/dry-run"

type BatchRange = Pick<DryRunBatchInput, "batchIndex" | "start" | "end">
type ApiError = { code: string; message: string }
type BatchState = "running" | "complete" | "failed"
type DryRunWorker = Pick<Worker, "onmessage" | "onerror" | "postMessage" | "terminate">

const DEFAULT_BROWSER_WORKERS = 4
const MAX_BROWSER_WORKERS = 8

export function getBrowserWorkerCount(totalBatches: number, hardwareConcurrency?: number): number {
  const availableCores = hardwareConcurrency ?? (typeof navigator === "undefined" ? undefined : navigator.hardwareConcurrency)
  const desired = typeof availableCores === "number" && Number.isFinite(availableCores)
    ? Math.max(1, Math.floor(availableCores) - 1)
    : DEFAULT_BROWSER_WORKERS

  return Math.max(1, Math.min(totalBatches, desired, MAX_BROWSER_WORKERS))
}

type RunBrowserBatchPoolOptions = {
  ranges: BatchRange[]
  subject: string
  body: string
  hardwareConcurrency?: number
  onBatchStateChange: (range: BatchRange, state: BatchState, result?: DryRunBatchResult) => void
  createWorker?: () => DryRunWorker
}

function createBrowserWorker(): DryRunWorker {
  return new Worker(new URL("./dry-run-worker.ts", import.meta.url), { type: "module" })
}

export function runBrowserBatchPool({ ranges, subject, body, hardwareConcurrency, onBatchStateChange, createWorker = createBrowserWorker }: RunBrowserBatchPoolOptions): Promise<DryRunBatchResult[]> {
  if (ranges.length === 0) return Promise.resolve([])

  return new Promise((resolve, reject) => {
    const workers = new Set<DryRunWorker>()
    const results: DryRunBatchResult[] = []
    let nextRangeIndex = 0
    let settled = false

    const terminateWorkers = () => workers.forEach((worker) => worker.terminate())
    const fail = (range: BatchRange, error: ApiError) => {
      if (settled) return
      settled = true
      onBatchStateChange(range, "failed")
      terminateWorkers()
      reject(error)
    }

    const dispatch = (worker: DryRunWorker) => {
      if (settled) return
      const range = ranges[nextRangeIndex]
      nextRangeIndex += 1

      if (!range) return

      onBatchStateChange(range, "running")
      worker.onmessage = (event: MessageEvent<{ ok: true; result: DryRunBatchResult } | { ok: false; error: ApiError }>) => {
        if (settled) return
        if (!event.data.ok) {
          fail(range, event.data.error)
          return
        }

        results.push(event.data.result)
        onBatchStateChange(range, "complete", event.data.result)
        if (results.length === ranges.length) {
          settled = true
          terminateWorkers()
          resolve(results)
          return
        }
        dispatch(worker)
      }
      worker.onerror = () => fail(range, { code: "BROWSER_WORKER_FAILED", message: "A browser batch worker failed." })
      try {
        worker.postMessage({ type: "run", input: { subject, body, ...range } })
      } catch {
        fail(range, { code: "BROWSER_WORKER_FAILED", message: "A browser batch worker could not receive its batch." })
      }
    }

    try {
      const workerCount = getBrowserWorkerCount(ranges.length, hardwareConcurrency)
      for (let index = 0; index < workerCount; index += 1) {
        if (settled) break
        const worker = createWorker()
        workers.add(worker)
        dispatch(worker)
      }
    } catch {
      const range = ranges[Math.min(nextRangeIndex, ranges.length - 1)]
      fail(range, { code: "BROWSER_WORKER_FAILED", message: "A browser batch worker failed to start." })
    }
  })
}
