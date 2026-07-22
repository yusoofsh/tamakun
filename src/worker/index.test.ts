import { describe, expect, it } from "vitest"
import worker from "./index"

function asyncEnv(batchWorkers?: string, processingMode?: string) {
  const messages: unknown[] = []
  let state: unknown
  const coordinator = {
    fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) state = JSON.parse(String(init.body))
      return new Response(JSON.stringify(state), { status: 201 })
    },
  }
  return {
    messages,
    env: {
      BATCH_QUEUE: { sendBatch: async (batch: Iterable<unknown>) => messages.push(...batch) },
      DRY_RUN_JOBS: { idFromName: (id: string) => id, get: () => coordinator },
      ...(batchWorkers ? { BATCH_WORKERS: batchWorkers } : {}),
      ...(processingMode ? { PROCESSING_MODE: processingMode } : {}),
    } as never,
  }
}

async function post(path: string, body: unknown, env = {} as never) {
  return worker.fetch(
    new Request(`https://example.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
    {},
  )
}

describe("Worker API", () => {
  it("returns a complete dry-run proof", async () => {
    const { env, messages } = asyncEnv()
    const response = await post("/bulksendmail/api/dry-run", {
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
    }, env)
    const body = await response.json()

    expect(response.status).toBe(202)
    expect(body).toMatchObject({ status: "queued", totalBatches: 20, batchSize: 50_000 })
    expect(messages).toHaveLength(20)
  })

  it("fans out the configured number of worker batches", async () => {
    const { env, messages } = asyncEnv("4")
    const response = await post("/bulksendmail/api/dry-run", { subject: "Hello {{name}}", body: "Hi {{name}}" }, env)
    const body = await response.json()

    expect(response.status).toBe(202)
    expect(body).toMatchObject({ totalBatches: 4, batchSize: 250_000 })
    expect(messages).toHaveLength(4)
    expect((messages[0] as { body: { start: number; end: number } }).body).toMatchObject({ start: 1, end: 250_000 })
    expect((messages[3] as { body: { start: number; end: number } }).body).toMatchObject({ start: 750_001, end: 1_000_000 })
  })

  it("returns a browser job without requiring paid queue bindings", async () => {
    const { env, messages } = asyncEnv("4", "browser")
    const response = await post("/bulksendmail/api/dry-run", { subject: "Hello {{name}}", body: "Hi {{name}}" }, env)
    const body = await response.json()

    expect(response.status).toBe(202)
    expect(body).toMatchObject({ mode: "browser", totalBatches: 4, batchSize: 250_000 })
    expect(messages).toHaveLength(0)
  })

  it("returns the documented validation error shape", async () => {
    const response = await post("/bulksendmail/api/dry-run", { subject: "", body: "No placeholder" })
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body).toEqual({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Please correct the highlighted fields.",
        fields: {
          subject: "Subject must be between 1 and 200 characters.",
          body: "Body must contain the exact {{name}} placeholder.",
        },
      },
    })
  })

  it("keeps test email disabled until configuration exists", async () => {
    const response = await post("/bulksendmail/api/test-email", {})
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body).toEqual({
      ok: false,
      error: { code: "EMAIL_NOT_CONFIGURED", message: "Test email is not configured yet." },
    })
  })

  it("redirects the bare host and rejects unrelated paths", async () => {
    const root = await worker.fetch(new Request("https://example.test/"), {}, {})
    const unknown = await worker.fetch(new Request("https://example.test/nope"), {}, {})

    expect(root.status).toBe(302)
    expect(root.headers.get("location")).toBe("/bulksendmail/")
    expect(unknown.status).toBe(404)
  })

  it("passes Vite development modules through without widening production routes", async () => {
    const requests: string[] = []
    const devEnv = {
      ASSETS: {
        fetch: async (request: Request) => {
          requests.push(new URL(request.url).pathname)
          return new Response("dev module", { status: 200 })
        },
      },
    }

    const moduleResponse = await worker.fetch(new Request("https://example.test/src/main.tsx"), devEnv, {})
    const unrelatedResponse = await worker.fetch(new Request("https://example.test/private"), devEnv, {})

    expect(moduleResponse.status).toBe(200)
    expect(requests).toEqual(["/src/main.tsx"])
    expect(unrelatedResponse.status).toBe(404)
  })
})
