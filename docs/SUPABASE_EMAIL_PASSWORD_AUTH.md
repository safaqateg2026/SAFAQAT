# SAFAQAT DEMO subscriber authentication

**Status:** implementation in progress; DEMO provider configuration and an actual email-delivery run must be verified before calling the workflow complete. This document supersedes the earlier Google-only and D1-password registration notes for the subscriber sign-in path. It does not change owner or administrator authentication.

## Authority and data boundaries

- Supabase Auth is the subscriber credential authority: it verifies passwords, stores salted password hashes, verifies email addresses, issues recovery links, and maintains the provider user and identity record.
- SAFAQAT never stores submitted passwords. The legacy D1 native-account table and old password hashes are not consulted by the new subscriber login path; keep the records intact until the legacy-account migration and retention plan is verified.
- Cloudflare Worker is the same-origin auth boundary. It validates input, enforces origin checks and rate limits, calls Supabase Auth with the public publishable key, and returns an encrypted `HttpOnly`, `Secure`, `SameSite=Lax` session cookie. The existing `AUTH_HMAC_SECRET` derives the cookie encryption key; its value must never be exposed.
- Cloudflare D1 remains authoritative for marketplace subscriber records, verified identity records, account state and role permissions. The selected role on a new signup is only a preference in Supabase user metadata; it grants no marketplace permissions. Access is derived from the verified email match and active D1 subscriber record.
- Owner and administrator login, MFA, sessions and permissions continue through the separate owner authentication endpoints.

## DEMO configuration

Use only the Supabase DEMO project `https://yeahyeyvzohofocpberr.supabase.co` and Pages origin `https://safaqat-testing.pages.dev`. Worker variables `SUPABASE_EMAIL_AUTH_ENABLED` and `SUPABASE_EMAIL_REGISTRATION_ENABLED` control the DEMO route. The project must have Email provider/password sign-in and email confirmations enabled in Supabase Auth. Configure the Auth Site URL as `https://safaqat-testing.pages.dev` and add these exact allowed redirect URLs:

Account deletion reauthenticates the current subscriber password, then calls Supabase Auth's admin delete endpoint from the Worker. It requires the encrypted Pages secret `SUPABASE_SECRET_KEY`, containing a Supabase `sb_secret_...` key; never expose it to the browser or repository. Configure it only in the `safaqat-testing` Pages project. The handler removes the matching consent-version record after Auth deletion and clears the browser session. Existing marketplace membership/business records are retained for their applicable retention rules.

Supabase Auth confirmation and recovery messages use the `SUPABASE_EMAIL_HOOK_SECRET`-signed send-email hook at `/api/auth/supabase/email-hook`. The Worker validates Standard Webhooks signatures and sends the message through the existing encrypted Gmail SMTP binding; it never logs recipients, tokens, or message bodies. Confirmation and recovery emails link to app pages carrying a token hash. Those pages require the user to press the confirmation button before exchanging the single-use hash, so link scanners cannot consume the link with a GET. Auth email link expiry is 3600 seconds; the project send limit is 30 messages/hour and the application retains tighter per-email/IP limits on its own signup and recovery endpoints.

- `https://safaqat-testing.pages.dev/auth/confirm`
- `https://safaqat-testing.pages.dev/auth/reset`

Supabase Auth email templates and SMTP delivery are provider configuration, separate from SAFAQAT's existing Gmail OTP service. The Gmail OTP sender remains unchanged. Do not claim confirmation or recovery delivery until a controlled test inbox receives both messages.

## Account lifecycle

1. Public visitor submits nickname, email, SAFAQAT password and confirmation, a selected role preference, and the visible policy acceptance checkbox. Current DEMO version IDs explicitly identify the existing terms/privacy files as review drafts.
2. The Worker validates, rate-limits, and submits to Supabase Auth. Supabase sends email confirmation; the response is intentionally generic to avoid revealing whether the address already exists.
3. The confirmation link returns to `/auth/confirm`. The client removes authentication material from browser history and posts the short-lived Supabase session to the Worker. The Worker verifies it with Supabase and seals access/refresh tokens in the encrypted cookie.
4. Login uses Supabase password verification. Recovery uses Supabase's generic recovery endpoint and returns to `/auth/reset`; the Worker verifies the recovery session before applying a new password.
5. Logout asks Supabase to revoke the current session and clears the local cookie. Session status refreshes expired access tokens using the provider refresh token.
6. Marketplace permissions are never read from signup metadata. The Worker matches verified email to existing verified D1 records and requires an active subscriber state before exposing member status. New identities without an existing active member record remain account-only.

## Security and migration notes

- Password policy is eight to 128 characters. Supabase is responsible for password hashing and account verification. Public signup and recovery are rate-limited with privacy-preserving keyed IP/email digests in the existing D1 rate-limit table.
- D1 records the Supabase Auth user UUID, the two presented policy version IDs, and acceptance timestamp; it does not duplicate the email or password. DEMO policy IDs are drafts and are not evidence of owner/legal approval or production consent.
- Supabase access and refresh tokens are encrypted in a host-only HttpOnly cookie; browser JavaScript does not receive them after callback exchange. Cookie integrity/confidentiality depends on the existing `AUTH_HMAC_SECRET` binding.
- Legacy D1 sessions and password hashes are not accepted by the new API. Existing subscriber records and D1 role permissions are preserved and matched only after provider email confirmation. A user may need to create a Supabase password with their verified address; no legacy hash is copied into Supabase.
- Existing native account deletion still requires an explicit Supabase Auth deletion workflow. Do not report deletion as migrated until a protected server-side deletion operation and retention treatment are implemented and verified.
- Neither a deployment nor an HTTP 200 proves provider email sending. Verify signup confirmation, login, persistent session, logout, recovery and password reset with a controlled test mailbox. Use synthetic DEMO identity data.

## Current release boundary

These settings are DEMO-only. No production Supabase project, Cloudflare environment, `main`, payment service, SMS, WhatsApp or Gmail delivery configuration is changed by this integration.
