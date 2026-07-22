import { useMemo, useState } from "react"
import { ArrowRight, CheckCircle2, FlaskConical, Gauge, LockKeyhole, Mail, ShieldCheck } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { DryRunResult } from "./worker/dry-run"

type ApiError = { code: string; message: string; fields?: Record<string, string> }

const initialSubject = "{{name}}, see your whole operation clearly"
const initialBody = `Hi {{name}},

Tamakun brings your customer connection, live operations, and data together in one clear system.

Explore AutoEngage, Madar, and Mulem — three focused tools for moving from signal to action with confidence.

→ See what Tamakun can unlock
tamakun.sa

This is a promotional sample for preview only. No email will be sent.`

function personalize(template: string) {
  return template.replaceAll("{{name}}", "Test Customer")
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

export default function App() {
  const [subject, setSubject] = useState(initialSubject)
  const [body, setBody] = useState(initialBody)
  const [result, setResult] = useState<DryRunResult | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)

  const previewSubject = useMemo(() => personalize(subject), [subject])
  const previewBody = useMemo(() => personalize(body), [body])

  async function handleDryRun() {
    setBusy(true)
    setError(null)
    setResult(null)

    try {
      const response = await fetch("/bulksendmail/api/dry-run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, body }),
      })
      const payload = (await response.json()) as DryRunResult | { ok: false; error: ApiError }
      if (!response.ok || "ok" in payload) {
        setError("error" in payload ? payload.error : { code: "UNKNOWN_ERROR", message: "The dry run failed." })
      } else {
        setResult(payload)
      }
    } catch {
      setError({ code: "NETWORK_ERROR", message: "Could not reach the dry-run Worker. Try again." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Mail aria-hidden="true" className="size-5" />
            </div>
            <div>
              <p className="font-semibold tracking-tight">Bulk Send Mail</p>
              <p className="text-xs text-muted-foreground">Deterministic delivery rehearsal</p>
            </div>
          </div>
          <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            Dry run only
          </Badge>
        </header>

        <section className="flex flex-1 flex-col gap-10 py-12">
          <div className="max-w-4xl">
            <p className="mb-4 text-sm font-medium text-muted-foreground">One million synthetic recipients. Zero sends.</p>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl lg:text-6xl">
              Prove your message before it leaves the building.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground">
              Personalize a deterministic audience in one Worker invocation, then inspect measurable proof without storing a single recipient.
            </p>

            <div className="mt-8 grid max-w-3xl gap-3 sm:grid-cols-3">
              {[
                [FlaskConical, "Synthetic", "No real contacts"],
                [Gauge, "Measurable", "Checksum proof"],
                [LockKeyhole, "Contained", "No campaign history"],
              ].map(([Icon, title, description]) => (
                <div key={title as string} className="rounded-xl border bg-card/70 p-4">
                  <Icon aria-hidden="true" className="mb-3 size-4 text-muted-foreground" />
                  <p className="text-sm font-medium">{title as string}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{description as string}</p>
                </div>
              ))}
            </div>
          </div>

          <form className="flex flex-col gap-6" onSubmit={(event) => { event.preventDefault(); void handleDryRun() }}>
            <div className="grid gap-6 md:grid-cols-2">
              <section aria-labelledby="compose-heading">
                <Card className="h-full border-border/80 shadow-sm">
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle id="compose-heading">Compose</CardTitle>
                    <CardDescription className="mt-1">Use the exact <code className="rounded bg-muted px-1 py-0.5 text-xs">{'{{name}}'}</code> token for personalization.</CardDescription>
                  </div>
                  <Badge variant="outline" className="shrink-0">1,000,000 rows</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-5">
                  <FieldGroup>
                    <Field data-invalid={Boolean(error?.fields?.subject)}>
                      <FieldLabel htmlFor="subject">Subject</FieldLabel>
                      <Input id="subject" value={subject} maxLength={200} onChange={(value) => setSubject(typeof value === "string" ? value : value.currentTarget.value)} aria-invalid={Boolean(error?.fields?.subject)} />
                      {error?.fields?.subject ? <FieldError>{error.fields.subject}</FieldError> : <FieldDescription>1–200 characters</FieldDescription>}
                    </Field>
                    <Field data-invalid={Boolean(error?.fields?.body)}>
                      <FieldLabel htmlFor="body">Body</FieldLabel>
                      <Textarea id="body" value={body} maxLength={5_000} rows={6} onChange={(value) => setBody(typeof value === "string" ? value : value.currentTarget.value)} aria-invalid={Boolean(error?.fields?.body)} />
                      {error?.fields?.body ? <FieldError>{error.fields.body}</FieldError> : <FieldDescription>1–5,000 characters · must include {'{{name}}'}</FieldDescription>}
                    </Field>
                  </FieldGroup>
                </div>
              </CardContent>
                </Card>
              </section>

              <section aria-labelledby="preview-heading">
                <Card className="h-full overflow-hidden border-border/80 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle id="preview-heading">Preview</CardTitle>
                    <CardDescription>Rendered with a neutral example recipient.</CardDescription>
                  </div>
                  <Badge variant="secondary">Test Customer</Badge>
                </div>
              </CardHeader>
                <CardContent>
                  <div className="rounded-xl border bg-muted/30 p-5">
                    <img
                      src="/bulksendmail/tamakun-promo.png"
                      alt="Abstract Tamakun technology campaign visual"
                      className="mb-5 aspect-[16/9] w-full rounded-lg object-cover"
                    />
                    <p className="text-sm font-semibold">{previewSubject || "Your subject"}</p>
                    <Separator className="my-4" />
                    <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{previewBody || "Your message body"}</p>
                  </div>
                </CardContent>
                </Card>
              </section>
            </div>

            <section aria-labelledby="run-heading">
              <Card className="border-border/80 shadow-sm">
                <CardHeader>
                  <CardTitle id="run-heading">Run &amp; result</CardTitle>
                  <CardDescription>Process the complete synthetic audience and inspect the proof returned by the Worker.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <Button type="submit" size="lg" className="flex-1" isDisabled={busy}>
                      {busy ? <Spinner data-icon="inline-start" /> : <FlaskConical data-icon="inline-start" />}
                      {busy ? "Processing 1,000,000 recipients…" : "Run dry run"}
                      {!busy && <ArrowRight data-icon="inline-end" />}
                    </Button>
                    <Button type="button" variant="outline" size="lg" isDisabled aria-label="Email not configured">
                      <LockKeyhole data-icon="inline-start" />
                      Email not configured
                    </Button>
                  </div>

                  {error && !error.fields && (
                    <Alert variant="destructive" role="alert">
                      <AlertTitle>{error.code}</AlertTitle>
                      <AlertDescription>{error.message}</AlertDescription>
                    </Alert>
                  )}

                  {result && (
                    <div aria-live="polite" className="flex flex-col gap-5 rounded-xl border border-primary/20 bg-primary/[0.03] p-5">
                      <div>
                        <div className="flex items-center gap-2">
                          <CheckCircle2 aria-hidden="true" className="size-5 text-primary" />
                          <h3 className="text-base font-semibold">Dry run complete</h3>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">Every synthetic recipient was personalized in this invocation.</p>
                      </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["Processed", formatNumber(result.processed)],
                      ["Personalized", formatNumber(result.personalized)],
                      ["Elapsed", `${result.elapsedMs} ms`],
                      ["Rate", `${formatNumber(result.recipientsPerSecond)}/s`],
                    ].map(([label, value]) => <div key={label} className="rounded-lg border bg-background/80 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums">{value}</p></div>)}
                  </div>
                  <div className="rounded-lg border bg-background/80 p-3"><p className="text-xs text-muted-foreground">Verification checksum</p><code className="mt-1 block break-all text-xs font-medium">{result.checksum}</code></div>
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Samples</p>
                    {result.samples.map((sample) => <div key={sample.index} className="flex flex-col gap-1 rounded-lg border bg-background/80 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"><span className="font-medium">#{formatNumber(sample.index)} · {sample.name}</span><span className="text-muted-foreground">{sample.email}</span></div>)}
                  </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>
          </form>
        </section>

        <footer className="flex flex-col gap-2 border-t pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Cloudflare Worker · no recipient storage · no bulk campaign sending</span>
          <span>tamakun.sa · bulksendmail</span>
        </footer>
      </div>
    </main>
  )
}
