# Architecture

The app is a Vite React SPA mounted at `/bulksendmail/` and deployed with one Cloudflare Worker. The Worker owns API routing and delegates static files to the `ASSETS` binding after stripping the prefix. Requests outside the prefix are 404, while `/` and `/bulksendmail` redirect to the mounted app.

`POST /bulksendmail/api/dry-run` validates a subject/body pair, then runs one loop over exactly 1,000,000 deterministic synthetic recipients. It retains only the three requested samples and an incremental FNV-1a 32-bit checksum; it does not store recipients or send mail. `POST /bulksendmail/api/test-email` is intentionally disabled with a stable 503 error until a separately approved email configuration change.
