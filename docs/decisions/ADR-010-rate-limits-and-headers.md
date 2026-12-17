# ADR-010: Rate limits and security headers

Status: accepted (2026-12-18)

## Sign-in lockout
- Only **failed** attempts count. Unknown emails count exactly like wrong passwords, so the response never reveals which accounts exist.
- Two counters over 15 minutes: 5 failures per (client address + account), and 20 failures per account from anywhere. The first stops a guesser; the second stops one that rotates addresses. A success clears the address counter.
- Trade-off: a per-account lock lets an attacker nuisance-lock a victim, which is why the per-account cap is higher and the primary key includes the address. The real owner on another address is never blocked by one attacker address.
- The answer is `429 RATE_LIMITED` with a `Retry-After` header.

## Public certificate check
`/verify/:code` is unauthenticated. It is limited to 60 requests per minute per address, so guessing 12-character codes is impractical.

## Client address
The web app forwards `/api/v1` to the API, so the API trusts one proxy hop (`trust proxy 1`) and reads the client address from `X-Forwarded-For`. Someone calling the API directly can forge that header; the per-account cap still bounds them. Verified through the proxy on port 3100.

## Limits of this design
Counters live in memory in each API process. With several API instances the effective limit is multiplied by the number of instances. A shared store (Redis is already running) is the next step; the limiter is one small class behind an injectable service, so swapping it does not touch callers.

## Headers
- API: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Cache-Control: no-store` (responses hold personal data, PDFs and CSVs), no `X-Powered-By`.
- Web: nosniff, frame deny (header and `frame-ancestors`), strict referrer policy, a restrictive `Permissions-Policy`, `base-uri`/`form-action`/`object-src` limits, no `X-Powered-By`.
- Not done: a script/style CSP (needs per-request nonces with Next.js) and HSTS (belongs on the TLS terminator once deployed).
