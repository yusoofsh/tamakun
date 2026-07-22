import { describe, expect, it } from "vitest"
import { RECIPIENT_COUNT, createBatchRanges, resolveBatchWorkers, runDryRun, validateDryRunInput } from "./dry-run"

describe("dry-run validation", () => {
  it("requires the name placeholder in the body", () => {
    expect(validateDryRunInput({ subject: "Hello", body: "Welcome" })).toEqual({
      ok: false,
      fields: { body: "Body must contain the exact {{name}} placeholder." },
    })
  })

  it("accepts the configured limits", () => {
    expect(
      validateDryRunInput({
        subject: "A",
        body: "{{name}}",
      }),
    ).toEqual({ ok: true })
  })
})

describe("runDryRun", () => {
  it("creates balanced ranges for a configurable worker count", () => {
    const ranges = createBatchRanges(4)
    expect(ranges).toHaveLength(4)
    expect(ranges[0]).toMatchObject({ batchIndex: 0, start: 1, end: 250_000 })
    expect(ranges[3]).toMatchObject({ batchIndex: 3, start: 750_001, end: RECIPIENT_COUNT })
    expect(ranges.reduce((total, range) => total + range.end - range.start + 1, 0)).toBe(RECIPIENT_COUNT)
    expect(ranges.every((range, index) => index === 0 ? range.start === 1 : range.start === ranges[index - 1].end + 1)).toBe(true)
    expect(ranges.at(-1)?.end).toBe(RECIPIENT_COUNT)
    expect(resolveBatchWorkers("0")).toBe(20)
    expect(resolveBatchWorkers("4")).toBe(4)
  })

  it("personalizes deterministic recipients and returns the three samples", () => {
    const result = runDryRun({ subject: "Hello {{name}}", body: "Hi {{name}}" })

    expect(result.processed).toBe(1_000_000)
    expect(result.personalized).toBe(1_000_000)
    expect(result.samples).toEqual([
      {
        index: 1,
        name: "Customer 000001",
        email: "customer-000001@example.invalid",
        subject: "Hello Customer 000001",
        body: "Hi Customer 000001",
      },
      expect.objectContaining({ index: 500_000, name: "Customer 500000" }),
      expect.objectContaining({ index: 1_000_000, name: "Customer 1000000" }),
    ])
    expect(result.checksum).toMatch(/^fnv1a32-[0-9a-f]{8}$/)
  })

  it("keeps checksum stable and changes it when content changes", () => {
    const input = { subject: "Hello {{name}}", body: "Hi {{name}}" }
    const first = runDryRun(input)
    const second = runDryRun(input)
    const changed = runDryRun({ ...input, body: "Goodbye {{name}}" })

    expect(first.checksum).toBe(second.checksum)
    expect(changed.checksum).not.toBe(first.checksum)
  }, 15_000)
})
