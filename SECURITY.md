# Security Policy

GoVia is an academic prototype. It is not deployed as a production payment or transport
service. This policy describes what is implemented, what is intentionally simulated, and
how to report a problem.

---

## Supported versions

Only the current repository state is supported. There are no maintained release branches.

---

## Reporting a vulnerability

Do **not** open a public issue for a suspected vulnerability. Instead:

1. Use the repository's private security advisory feature, or
2. Contact the project author through the course/assessment channel.

Include:

- affected endpoint or component;
- reproduction steps;
- expected and actual behaviour;
- impact assessment;
- whether demonstration data was affected.

There is no bug bounty. Reports are handled on a best-effort basis for the assessment.

---

## Implemented controls

| Control | Implementation |
| --- | --- |
| Password storage | bcrypt with configurable cost |
| Authentication | JWT HS256, issuer and expiry verification |
| Account freshness | User reloaded from PostgreSQL on every authenticated request |
| Authorization | Role checks plus resource ownership checks |
| Admin escalation | Public registration accepts only `RIDER` and `DRIVER` |
| SQL injection | Parameterized queries only |
| Input validation | Shared validator for strings, numbers, enums and coordinates |
| Body size | JSON limit of 100 kB |
| HTTP hardening | Helmet, explicit CORS allow-list |
| Rate limiting | Redis fixed windows with in-memory fallback |
| Payment callback | HMAC-SHA256 over a canonical string, constant-time comparison |
| Webhook replay | Unique `(payment_id, payload_hash)` inbox |
| Payment amount | Taken from the server-side ride estimate, checked against the callback |
| Secrets | `.env` ignored; `.env.example` contains placeholders only |
| Logging | Structured logs without passwords or tokens |

---

## Known demonstration-only weaknesses

These are accepted for the assessment and must be changed before any real deployment:

1. **Simulated payments.** No real gateway, no PCI scope, no card data.
2. **Token storage.** The browser stores the JWT in `sessionStorage`, which is readable by
   JavaScript. Production should use short-lived access tokens with httpOnly, Secure,
   SameSite cookies and CSRF protection.
3. **Shared demo password.** Seeded accounts use a known local password. They must never
   exist in a real environment.
4. **No email verification or password reset.**
5. **No account lockout beyond rate limiting.**
6. **In-process metrics and worker.** No tamper-resistant audit export.
7. **No WAF, DDoS protection or TLS termination in the local stack.** Nginx provides a
   production-style reverse proxy but local traffic is HTTP.
8. **Lab endpoints.** Mutating demos are disabled outside `DEMO_MODE` and non-production,
   but the check is configuration-based.

---

## Deployment checklist

Before exposing the system anywhere:

- [ ] Generate unique `JWT_SECRET` and `PAYMENT_WEBHOOK_SECRET`.
- [ ] Set a strong database password; do not use the local default.
- [ ] Set `NODE_ENV=production` and `DEMO_MODE=false`.
- [ ] Remove or disable seeded demo accounts.
- [ ] Terminate TLS and enable HSTS at the proxy.
- [ ] Restrict CORS to the real frontend origin.
- [ ] Add centralized logging and alerting.
- [ ] Replace the simulated payment provider.
- [ ] Review token storage and session lifetime.
- [ ] Run the test suite and a dependency audit.

---

## Out of scope

- Vulnerabilities in third-party dependencies (report upstream; update here).
- Attacks requiring physical access to the development machine.
- Denial of service against a local demonstration instance.
- Issues that rely on the known demo password or demo-only endpoints.
