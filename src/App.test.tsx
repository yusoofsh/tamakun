// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import App from "./App"

describe("Tamakun UI", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("renders the live preview and keeps email sending disabled", () => {
    render(<App />)

    expect(screen.getByText(/No recipient list is uploaded or stored\./)).toBeInTheDocument()
    expect(screen.getByText(/Hi Noura Al-Salem,/)).toBeInTheDocument()
    expect(screen.getByText(/Hi Noura Al-Salem,[\s\S]*customer connection/)).toBeInTheDocument()
    expect(screen.getByRole("img", { name: /Tamakun technology/i })).toBeInTheDocument()
    expect(screen.getByText("Noura Al-Salem")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /campaign sending disabled/i })).toBeDisabled()
  })

  it("supports keyboard editing and shows a successful proof", async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          processed: 1_000_000,
          personalized: 1_000_000,
          elapsedMs: 1200,
          recipientsPerSecond: 833333,
          checksum: "fnv1a32-4d41f6f0",
          samples: [
            { index: 1, name: "Customer 000001", email: "customer-000001@example.invalid" },
            { index: 500000, name: "Customer 500000", email: "customer-500000@example.invalid" },
            { index: 1000000, name: "Customer 1000000", email: "customer-1000000@example.invalid" },
          ],
        }),
      }),
    )
    render(<App />)

    const subject = screen.getByLabelText("Subject")
    fireEvent.change(subject, { target: { value: "Hello {{name}}" } })
    await waitFor(() => expect(screen.getByText(/Hello Noura Al-Salem/)).toBeInTheDocument())

    await user.click(screen.getByRole("button", { name: /start dry run/i }))
    await waitFor(() => expect(screen.getByText("Dry run complete")).toBeInTheDocument())
    expect(screen.getByRole("status")).toHaveTextContent("Dry run complete. No campaign was sent.")
    expect(screen.getByText("fnv1a32-4d41f6f0")).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith(
      "/bulksendmail/api/dry-run",
      expect.objectContaining({ method: "POST" }),
    )
  })

  it("retrieves asynchronous batch progress until the coordinator completes", async () => {
    const user = userEvent.setup()
    const result = {
      processed: 1_000_000,
      personalized: 1_000_000,
      elapsedMs: 1200,
      recipientsPerSecond: 833333,
      checksum: "fnv1a32-batches-4d41f6f0",
      samples: [
        { index: 1, name: "Customer 000001", email: "customer-000001@example.invalid" },
        { index: 500000, name: "Customer 500000", email: "customer-500000@example.invalid" },
        { index: 1000000, name: "Customer 1000000", email: "customer-1000000@example.invalid" },
      ],
    }
    let resolveCompletion: (value: { ok: boolean; json: () => Promise<unknown> }) => void = () => undefined
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ jobId: "job-1", status: "queued", totalBatches: 20, batchSize: 50000, statusUrl: "/status/job-1", eventsUrl: "/events/job-1" }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "running", totalBatches: 20, completedBatches: 10, processed: 500000, personalized: 500000 }) })
      .mockImplementationOnce(() => new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => { resolveCompletion = resolve }))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("WebSocket", undefined)
    render(<App />)

    await user.click(screen.getByRole("button", { name: /start dry run/i }))
    await waitFor(() => expect(screen.getByText("Batches processing: 10 of 20 batches complete.")).toBeInTheDocument())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    resolveCompletion({ ok: true, json: async () => ({ status: "complete", totalBatches: 20, completedBatches: 20, processed: 1_000_000, personalized: 1_000_000, result }) })
    await waitFor(() => expect(screen.getByText("Dry run complete")).toBeInTheDocument())
    expect(screen.getByText("fnv1a32-batches-4d41f6f0")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/status/job-1")
  })

  it("surfaces API validation failures near the relevant field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Please correct the highlighted fields.",
            fields: { body: "Body must contain the exact {{name}} placeholder." },
          },
        }),
      }),
    )
    render(<App />)
    const user = userEvent.setup()
    await user.clear(screen.getByLabelText("Body"))
    await user.type(screen.getByLabelText("Body"), "No token")
    await user.click(screen.getByRole("button", { name: /start dry run/i }))

    await waitFor(() => expect(screen.getByText("Body must contain the exact {{name}} placeholder.")).toBeInTheDocument())
  })

  it("keeps the detailed architecture behind a closed disclosure", () => {
    render(<App />)
    expect(screen.getByText("Write the message")).toBeInTheDocument()
    const details = screen.getByText("Technical architecture").closest("details")
    expect(details).not.toBeNull()
    expect(details).not.toHaveAttribute("open")
  })
})
