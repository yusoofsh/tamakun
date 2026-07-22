import { describe, expect, test } from "bun:test"

import {
  buildMessage,
  parseArgs,
  runCampaign,
  type EmailProvider,
  type ProviderResult,
} from "./index.ts"

const baseOptions = {
  recipients: 1,
  concurrency: 1,
  latencyMs: 0,
  failureRate: 0,
  maxRetries: 2,
  dryRun: true as const,
}

function providerFrom(
  send: (recipientId: number, attempt: number) => ProviderResult | Promise<ProviderResult>
): EmailProvider {
  return {
    send: (message, attempt) => Promise.resolve(send(message.recipientId, attempt)),
  }
}

describe("bulk email simulation", () => {
  test("personalizes the message with a synthetic recipient", () => {
    expect(buildMessage(7)).toEqual({
      recipientId: 7,
      to: "customer-7@example.invalid",
      subject: "Customer 7, see your whole operation clearly",
      body: expect.stringContaining("Hello Customer 7,"),
    })
  })

  test("never exceeds configured provider concurrency", async () => {
    let active = 0
    let observedMaximum = 0
    const provider = providerFrom(async () => {
      active += 1
      observedMaximum = Math.max(observedMaximum, active)
      await Bun.sleep(2)
      active -= 1
      return { status: "accepted", messageId: "test" }
    })

    const metrics = await runCampaign(
      { ...baseOptions, recipients: 24, concurrency: 3 },
      provider
    )

    expect(observedMaximum).toBeLessThanOrEqual(3)
    expect(metrics.maxActiveSends).toBeLessThanOrEqual(3)
  })

  test("retries a transient failure and then succeeds", async () => {
    const metrics = await runCampaign(baseOptions, providerFrom((_id, attempt) =>
      attempt === 1
        ? { status: "transient-failure" }
        : { status: "accepted", messageId: "test" }
    ))

    expect(metrics).toMatchObject({ sent: 1, failed: 0, attempts: 2, retries: 1 })
  })

  test("does not retry a permanent failure", async () => {
    let calls = 0
    const metrics = await runCampaign(baseOptions, providerFrom(() => {
      calls += 1
      return { status: "permanent-failure" }
    }))

    expect(calls).toBe(1)
    expect(metrics).toMatchObject({ sent: 0, failed: 1, permanentFailures: 1, attempts: 1, retries: 0 })
  })

  test("stops transient retries at the configured limit", async () => {
    const metrics = await runCampaign(
      { ...baseOptions, maxRetries: 2 },
      providerFrom(() => ({ status: "transient-failure" }))
    )

    expect(metrics).toMatchObject({ failed: 1, retryExhausted: 1, attempts: 3, retries: 2 })
  })

  test("accounts for every recipient with deterministic mock outcomes", async () => {
    const successful = await runCampaign({ ...baseOptions, recipients: 200, concurrency: 8 })
    const options = { ...baseOptions, recipients: 200, concurrency: 8, failureRate: 0.2 }
    const first = await runCampaign(options)
    const second = await runCampaign(options)

    expect(successful).toMatchObject({ processed: 200, sent: 200, failed: 0 })
    expect(first.processed).toBe(200)
    expect(first.sent + first.failed).toBe(200)
    expect({ ...first, elapsedMs: 0, throughputPerSecond: 0 }).toEqual({
      ...second,
      elapsedMs: 0,
      throughputPerSecond: 0,
    })
  })

  test("terminates cleanly with zero recipients", async () => {
    const metrics = await runCampaign({ ...baseOptions, recipients: 0, concurrency: 4 })

    expect(metrics).toMatchObject({ processed: 0, sent: 0, failed: 0, attempts: 0, retries: 0, throughputPerSecond: 0 })
  })

  test("rejects invalid arguments and requires dry-run", () => {
    const invalid = [
      [],
      ["--dry-run", "--recipients", "-1"],
      ["--dry-run", "--concurrency", "0"],
      ["--dry-run", "--latency-ms", "-1"],
      ["--dry-run", "--failure-rate", "1.1"],
      ["--dry-run", "--max-retries", "-1"],
      ["--dry-run", "--unknown"],
    ]

    for (const args of invalid) expect(() => parseArgs(args)).toThrow()
    expect(parseArgs(["--dry-run", "--recipients", "0"]).recipients).toBe(0)
  })
})
