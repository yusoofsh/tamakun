import { RECIPIENT_COUNT, createBatchRanges, resolveBatchWorkers, runDryRunBatch, validateDryRunInput, type DryRunBatchInput, type DryRunInput } from "./dry-run"
import { DryRunJob, type DryRunJobState } from "./job-coordinator"

const PREFIX = "/bulksendmail"

type JsonError = {
  ok: false
  error: { code: string; message: string; fields?: Record<string, string> }
}

type BatchMessage = DryRunBatchInput & { jobId: string }
type QueueLike<T> = { sendBatch(messages: Iterable<{ body: T; contentType?: "json" }>): Promise<unknown> }
type DurableObjectStubLike = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }
type DurableObjectNamespaceLike = { idFromName(name: string): string; get(id: string): DurableObjectStubLike }
type MessageBatchLike<T> = { messages: ReadonlyArray<{ body: T; ack(): void; retry(options?: { delaySeconds?: number }): void }>; retryAll(options?: { delaySeconds?: number }): void }
type RuntimeEnv = {
  ASSETS?: { fetch: (request: Request) => Promise<Response> }
  BATCH_QUEUE?: QueueLike<BatchMessage>
  DRY_RUN_JOBS?: DurableObjectNamespaceLike
  BATCH_WORKERS?: string
  PROCESSING_MODE?: string
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
}

function errorResponse(status: number, code: string, message: string, fields?: Record<string, string>): Response {
  const error: JsonError = { ok: false, error: { code, message, ...(fields ? { fields } : {}) } }
  return json(error, status)
}

function jobUrls(request: Request, jobId: string) {
  const origin = new URL(request.url).origin
  return {
    statusUrl: `${origin}${PREFIX}/api/dry-run/${jobId}`,
    eventsUrl: `${origin}${PREFIX}/api/dry-run/${jobId}/events`,
  }
}

async function handleDryRun(request: Request, env: RuntimeEnv): Promise<Response> {
  if (request.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "Use POST for this endpoint.")
  }

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Request body must be valid JSON.")
  }

  const validation = validateDryRunInput(input)
  if (!validation.ok) {
    return errorResponse(400, "VALIDATION_ERROR", "Please correct the highlighted fields.", validation.fields)
  }

  try {
    const jobId = crypto.randomUUID()
    const batchWorkers = resolveBatchWorkers(env.BATCH_WORKERS)
    const ranges = createBatchRanges(batchWorkers)
    const urls = jobUrls(request, jobId)
    if (env.PROCESSING_MODE === "browser") {
      return json({ jobId, mode: "browser", status: "queued", totalBatches: ranges.length, batchSize: Math.ceil(RECIPIENT_COUNT / ranges.length), ...urls }, 202)
    }
    if (!env.BATCH_QUEUE || !env.DRY_RUN_JOBS) {
      return errorResponse(503, "ASYNC_NOT_CONFIGURED", "Batch processing is not configured yet.")
    }
    const coordinator = env.DRY_RUN_JOBS.get(env.DRY_RUN_JOBS.idFromName(jobId))
    const state: DryRunJobState = {
      jobId,
      status: "queued",
      totalBatches: ranges.length,
      completedBatches: 0,
      processed: 0,
      personalized: 0,
      startedAt: Date.now(),
      samples: {},
      batchStates: Object.fromEntries(ranges.map(({ batchIndex }) => [batchIndex, "queued"])),
      batchResults: {},
    }
    await coordinator.fetch("https://job/init", { method: "POST", body: JSON.stringify(state), headers: { "content-type": "application/json" } })

    const value = input as DryRunInput
    await env.BATCH_QUEUE.sendBatch(
      ranges.map(({ batchIndex, start, end }) => {
        return {
          body: { jobId, subject: value.subject, body: value.body, batchIndex, start, end },
          contentType: "json" as const,
        }
      }),
    )

    return json({ jobId, status: state.status, totalBatches: state.totalBatches, batchSize: Math.ceil(RECIPIENT_COUNT / ranges.length), ...urls }, 202)
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "The dry run could not be completed.")
  }
}

async function handleJobStatus(request: Request, env: RuntimeEnv, jobId: string, events: boolean): Promise<Response> {
  if (!env.DRY_RUN_JOBS) return errorResponse(503, "ASYNC_NOT_CONFIGURED", "Batch processing is not configured yet.")
  const coordinator = env.DRY_RUN_JOBS.get(env.DRY_RUN_JOBS.idFromName(jobId))
  return coordinator.fetch(new Request(`https://job/${events ? "events" : "state"}`, request))
}

async function handleTestEmail(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "Use POST for this endpoint.")
  }
  return errorResponse(503, "EMAIL_NOT_CONFIGURED", "Test email is not configured yet.")
}

async function serveAsset(request: Request, env: unknown, stripPrefix = true): Promise<Response> {
  const assets = (env as RuntimeEnv).ASSETS
  if (!assets) return new Response("Not Found", { status: 404 })

  const sourceUrl = new URL(request.url)
  const assetPath = (stripPrefix ? sourceUrl.pathname.slice(PREFIX.length) : sourceUrl.pathname) || "/"
  const assetUrl = new URL(assetPath, sourceUrl)
  return assets.fetch(new Request(assetUrl, request))
}

function isViteDevModule(pathname: string): boolean {
  return pathname.startsWith("/@") || pathname.startsWith("/src/") || pathname.startsWith("/node_modules/") || pathname === "/vite.svg"
}

const worker = {
  async fetch(request: Request, env: RuntimeEnv, _ctx?: unknown): Promise<Response> {
    void _ctx
    const url = new URL(request.url)

    if (url.pathname === "/" || url.pathname === PREFIX) {
      return new Response(null, { status: 302, headers: { location: `${PREFIX}/` } })
    }

    if (!url.pathname.startsWith(`${PREFIX}/`)) {
      if (isViteDevModule(url.pathname)) return serveAsset(request, env, false)
      return new Response("Not Found", { status: 404 })
    }

    if (url.pathname === `${PREFIX}/api/dry-run`) return handleDryRun(request, env)
    const jobMatch = url.pathname.match(new RegExp(`^${PREFIX}/api/dry-run/([^/]+)(/events)?$`))
    if (jobMatch) return handleJobStatus(request, env, jobMatch[1], Boolean(jobMatch[2]))
    if (url.pathname === `${PREFIX}/api/test-email`) return handleTestEmail(request)
    return serveAsset(request, env)
  },

  async queue(batch: MessageBatchLike<BatchMessage>, env: RuntimeEnv): Promise<void> {
    if (!env.DRY_RUN_JOBS) {
      batch.retryAll({ delaySeconds: 5 })
      return
    }
    for (const message of batch.messages) {
      try {
        const coordinator = env.DRY_RUN_JOBS.get(env.DRY_RUN_JOBS.idFromName(message.body.jobId))
        await coordinator.fetch("https://job/start", { method: "POST", body: JSON.stringify({ batchIndex: message.body.batchIndex }), headers: { "content-type": "application/json" } })
        const result = runDryRunBatch(message.body)
        await coordinator.fetch("https://job/batch", { method: "POST", body: JSON.stringify(result), headers: { "content-type": "application/json" } })
        message.ack()
      } catch {
        message.retry({ delaySeconds: 5 })
      }
    }
  },
}

export default worker
export { DryRunJob }
