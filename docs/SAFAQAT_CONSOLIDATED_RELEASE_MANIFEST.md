# SAFAQAT staging release manifest

The staged source is `218add1e1ea5bae47f063a665e0d48765def43e7` on `feature/google-subscriber-auth`. The Pages project is `safaqat-testing`, with staging alias https://safaqat-testing.pages.dev/ and deployment https://bed02789.safaqat-testing.pages.dev/. This supersedes the earlier staging checkpoint at `87f2d68` and https://bfc65183.safaqat-testing.pages.dev/. The production SAFAQAT project was outside this deployment.

## Sources and changes

- The exact three PNGs from the owner archive are tracked under `design/approved/registration-and-upgrades/` in `40d870b`. The archive was kept intact. The English upgrade image is `1000214412.png` and the Arabic image is `1000214413.png`.
- The pending card shows the locally entered name, with placeholders for facts that require activation. The expandable registration sections preserve mounted form data while navigating. The progress count reflects confirmed contact steps. Later data steps are available after email and phone authorization. Cross-device restoration of full form drafts is still pending.
- Active subscriber sessions can request their own membership identity and progress on staging. Only the next tier has a numeric target. The card number is a separate immutable `SFQ-` identifier with 16 hexadecimal digits. New memberships record first activation time. Previously active and suspended records use their original account creation date because the earlier schema has no membership join timestamp. The membership route and controlled progression do not connect to production transactions.
- The registration dialog has the reusable scroll control. The marketplace branch was merged without modifying its prior visual assets. Deployment tooling for production must preserve the currently live production HTML and protected assets, which have a separate release history.
- The OTP card retains the approved WebP reference already in Git and selectable digits in live HTML, with the card's Select code instruction and a plain-text MIME alternative. Original `1000214519.png` and the approved owner review reference were not recovered by filename from the project or downloaded ZIPs searched. The membership styles are an interactive interpretation of the references and await browser visual acceptance.

## Validation and limits

- The clean source export passed 32 Node backend test files, 22 SQLite tests, three marketplace checks, ESLint, TypeScript, the static build with one worker and a 768 MB Node heap, and Pages Functions compilation.
- Automated coverage includes Google OAuth and enrollment, simulated Gmail refresh and send requests, OTP cooldown, expiration, exhausted attempts, replay, staged progression for all six tier schedules, membership identity stability, authorization boundaries and existing marketplace behavior. The server enforces a 120-second OTP cap, with an earlier cutoff if enrollment expires. No new mailbox delivery, rendered Gmail client review or physical-device test was performed.
- Staging returned HTTP 200 for registration entry, marketplace, account and products pages, PWA manifest and worker, health and the adjusted email card strip. Anonymous Google status, phone status and membership requests returned 401. Cloud administration remained closed with 503. Responses measured roughly 0.20–0.81 s end to end from the test environment. These are HTTP samples. PWA install and update behavior, touch, paste, OS autofill, responsive layout and account switching still require interactive acceptance.
- Staging uses D1 `safaqat-testing` and R2 `safaqat-private-testing` in the deployed configuration. Migration `0026_membership_identity.sql` was the only pending migration and applied successfully. The pre-migration D1 Time Travel bookmark was recorded during deployment. No production resources or subscriber records were copied.

## Owner decisions and pre-release gates

1. Confirm independent phone proof requirements for each role and the approved provider. Current database rules require independent phone verification for activation. Email authorization remains a distinct contact operation.
2. Confirm company representative and factory registration fields, evidence requirements and activation rules. Roles without approved conditions remain pending. Confirm evidence handling and retention, the owner MFA principal for identifier `000000`, and provide the original owner review reference. Existing administrator authorization and audit code remains gated in cloud.
3. Confirm the public referral destination and eligibility policy. QR issuance is pending. Confirm full draft retention requirements for cross-device restoration.
4. Confirm eligible monetary and delivery events, refunds and corrections, settlements, measurement windows, downgrades and the role-tier benefits matrix. Live financial progression and benefits remain disabled.
5. Complete the production Google OAuth publishing/verification and mailbox consent as required for a separate offline `gmail.send` grant. Confirm encrypted production bindings and test actual Gmail desktop/mobile delivery and copying before enabling production enrollment.

## Production procedure and rollback

After the gates are cleared, select one exact validated commit from the approved integration, record the production deployment ID and asset manifest, and compare protected landing, splash, application icons and PWA assets to their live bytes. Verify the production D1 and private R2 identifiers, production-only encrypted keys and the dedicated Gmail grant. Capture a private database recovery point and validate recovery in isolation. Apply reviewed forward migrations to production only after release approval. Publish the coordinated artifact after explicit approval and run the staging smoke checks plus signed-in and inbox acceptance against production. Keep unresolved progression and benefit flags disabled.

If smoke checks fail, close the affected enrollment gates and roll Pages back to the recorded prior deployment. Leave the additive membership migration in place if the old application can read the schema. Restore the database only when necessary, after reviewing writes since the recovery point. Never restore staging data into production. No production release is currently approved.
