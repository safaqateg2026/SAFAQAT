# SAFAQAT account policy review — owner/legal decisions

> **Authentication architecture superseded:** the original review below described Google-only Supabase Auth and native D1 draft controls. The owner has since approved DEMO Supabase Email/Password. For the active technical design and provider data map, see [Supabase Email/Password authentication](../SUPABASE_EMAIL_PASSWORD_AUTH.md). Historical Google/phone flow notes below are retained as review history and must not be treated as the current sign-in implementation.

**Status:** review drafts only; not public, not approved, and not a record of user consent. Prepared 4 December 2026 for the DEMO account-only release. No production resources or public policy routes were changed.

## Drafts, versions and publication routes

| Document | Review draft | Proposed identifier | Public route after approval |
|---|---|---|---|
| Privacy notice (Arabic and English) | [privacy.html](privacy.html) | `safaqat-account-privacy-v1.0.0` | `https://safaqat-testing.pages.dev/privacy/` |
| Terms of use (Arabic and English) | [terms.html](terms.html) | `safaqat-account-terms-v1.0.0` | `https://safaqat-testing.pages.dev/terms/` |

The review files are `noindex` and live under `docs/`, not the public static directory. The public `/privacy/` and `/terms/` pages must be updated from the owner-approved text, and the policy-version configuration must match these exact identifiers before enrollment is enabled. Set an effective date only at publication. Keep production unchanged.

## Actual flow and data summary checked against the implementation

- Subscribers authenticate with Google through Supabase Auth. SAFAQAT’s flow uses the provider user ID, verified email and authentication state to resume registration and associate the account. Supabase necessarily maintains an Auth user/identity record and authentication metadata; Google and Supabase may receive/store profile metadata depending on configured scopes.
- SAFAQAT application logic uses only Google subject and verified email. The Supabase Auth source version inspected hardcodes Google `email` and `profile` scopes by default. Adding the `/authorize` `scopes` parameter adds scopes; it does not remove the built-in profile scope. Supabase may consequently receive/store Google name, photo and profile metadata. Confirm the deployed DEMO Auth version/configuration. The current integration cannot meet “email/identifier only” without an approved, technically validated alternative authentication architecture; either approve this bounded provider collection or treat it as a blocker.
- The application’s subscriber profile, pending drafts, role fields, membership number, phone challenge and policy acceptance are in Cloudflare D1. A separate member session is created on successful enrollment. No subscriber data migration to Supabase Postgres is evidenced in this account path; Supabase is the authentication authority, D1 remains the SAFAQAT registration/account record authority.
- Google OAuth flow proof expires after about 10 minutes, pending registration proof after about 30 minutes, and the Gmail OTP after no more than 120 seconds. The code stores challenge material/digests rather than plaintext OTP. Expiry is not deletion.
- Actual fields by role are reflected in the privacy draft. Optional photo selection is a browser preview in this flow; no identity documents or financial documents are uploaded here. Device location can be included when the user selects/confirms it; the UI may use previously granted approximate location for governorate ordering.
- Gmail delivery remains the existing service. Phone association through a code delivered to a verified Google email is not proof of SIM ownership. SMS and WhatsApp are disabled.
- **Retention gap:** no verified automatic cleanup schedule for registration drafts; DEMO retention cleanup is disabled/unconfigured. Account and provider retention, backups, deletion execution and response SLAs are not fully specified. The draft deliberately does not promise a duration.
- **Deletion gap:** no verified self-service deletion feature or documented end-to-end erasure procedure in this flow.
- **Contact gap:** the prior drafts name “SAFAQAT for Shopping and Smart Digital Services” and an address in the New Administrative Capital. Neither was verified against legal records. `safaqat.eg2026@gmail.com` is present as the Gmail sender/contact in existing code, but its status as a monitored privacy inbox has not been verified.
- **Age gate:** all roles require an 18+ declaration before Google. The form also requests date of birth for consumer, retailer, supplier and courier, but not sales representative or factory. The adequacy/proportionality of this arrangement needs legal/owner confirmation.
- **Consent timing:** final policy acceptance is recorded at final submission. Google OAuth and some identity processing occur earlier. A privacy notice is transparency information, not itself consent. Counsel must decide whether the current pre-OAuth notice/consent timing is sufficient for each purpose and lawful basis.
- **Region/transfer gap:** repository configuration does not identify the actual Supabase project region or a D1 jurisdiction. Google/Gmail and Cloudflare processing locations and relevant cross-border mechanisms have not been established. Do not publish invented country lists or transfer assurances.

