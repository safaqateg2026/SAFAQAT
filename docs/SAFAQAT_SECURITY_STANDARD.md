# SAFAQAT Security Standard

This permanent standard applies to the public application, owner administration, APIs, Cloudflare Workers and Pages, databases, CI/CD, POS, and all environments. Implementation and validation start on isolated DEMO resources. No production deployment or security-gate change is authorized by this document.

## Verification baseline and assurance

- Use the stable [OWASP Application Security Verification Standard (ASVS) 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0) Level 2 requirements as the minimum baseline for every applicable web application and API control.
- Maintain a versioned control matrix linking each applicable ASVS requirement to its implementation, owner, evidence, and regression test. Record justified non-applicability with rationale. Do not describe internal checks as OWASP certification.
- Apply stronger, risk-based controls to owner, administrator, identity, recovery, and financial functions: phishing-resistant MFA where supported, step-up authentication, short-lived narrowly scoped privileges, dual control for high-impact changes, independent review, immutable evidence, and tighter monitoring.
- Security exceptions require a written scope, compensating control, named risk owner, expiration date, and explicit approval. No exception may bypass a legal requirement or transaction-integrity control.

## Architecture, identity, and access

- Use defense in depth: validate at boundaries, authorize on the server, isolate data by environment and account, minimize privileges, log security-relevant outcomes, and fail closed when a required control is unavailable.
- Enforce least privilege and deny by default. Perform server-side authorization for every request, object, and action; never trust client-side visibility, role claims, identifiers, or feature flags as authorization.
- Require MFA for privileged accounts. Protect enrollment, recovery, secret rotation, and step-up flows against replay, brute force, account enumeration, CSRF, and session fixation. Recovery must not be weaker than normal authentication.
- Use unpredictable, revocable sessions in Secure, HttpOnly cookies with an explicitly selected SameSite policy. Rotate session identifiers after authentication and privilege changes; enforce documented idle and absolute lifetimes; revoke sessions after credential/security events. Do not put bearer credentials in URLs or ordinary browser storage.
- Keep staging, DEMO, and production credentials, databases, object storage, origins, and sessions separate. Do not copy production personal data into lower environments.

## Browser and transport protections

- Set a restrictive Content Security Policy using nonces or hashes where needed; avoid `unsafe-inline` and `unsafe-eval`. Restrict `frame-ancestors` to prevent framing/clickjacking, and send `X-Content-Type-Options: nosniff`, a deliberate `Referrer-Policy`, and a least-privilege `Permissions-Policy`.
- Enforce HTTPS and HSTS only for verified production hostnames and after confirming all required subdomains support HTTPS. Use secure cookie attributes and avoid mixed content.
- Test effective response headers on deployed routes. A policy file or configuration declaration alone is not proof that headers reached the browser.

## APIs and abuse resistance

- Validate request method, content type, size, schema, types, ranges, and allowed fields on the server. Reject unknown sensitive fields; use safe output encoding and parameterized database operations.
- Apply per-account, per-IP, and per-action rate limits appropriate to the risk, plus abuse controls for OTP, login, recovery, uploads, and administrative mutations. Return safe errors without exposing credentials, existence, internal traces, or personal data.
- Protect state-changing requests against CSRF and replay. Use idempotency keys for retriable mutations and enforce authorization again when queued work executes.
- Bound request bodies, pagination, execution time, concurrency, retries, and queue depth. Avoid untrusted redirects, server-side request forgery, unsafe file parsing, and unrestricted upload types.

## Code, dependencies, secrets, and delivery pipeline

