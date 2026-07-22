# Bulk Send Mail

Minimal dry-run MVP for `tamakun.yusoofsh.id/bulksendmail`. The React/Vite UI calls one Cloudflare Worker that personalizes exactly 1,000,000 deterministic synthetic recipients, retains only three samples, and returns an incremental FNV-1a checksum. It never sends or stores a campaign.

## Local development

```bash
npm install
npm run dev
```

The Worker API is available at `/bulksendmail/api/dry-run`; `POST /bulksendmail/api/test-email` intentionally returns `503 EMAIL_NOT_CONFIGURED`.

## Verification

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npx wrangler types --check
npx wrangler deploy --dry-run
```

Deployment and email configuration require explicit approval and are not part of this MVP change.
