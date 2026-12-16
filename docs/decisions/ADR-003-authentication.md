# ADR-003: Server-side sessions in HTTP-only cookies

Status: Accepted

## Context
A browser-based internal tool with five roles. Tokens in localStorage are readable by any XSS payload.

## Alternatives
- JWT in localStorage
- JWT in HTTP-only cookie
- Server-side session id in HTTP-only cookie (session stored in the database/Redis)

## Trade-offs
- localStorage JWT: easy, but exposed to XSS and hard to revoke.
- Cookie JWT: safer storage, still hard to revoke before expiry.
- Server-side session: instantly revocable (deactivating a user logs them out), simple mental model; needs a session store.

## Decision
Server-side sessions in an HTTP-only, Secure, SameSite cookie, with CSRF protection. Passwords hashed with Argon2id.
