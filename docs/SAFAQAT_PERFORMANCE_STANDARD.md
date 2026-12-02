# SAFAQAT Performance Standard

This standard applies to every SAFAQAT route, Worker, database operation, PWA update, and future point-of-sale feature. Performance work begins on the isolated DEMO environment. Production changes still require the existing review and owner approval process.

## Product and architecture principles

- Build mobile-first for responsive phones, low-power devices, and intermittent networks. Keep the approved SAFAQAT purple-and-gold identity, artwork, RTL layout, accessibility, and interaction behavior intact.
- Keep JavaScript small. Split code by route and module, lazy-load noncritical features, and avoid shipping owner, catalog, or analytics code to public pages that do not use it.
- Serve correctly sized, modern-format images; reserve dimensions to prevent layout shifts; lazy-load below-the-fold media; and preload only the true critical image or font.
- Use bounded caches, page sizes, memory queues, retries, payloads, and background work. Prefer cursor pagination and incremental synchronization to loading entire datasets.
- Index measured query patterns. Check query plans and avoid repeated full scans, N+1 requests, and unbounded result sets.
- Isolate workloads by service and role. Use event-driven work with bounded concurrency, retries, and idempotency. Do not add polling loops, decorative continuous animation, or background GPS acquisition without an approved need.
- Scale infrastructure only after verified demand or capacity data shows a need. No paid service, plan, or resource may be enabled without owner approval.
- Never trade away authorization, privacy, auditability, idempotency, durability, or transaction integrity to reduce latency.

## Initial release budgets

Measure compressed first-party assets from the production-style build, per route. These initial budgets are ceilings, not targets to consume:

| Route group | Initial JavaScript | Initial CSS |
|---|---:|---:|
| Public landing and marketplace shell | 250 KiB gzip | 25 KiB gzip |
| Authenticated owner shell | 200 KiB gzip | 15 KiB gzip |
| Deferred feature chunk | 75 KiB gzip per chunk | 15 KiB gzip per chunk |

Keep route-specific budgets in CI. A change must fail its budget check when it exceeds a ceiling or increases the measured route payload by more than 5% without a documented, measured reason and owner review. Do not load deferred owner modules on public subscriber routes. Rebaseline only from a reproducible build and retain the previous measurement with the change record.

For user actions, show local feedback within 100 ms and a clear pending state for server work. Target p95 below 500 ms for routine read APIs under the documented test load; report slower work as asynchronous rather than blocking navigation. These are engineering targets, not guarantees about network conditions.

## Core Web Vitals and device validation

Measure field Core Web Vitals at the 75th percentile, segmented between mobile and desktop. The current good thresholds are LCP ≤2.5 s, INP ≤200 ms, and CLS ≤0.1; check the authoritative [web.dev Web Vitals guidance](https://web.dev/articles/vitals) when updating this standard. Lab results supplement field data and do not substitute for real-device testing.

For each release that changes UI, assets, routing, or caching, test supported narrow mobile widths and a representative low-memory Android device where available. Record device/browser, network profile, build commit, route, and measurements. Do not claim physical-device results from desktop emulation.

The Owner Performance Center must show only verified measurements with units, source, sample window, and timestamp. It should cover route payloads and Core Web Vitals when available, Worker/API latency, database health, storage measurements, and available capacity. Capacity alerts require a real configured limit and a measured value; show “unavailable” or “threshold not configured” instead of estimating. Alerts must include severity, metric, threshold, and observation time, and must not expose subscriber or credential data.

## Offline POS and synchronization

Future POS work must support computers with 4 GB RAM. The interface must remain responsive while recording a sale, keep durable offline cash-sale records in local transactional storage, and acknowledge a sale only after its local durable write succeeds. Synchronization uses an idempotent outbox, stable operation identifiers, bounded batches, retry backoff, and explicit conflict handling. Reconnects, duplicate delivery, browser restarts, and interrupted sync must not duplicate or lose a sale. Do not enable real POS, orders, or payments until their legal, security, and transaction controls receive separate approval.

## Data, jobs, and resource limits

- Keep API pages and sync batches small and cursor-based. Fetch deltas using stable checkpoints and resume after interruption.
- Bound background job concurrency, queue depth, retry count, execution time, and retained payload size. Make jobs safe to retry and auditable.
- Keep browser and Worker caches versioned, size-bounded, and scoped to the correct account and environment. Never cache private owner responses or subscriber documents as public assets.
- Do not poll for data that can be pushed or fetched on navigation. Keep GPS off unless the user explicitly starts a location action; stop acquisition when complete or cancelled.
- Use measured memory and storage metrics; distinguish a complete measurement from a partial or unavailable one.

## Performance regression gate

Before release, compare the affected routes with the previous approved build. Record gzip asset sizes, API p50/p95 under a repeatable load, memory behavior for long lists, and field metrics when enough real traffic exists. CI must check asset budgets, route output, image sizes, and bounded pagination/job behavior. Staging smoke checks must confirm that cache updates and offline navigation deliver the current build. Production rollout must not be used as a performance experiment.

When a budget fails, identify the changed resource and its measured impact, then reduce or defer the work before release. Increase capacity only after the Owner Performance Center reports verified demand and the owner approves any associated cost.
