# Instructions for coding agents — SAFAQAT

Read `PROJECT_SPEC.md` and `design/approved-home-reference.png` before proposing code. Treat the approved image as the landing-screen visual authority and `PROJECT_SPEC.md` as business-rules authority. Do not improvise unspecified policies.

Work only in the existing repository `safaqateg2026/SAFAQAT`. Keep `main` untouched until explicit user approval. Start from `develop`, create a focused feature branch, and present a proposed change plan before writing. Never merge, deploy, change settings, provision paid resources, or connect services without explicit approval. If write access is denied (403), report it; do not circumvent permissions.

First milestone: responsive, visually faithful Arabic RTL landing page with genuine clickable navigation and installable PWA scaffolding. Keep unimplemented functions labeled demo/coming soon. Provide screenshots and build/test results, compare with the reference, and request approval before promotion.

Maintain separation of UI, business logic, persistence, and deployment configuration. Use strict types, locked dependencies, validation, tests, migrations, and auditability. Protect credentials and private documents. Do not enable real orders, payments, withdrawals or identity processing until backend controls, testing and explicit approval exist.

## Permanent engineering standards

Every change must apply **Performance First, Security First, Scalability First, Reliability First, Efficiency First, and Zero Duplication**. The linked standards below are the authoritative source for their subject; reference them instead of copying rules into new documents or interfaces. Preserve existing controls when adding functionality, measure claims, and fail closed when a required gate is unavailable.

- [`docs/SAFAQAT_PERFORMANCE_STANDARD.md`](docs/SAFAQAT_PERFORMANCE_STANDARD.md) governs mobile-first performance, payload and memory budgets, caching, POS constraints, measurements, and regression checks.
- [`docs/SAFAQAT_SECURITY_STANDARD.md`](docs/SAFAQAT_SECURITY_STANDARD.md) governs OWASP ASVS 5.0 Level 2, privileged controls, privacy/security boundaries, auditability, recovery, and security release gates.
- [`docs/SAFAQAT_RELIABILITY_SCALABILITY_EFFICIENCY_STANDARD.md`](docs/SAFAQAT_RELIABILITY_SCALABILITY_EFFICIENCY_STANDARD.md) adds operational resilience, NOC, capacity, bounded jobs, FinOps, release/versioning, accessibility, sandbox, and canonical-tool requirements without restating the first two standards.

Keep one canonical implementation, API, data source, and rule per capability. Any secondary entry must be an explicit navigation reference, not a second action or backend path. New or unfinished owner tools remain disabled or locked until their implementation and gates are validated.

Do not create a new repository or switch hosting vendors. Cloudflare deployment requires compatibility validation first. Summarize exactly what changed, tests run, open issues, and next approval needed.
