import { describe, expect, it } from "vitest"
import worker from "./index"

const env = {} as never

async function post(path: string, body: unknown) {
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
    const response = await post("/bulksendmail/api/dry-run", {
      subject: "Hello {{name}}",
      body: "Hi {{name}}",
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ processed: 1_000_000, personalized: 1_000_000 })
    expect(body.samples).toHaveLength(3)
  }, 15_000)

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
    const root = await worker.fetch(new Request("https://example.test/"), env, {})
    const unknown = await worker.fetch(new Request("https://example.test/nope"), env, {})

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
