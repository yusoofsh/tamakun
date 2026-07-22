import type { DryRunBatchResult, DryRunResult, DryRunSample } from "./dry-run"
declare const WebSocketPair: { new (): { 0: WebSocket; 1: WebSocket } }

type DurableObjectStateLike = {
  storage: {
    get<T>(key: string): Promise<T | undefined>
    put<T>(key: string, value: T): Promise<void>
    setAlarm?(scheduledTime: number | Date): Promise<void>
    deleteAll?(): Promise<void>
  }
  acceptWebSocket(socket: WebSocket): void
  getWebSockets(): WebSocket[]
}

export type DryRunJobStatus = "queued" | "running" | "complete" | "failed"
export type DryRunBatchStatus = "queued" | "running" | "complete" | "failed"

export type DryRunJobState = {
  jobId: string
  status: DryRunJobStatus
  totalBatches: number
  completedBatches: number
  processed: number
  personalized: number
  startedAt: number
  completedAt?: number
  error?: { code: string; message: string }
  result?: DryRunResult
  samples: Record<number, DryRunSample>
  batchStates?: Record<number, DryRunBatchStatus>
  batchResults: Record<number, Pick<DryRunBatchResult, "start" | "end" | "processed" | "personalized" | "checksum">>
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
}

function aggregateChecksum(batchResults: DryRunJobState["batchResults"]): string {
  const encoder = new TextEncoder()
  let hash = 0x811c9dc5
  for (const [batchIndex, batch] of Object.entries(batchResults).sort(([a], [b]) => Number(a) - Number(b))) {
    const record = `${batchIndex}\n${batch.start}\n${batch.end}\n${batch.checksum}\n`
    for (const byte of encoder.encode(record)) {
      hash ^= byte
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
  }
  return `fnv1a32-batches-${hash.toString(16).padStart(8, "0")}`
}

function snapshot(state: DryRunJobState): DryRunJobState {
  return { ...state, batchStates: state.batchStates ? { ...state.batchStates } : undefined, batchResults: { ...state.batchResults } }
}

export class DryRunJob {
  private readonly state: DurableObjectStateLike

  constructor(state: DurableObjectStateLike) {
    this.state = state
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const current = await this.state.storage.get<DryRunJobState>("state")

    if (url.pathname === "/state" && request.method === "GET") {
      return current ? json(snapshot(current)) : json({ ok: false, error: { code: "JOB_NOT_FOUND", message: "Dry-run job was not found." } }, 404)
    }

    if (url.pathname === "/events" && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ ok: false, error: { code: "UPGRADE_REQUIRED", message: "Use a WebSocket connection for realtime events." } }, 426)
      const pair = new WebSocketPair()
      this.state.acceptWebSocket(pair[1])
      if (current) pair[1].send(JSON.stringify({ type: "snapshot", state: snapshot(current) }))
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: WebSocket })
    }

    if (url.pathname === "/init" && request.method === "POST") {
      const next = (await request.json()) as DryRunJobState
      await this.state.storage.put("state", next)
      if (this.state.storage.setAlarm) await this.state.storage.setAlarm(Date.now() + 60 * 60 * 1_000)
      this.broadcast(next)
      return json(snapshot(next), 201)
    }

    if (url.pathname === "/start" && request.method === "POST") {
      if (!current) return json({ ok: false, error: { code: "JOB_NOT_FOUND", message: "Dry-run job was not found." } }, 404)
      const body = (await request.json()) as { batchIndex: number }
      const states = { ...(current.batchStates ?? {}) }
      if (states[body.batchIndex] === "complete") return json(snapshot(current))
      states[body.batchIndex] = "running"
      const next = { ...current, status: "running" as const, batchStates: states }
      await this.state.storage.put("state", next)
      this.broadcast(next)
      return json(snapshot(next))
    }

    if (url.pathname === "/batch" && request.method === "POST") {
      if (!current) return json({ ok: false, error: { code: "JOB_NOT_FOUND", message: "Dry-run job was not found." } }, 404)
      const batch = (await request.json()) as DryRunBatchResult
      if (current.batchResults[batch.batchIndex]) return json(snapshot(current))
      const next: DryRunJobState = {
        ...current,
        status: "running",
        completedBatches: current.completedBatches + 1,
        processed: current.processed + batch.processed,
        personalized: current.personalized + batch.personalized,
        batchResults: {
          ...current.batchResults,
          [batch.batchIndex]: {
            start: batch.start,
            end: batch.end,
            processed: batch.processed,
            personalized: batch.personalized,
            checksum: batch.checksum,
          },
        },
        batchStates: { ...(current.batchStates ?? {}), [batch.batchIndex]: "complete" },
        samples: {
          ...current.samples,
          ...Object.fromEntries(batch.samples.map((sample) => [sample.index, sample])),
        },
      }
      if (next.completedBatches >= next.totalBatches) {
        const completedAt = Date.now()
        const elapsedMs = Math.max(0, completedAt - next.startedAt)
        const samples = [next.samples[1], next.samples[500_000], next.samples[1_000_000]].filter(Boolean)
        next.status = "complete"
        next.completedAt = completedAt
        next.result = {
          processed: next.processed,
          personalized: next.personalized,
          elapsedMs,
          recipientsPerSecond: elapsedMs === 0 ? next.processed : Math.round((next.processed / elapsedMs) * 1_000),
          checksum: aggregateChecksum(next.batchResults),
          samples: samples as [DryRunSample, DryRunSample, DryRunSample],
        }
        if (this.state.storage.setAlarm) await this.state.storage.setAlarm(completedAt + 60 * 60 * 1_000)
      }
      await this.state.storage.put("state", next)
      this.broadcast(next)
      return json(snapshot(next))
    }

    return json({ ok: false, error: { code: "NOT_FOUND", message: "Coordinator route was not found." } }, 404)
  }

  async alarm(): Promise<void> {
    if (this.state.storage.deleteAll) await this.state.storage.deleteAll()
  }

  private broadcast(state: DryRunJobState): void {
    const message = JSON.stringify({ type: "progress", state: snapshot(state) })
    for (const socket of this.state.getWebSockets()) {
      try {
        socket.send(message)
      } catch {
        socket.close(1011, "Progress stream unavailable")
      }
    }
  }
}
