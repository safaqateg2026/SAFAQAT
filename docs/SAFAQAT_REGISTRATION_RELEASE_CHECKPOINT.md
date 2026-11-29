# Registration and membership release checkpoint

The Google enrollment and phone authorization baseline is `342a13f`. The approved OTP reference and selectable card baseline is `e2fef11`. Build staging from committed source. Untracked owner artwork, SMS experiments, and worktrees are preserved separately.

## Staging scope

- The OTP email uses the approved reference in `design/approved/otp-email-card.webp`. The rendered card substitutes selectable digits and an in-card Select code instruction. Its plain-text alternative contains the code only.
- The phone confirmation field receives focus when each new sent challenge opens. It keeps leading zeros, normalizes localized digits, and prevents concurrent submissions in the client. Server-side expiration remains 120 seconds or the earlier expiry of the enrollment.
- Membership migration 0025 is additive. The read-only membership endpoint is gated to staging and requires an active account session. It returns the current tier and next target. The controlled progress writer has no HTTP route or production transaction source.
- The scroll control is exercised in the independent registration fixture. It reserves a footer outside the scrolling content to avoid covering fields and actions.
- Registration submission and cloud administration remain gated. A successful email challenge changes the authorized contact and does not establish SIM ownership or create an account.

## Open launch gates

| Area | Needed before activation or production |
| --- | --- |
| Approved designs | Locate the approved registration timeline, membership card artwork for all tiers, and SAFAQAT OWNER review references. Preserve the existing previews and protected surfaces until verified. |
| Role requirements | Confirm the approved sales representative and factory registration fields, required evidence, marketplace permissions, and activation rules. The existing subscriber schema and dossier cover four roles. |
| Verification and account lifecycle | Confirm which roles can activate after email authorization and which require independent phone ownership or manual identity approval. Specify durable draft data, retention periods, and acceptable evidence. Keep new account and evidence writes gated until these are validated. |
| Owner administration | Bind the reserved display identifier 000000 to an authenticated owner principal, document required MFA and permission checks, and validate review decisions and audit writes. The current cloud route is disabled. |
| Membership identity | Confirm the permanent public membership identifier format and referral URL/eligibility. Keep membership identifiers separate from account authentication. |
| Financial progression | Approve eligible transaction and delivery sources, deduplication keys, refund and settlement effects, measurement periods, corrections, and downgrade rules. The approved thresholds are implemented for controlled inputs. |
| Production Gmail | Authorize a separate dedicated mail client for continuous offline send-only access from the official mailbox. Complete any required Google consent, review, or verification. Do not reuse the staging grant or expose it in production. The current Google phone route and email image origin are staging-scoped and need a production-specific release configuration and validation. |

## Benefits approval matrix

Every cell is pending owner approval. Definitions can be drafted in the configuration schema. No benefit evaluator or financial privilege is enabled.

| Role | Basic | Silver | Gold | Platinum | VIP Success Partner |
| --- | --- | --- | --- | --- | --- |
| Consumer | Pending | Pending | Pending | Pending | Pending |
| Merchant | Pending | Pending | Pending | Pending | Pending |
| Supplier | Pending | Pending | Pending | Pending | Pending |
| Company sales representative | Pending | Pending | Pending | Pending | Pending |
| Factory | Pending | Pending | Pending | Pending | Pending |
| Courier | Pending | Pending | Pending | Pending | Pending |

## Production release and rollback sequence

1. Review and integrate the validated feature branch through a pull request to `develop`. Record the exact release commit, approved artwork checksums, migration names, config, and signed-off route gates.
2. Identify the current live release, production Pages environment, database identifier, private bucket, and encrypted binding names. Record the previous deployment ID. Verify staging resources are absent from the production configuration.
3. Record the production database restore point and export to private approved storage. Verify restore on an isolated resource and capture expected schema and data counts. Retain the previous deployment and its compatible assets.
4. Apply only reviewed forward migrations to the verified production database after explicit approval. Confirm schema, foreign keys, and critical row counts. Additive migrations should remain in place if the prior app can read the schema safely.
5. Deploy the exact approved artifact after explicit owner authorization. Check health, authentication, data isolation, protected visual assets, PWA navigation, and Gmail from the production runtime before enabling public enrollment.
6. If validation fails, disable new enrollment and roll Pages back to the recorded release. If a database recovery is needed, reconcile writes before any restore to avoid losing subscriber records. Never restore staging data to production.