- Run dependency/SCA, secret, static source-code, infrastructure/configuration, and artifact scans in CI. Pin direct and transitive dependencies with committed lockfiles; pin CI actions and external build tools to immutable versions or verified commit SHAs. Review updates before adoption.
- Generate and retain an SBOM and build provenance for release artifacts. Protect build permissions with least privilege; do not expose secrets to pull-request code or untrusted fork workflows. Use short-lived credentials where supported.
- Keep secrets out of source, logs, build artifacts, browser bundles, and ordinary storage. Use encrypted environment bindings, restrict access, audit reads/changes where possible, rotate exposed credentials, and test rotation and revocation.
- Require successful validation, security regression tests, review from an authorized maintainer, and explicit environment-specific release approval before deployment. Separate DEMO and production pipelines and credentials. Do not deploy from unreviewed or dirty source.

## Data stores, encryption, and recovery

- Enforce environment and account isolation in database access paths. Use least-privilege bindings, indexed and parameterized queries, integrity constraints, and safe additive migrations. Verify foreign keys and preserved records before applying production migrations.
- Require encrypted transport and provider-managed encryption at rest; add application-level envelope encryption for especially sensitive evidence where appropriate. Restrict key access separately from data access. Never invent values for missing security or identity data.
- Back up according to approved retention and recovery needs. Test restore procedures on isolated data, verify integrity and access controls after restore, and retain a documented recovery point before risky schema changes. A successful backup job alone is not a restore test.

## Audit evidence and security monitoring

- Record security and administrative events with actor, action, target, result, trusted timestamp, request/correlation identifier, and relevant change metadata. Exclude secrets, OTPs, session tokens, and unnecessary personal data.
- Protect logs from alteration and deletion by application operators through append-only or immutable storage and integrity verification (for example, signed checkpoints or hash chaining). Restrict access, monitor log pipeline failures, and test tamper detection.
- Show only verified metrics in administrative security views, with units, source, observation time, and sample window. Label missing, stale, or unconfigured measurements as unavailable; never fabricate counts, threat detections, capacity, or alert states.
- Maintain incident procedures for detection, triage, containment, evidence preservation, recovery, and legally required notification. Define owners and escalation paths; exercise the procedure using isolated DEMO data. Do not expose incident details or personal data through public diagnostics.

## Financial integrity and POS remote support

- For any future financial operation, require atomic state changes, integer minor-unit amounts, immutable ledger entries, idempotent operation identifiers, replay protection, reconciliation, and auditable separation of duties. Never acknowledge a transaction before its durable commit. Speed, retries, or UI convenience must not weaken these guarantees.
- Keep financial and commercial services disabled until their separate legal, security, provider, and owner approvals are satisfied. Security controls do not themselves authorize a service launch.
- POS remote support must be disabled until implemented with explicit, informed, session-specific consent; a visible active-support indicator; narrow, time-limited scope; least-privileged operator identity; immediate revocation; auditable start/stop/access events; and no unattended access. Consent cannot be inferred from prior use.

## Required security regression gate

Before every release, run and retain results for applicable ASVS L2 checks and security regression tests covering at least:

- authentication, MFA/recovery, session rotation/revocation, role and object authorization, and cross-account isolation;
- CSRF, injection, XSS/output encoding, unsafe redirects, upload validation, request limits, rate limits, and abuse/replay resistance;
- CSP and security headers on deployed routes, cookie attributes, secret/dependency/source scans, and build artifact/provenance checks;
- audit completeness and tamper detection, database constraints/isolation, migration preservation/restore, and environment binding separation;
- idempotency, durable writes, duplicate/replay handling, and reconciliation for transaction-like workflows; remote-support consent and revocation before that feature can be enabled.

Block release for a failed required control, exposed secret, unresolved critical/high vulnerability, cross-account access, corrupted audit evidence, or integrity/recovery regression. Fix the cause and rerun the affected suite before release. Do not claim tests, security posture, or compliance results that were not measured.

## References

- [OWASP ASVS 5.0.0 stable release](https://github.com/OWASP/ASVS/releases/tag/v5.0.0)
- [OWASP ASVS 5.0.0 source and requirement catalog](https://github.com/OWASP/ASVS/tree/v5.0.0)
- [OWASP ASVS project guidance](https://owasp.org/www-project-application-security-verification-standard/)