## Proposed lawful-basis matrix — requires Egyptian privacy counsel confirmation

These are proposals for owner/legal review, not a conclusion that the basis is legally sufficient. Confirm the actual statutory ground and whether separate consent or a permit is required for each purpose.

| Processing purpose | Proposed basis to review | Open point |
|---|---|---|
| Google sign-in, account creation, selected role fields and membership issuance | Steps requested by the person to provide the account/membership service or perform the resulting account arrangement | Confirm the applicable Law 151/2020 and Executive Regulation ground; notice and essential terms need to be presented before collection as counsel advises. |
| Verified-email phone association, OTP delivery and challenge records | Necessary security/verification for the account requested; consent if the applicable ground requires it | Confirm Gmail content, sending/recipient roles, and whether email-based association is proportionate. It is not SIM verification. |
| Age eligibility | Eligibility rule for the requested service; statutory obligation only if counsel confirms one applies | Confirm acceptable age assurance and response to under-18 attempts; minimize DOB by role. |
| Authentication security, rate limits, abuse prevention and security logs | Legitimate security interest / protection of legal rights, subject to local legal review | Confirm necessity, balancing, log fields and retention; avoid raw or excessive identifiers. |
| Optional device location | Separate, specific, revocable opt-in consent | Confirm that location is not read automatically after prior browser permission, that manual address remains available, and that decline does not block registration. |
| Policy acceptance records | Evidence of the account agreement and/or legal claims/compliance basis | Confirm exact fields, retention and whether acceptance of terms and privacy acknowledgement are separately represented. |
| Support, data-rights requests and legal requests | Responding to applicable legal obligation and/or establishment, exercise or defence of legal claims | Confirm statutory deadlines, identity checks and retention exception. |
| Public browsing and edge/security request metadata | Delivering the requested page and proportionate infrastructure security | Confirm Cloudflare logging, cookies, telemetry and retention settings. |

## Proposed operational procedures — drafts, not yet implemented/approved

### Account enrollment

1. Start with role selection and Google OAuth. Request no Gmail, Drive, phone or unrelated Google API access; use only Google subject and verified email in SAFAQAT logic. Supabase Auth’s built-in Google provider currently requests `email` and `profile` by default, so disclose the possible name/photo metadata or approve a replacement architecture before claiming email-only collection.
2. Resume the same verified Google session, collect only approved fields for the chosen role, and allow manual address entry. Keep GPS optional, explicit and skippable. Do not request identity or financial documents in the account-only release.
3. Send the existing Gmail OTP to the verified Google email. Expire in 120 seconds maximum; enforce attempt/resend limits server-side. Label the result as email-based phone association, never SIM ownership verification. Keep SMS/WhatsApp code paths disabled.
4. In the final terms/policy acceptance step, use a single checkbox: acceptance of Terms, acknowledgement that the Privacy Notice was provided, and (if 18+ remains required) age eligibility declaration. No separate age popup/screen. Server must require `ageEligible === true` on the account-only enrollment POST when the age policy is enabled; store the declaration as part of the versioned acceptance record and its timestamp. Keep the approved backend age/DOB validation rules.
5. Verify current policy version IDs and all required registration sections server-side. Create the account, role link and unique membership in one idempotent transaction. Membership is only an account identifier; no commercial/financial capability is enabled. Record no acceptance until the user completes that final step.

### Data retention and cleanup

