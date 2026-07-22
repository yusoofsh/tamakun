import { runDryRun, validateDryRunInput, type DryRunInput } from "./dry-run"

const PREFIX = "/bulksendmail"

type JsonError = {
  ok: false
  error: { code: string; message: string; fields?: Record<string, string> }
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

async function handleDryRun(request: Request): Promise<Response> {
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
    return json(runDryRun(input as DryRunInput))
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "The dry run could not be completed.")
  }
}

async function handleTestEmail(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "Use POST for this endpoint.")
  }
  return errorResponse(503, "EMAIL_NOT_CONFIGURED", "Test email is not configured yet.")
}

async function serveAsset(request: Request, env: unknown, stripPrefix = true): Promise<Response> {
  const assets = (env as { ASSETS?: { fetch: (request: Request) => Promise<Response> } }).ASSETS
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
  async fetch(request: Request, env: unknown, _ctx?: unknown): Promise<Response> {
    void _ctx
    const url = new URL(request.url)

    if (url.pathname === "/" || url.pathname === PREFIX) {
      return new Response(null, { status: 302, headers: { location: `${PREFIX}/` } })
    }

    if (!url.pathname.startsWith(`${PREFIX}/`)) {
      if (isViteDevModule(url.pathname)) return serveAsset(request, env, false)
      return new Response("Not Found", { status: 404 })
    }

    if (url.pathname === `${PREFIX}/api/dry-run`) return handleDryRun(request)
    if (url.pathname === `${PREFIX}/api/test-email`) return handleTestEmail(request)
    return serveAsset(request, env)
  },
}

export default worker
