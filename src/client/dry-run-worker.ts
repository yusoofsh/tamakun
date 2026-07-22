import { runDryRunBatch, type DryRunBatchInput, type DryRunBatchResult } from "../worker/dry-run"

type BatchMessage = { type: "run"; input: DryRunBatchInput }

const scope = self as unknown as { onmessage: ((event: MessageEvent<BatchMessage>) => void) | null; postMessage: (value: unknown) => void }

scope.onmessage = (event) => {
  if (event.data.type !== "run") return
  try {
    const result: DryRunBatchResult = runDryRunBatch(event.data.input)
    scope.postMessage({ ok: true, result })
  } catch {
    scope.postMessage({ ok: false, error: { code: "BROWSER_WORKER_FAILED", message: "A browser batch worker failed." } })
  }
}