| Record class | Current behavior | Proposed policy for approval |
|---|---|---|
| OAuth state/verifier and registration proof | Expiring flow/proof (about 10/30 minutes), cleanup occurs opportunistically | Delete immediately after use/failure and run a bounded hourly cleanup for expired residual records; proposed maximum residual age 24 hours. |
| OTP challenge/digest | Code expires within 120 seconds; consumed/expired rows may be cleaned opportunistically | Invalidate immediately after success/attempt limit; scheduled cleanup at least hourly; no plaintext code retained. |
| Abandoned enrollment drafts | No approved automatic purge; drafts can persist | Delete after 30 days of inactivity, with clear warning to restart; do not extend without a documented reason. Owner/counsel may choose a shorter period. |
| Active account, role and membership record | Retained to operate membership | Retain while account is active; on verified deletion request remove or irreversibly de-identify within the applicable legal period, except specifically documented statutory/legal holds. |
| Account/security/audit logs | Exact retention not verified | Keep only required event fields; proposed 30 days for routine security logs and a counsel-approved period for legally required acceptance/audit records; redact or hash IP identifiers. |
| Provider records/backups (Supabase, Google, Gmail, Cloudflare) | Provider-specific retention/configuration not fully confirmed | Align provider settings and contractual terms to the shortest available required period; document backup expiry and deletion propagation. Do not promise immediate deletion where a provider’s backup cycle prevents it. |

These are recommendations only, not live retention settings. The account-only launch must remain closed until approved periods are configured and deletion/cleanup behavior is validated in DEMO.

### Rights request and account deletion

1. Publish a verified privacy inbox and DPO contact. Acknowledge requests without asking for a copy of identity documents by default.
2. Verify control of the Google account/session or use a proportionate alternative if the person cannot sign in; request only enough proof to prevent disclosure to an impostor.
3. Record request ID, date, identity-check result and requested action, not unnecessary correspondence or ID images.
4. Export access/correction response or execute deletion: revoke Supabase sessions, remove/disable Supabase Auth user according to the approved process, remove SAFAQAT D1 account/profile/membership and linked role/contact/draft records, and propagate deletion to backups/providers as their documented processes permit.
5. Retain only the minimum record where counsel confirms a legal hold/statutory obligation; isolate it, restrict access, record the legal basis and deletion date, and do not keep the operational account active.
6. Respond within the verified statutory deadline; publish the real deadline and Egyptian PDPC complaint route after counsel confirms wording. Test with synthetic DEMO accounts and verify rows and sessions are gone. This procedure is not currently implemented end-to-end.

### Notice, consent and acceptance

- Publish the approved Arabic/English notice at the public privacy route and make it available before the first personal-data collection. Link it at Google start and again at final registration. A privacy notice communicates information; it does not itself constitute consent.
- Keep Terms acceptance and Privacy Notice acknowledgement distinguishable in the label/audit meaning. Do not collect optional location unless the user chooses it; provide manual address entry and a genuine decline path.
- Obtain separate affirmative, revocable consent only for purposes whose lawful basis counsel determines is consent. Store purpose/version/time and withdrawal status; do not bundle unrelated optional processing into membership terms.
- Final enrollment submission must capture approved Terms version, Privacy version, timestamp, role, accepted terms/privacy acknowledgement and server-validated age eligibility if required. Never seed or simulate consent.

## Outstanding decisions reorganized for owner checklist

See the final numbered owner checklist in the delivery message. It must cover legal identity/contact and DPO, PDPC licence/permit/transfer applicability, Google profile metadata acceptance vs alternative architecture, lawful bases and timing, field minimization/18+ handling, retention/deletion implementation, provider regions/transfer disclosures, language/legal clauses, and exact policy versions/date. Payment/financial launch requirements are separate and do not block DEMO account-only testing where law permits.

## Mandatory/current-phase legal and operational decisions before activation

Egypt’s official PDPC privacy-notice guidance calls for clear notice of the controller and DPO contact, categories, purposes, lawful bases, recipients, transfer countries/basis where applicable, retention, rights and complaint route. It also distinguishes a notice from consent. The official MCIT explanation of Executive Regulation 816/2025 says the transition period ended 1 November 2026 and identifies controller/processor licensing or permits and registered DPO obligations. Applicability, filings and transfer requirements must be verified against SAFAQAT’s actual legal entity and processing. Do not represent this draft as satisfying those items by itself.

1. **Verify the operator/controller.** Confirm the exact registered legal entity, registered address, registration number only if one exists and is relevant, and whether it is the controller for these purposes. Existing draft details are unverified.
2. **Provide working contacts.** Confirm a monitored privacy email and support email. Identify the DPO and complete any legally required appointment/PDPC registration. Add accurate contact details to both documents.
3. **Resolve PDPC status.** Obtain counsel’s determination of the exact controller/processor licence, permit, registration or exemption applicable to this account-only processing, including any necessary cross-border transfer permit. Supply evidence/status before live DEMO data collection if legally required.
4. **Confirm data map and locations.** Check Supabase Dashboard project region and Cloudflare D1 database location/jurisdiction; confirm Cloudflare, Google OAuth and Gmail processing/retention relevant to the services. Have counsel specify country disclosures and transfer basis/safeguards. Do not infer a country from a provider hostname.
5. **Approve bases and notice/consent placement.** Approve the basis matrix above and whether the notice must be shown before OAuth or other collection. Keep notice acknowledgement distinct from consent; approve separate consent only where counsel says it is the lawful basis.
6. **Approve data minimization and age handling.** Decide necessity of DOB, full address, device coordinates, business premises/activity and vehicle plate by role. Confirm whether 18+ remains necessary, the compact Terms acceptance affirmation, role DOB rules and underage handling. The requested UI change places one age assertion within final Terms acceptance; it removes pre-Google prompts while retaining server-side submission validation.
7. **Set retention and deletion.** Approve or amend the proposed 24-hour residual flow cleanup, 120-second OTP expiry/cleanup, 30-day abandoned draft purge and routine security log period; define account/audit/provider-backup retention. Implement scheduled cleanup and the documented rights/deletion workflow before enabling real DEMO enrollment.
8. **Resolve Google profile metadata.** The Supabase built-in Google provider inspected requests `email` and `profile` by default; no extra Google API scope is requested by SAFAQAT. Choose between (a) approve and disclose possible Supabase-managed name/photo/profile metadata or (b) authorize and validate a replacement Google-to-Supabase Auth flow that truly requests only the identifier and verified email. Do not claim email-only provider collection under the current built-in path.
9. **Confirm final text.** Review the placeholders and legal wording in both language versions; confirm Arabic is authoritative or whether both are equally binding; approve governing law/forum and any mandatory consumer terms. Set publication/effective date and approve identifiers `safaqat-account-privacy-v1.0.0` and `safaqat-account-terms-v1.0.0` or provide replacements.

No payment, wallet, deposit, withdrawal, commission, SMS or WhatsApp approval is requested for this account-only DEMO phase.

## Release state (no changes made by this document preparation)

- Public policy pages: unchanged; these drafts are not published.
- DEMO policy version config: still marked review/draft in existing config; proposed identifiers above are not active.
- DEMO public enrollment: remains disabled (`GOOGLE_REGISTRATION_SUBMISSION_ENABLED=false` per staging config); do not enable until required current-phase legal, privacy and security items are satisfied and owner approves the final text.
- Production and `main`: unchanged.

## Sources consulted

- Egypt PDPC, [Privacy Notice Guideline](https://pdpc.gov.eg/assets/pdf-data/Guidelines/Privacy%20Notice.pdf).
- Egypt PDPC, [Data Subject Consent Guideline](https://pdpc.gov.eg/assets/pdf-data/Guidelines/DSConsent.pdf).
- Egypt State Council, [Personal Data Protection Law No. 151 of 2020](https://escc.gov.eg/assets/docs/law-151-2020.pdf).
- MCIT, [interview on Executive Regulation 816/2025 and the transition period](https://mcit.gov.eg/Upcont/MediaCenter/MCIT%20in%20Press928202600Interview_with_Advisor_to_ICT_Minister_on_Personal_Data_Protection_24092026.pdf).
- Cloudflare, [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/).
- Supabase, [Google sign-in scopes](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) and [data residency and transfers](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq).
