# SAFAQAT Unified Subscriber Dossier

## Account organization

Every subscriber must have one immutable internal account ID.
A human-readable membership number may be added using an
approved numbering format.

Supported roles:

- Supplier
- Merchant
- Consumer
- Courier

The administrative interface must present one unified dossier
per subscriber. Do not duplicate account records across modules.

## Dossier sections

- Personal information
- Verified contact information
- Account status and activation
- Identity verification status
- Private document references
- Addresses and geographic locations
- Business information
- Optional profile images and logos
- Vehicle information and licenses
- Authentication sessions and devices
- Products and offers, where applicable
- Orders and invoices
- Financial records, where applicable
- Ratings, complaints and disputes
- Notifications
- Administrative audit history

Only role-appropriate sections may be displayed.

## Persistence

Reuse the existing account schema and migrations.
Link related records using the immutable account ID.
Do not introduce a duplicate subscriber database.
Use pagination for large histories.

## Security

Enforce server-side authorization for every account operation.
Separate public profile information from private information.
Never expose private documents through public asset URLs.
Never store credentials or session tokens in dossier responses.
Never expose another subscriber's private records.
Require authorized administrative access and audit sensitive actions.
Use synthetic data for development and testing.

## Authentication and verification

**Current subscriber sign-in decision (2026-12-05):** this dossier's Google-authentication foundation below is historical and superseded for the active DEMO sign-in path. Supabase Email/Password is now the subscriber credential authority; Cloudflare Worker issues secure same-origin sessions; D1 retains marketplace records and roles. See [`../SUPABASE_EMAIL_PASSWORD_AUTH.md`](../SUPABASE_EMAIL_PASSWORD_AUTH.md). Owner/admin MFA remains separate.

Phone verification requires a trusted server-side receipt.
Google and email verification require configured providers.
Identity extraction and liveness require trusted results.
Never simulate successful verification.
Never activate an account using client-provided verification flags.

### Google authentication foundation

A same-origin `POST /api/auth/google/start` begins the Google authorization
redirect. The staging callback is
`https://safaqat-testing.pages.dev/api/auth/google/callback`. The callback
signs in an active subscriber linked by Google subject. A new subject receives
a short-lived proof for the normal phone-verified registration workflow. The
registration transaction creates the subscriber and consumes the proof together.
Account review and optional contact email verification follow their own workflows.

The Pages Function passes `context.env` directly to the backend.
`app/wrangler.staging.toml` supplies the canonical staging origin and
testing-only D1 and R2 bindings. The Google control submits a separate
navigation form on that origin. Staging enables Google pending enrollment
while keeping phone registration, WhatsApp, and delivery disabled. A new
Google user receives a 30-minute browser-bound proof and sees the verified
email from the no-store status endpoint. Their enrollment stays pending
and no subscriber or account session is created. An active, linked
subscriber can sign in with the existing audited session.

The existing `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` bindings are
managed in Cloudflare. For the approved rollout, use the canonical
deployment environment of the testing project so the registered callback
and its secret bindings are available. Migration 0022 adds the verified
email field to the existing OAuth flow table.

## Deployment gates

Cloud persistence, private document storage, external providers,
retention policies and production activation require validation
and explicit approval.

This document defines the target architecture.
It does not claim that cloud services or account APIs are active.

## Local history service

The subscriber history service provides bounded pages
of orders, invoices, account activity, reviews, support
cases and private archive metadata.

Each read requires a trusted administrative principal.
Archive and support sections require additional permissions.
Invoice history requires a trusted visibility policy.
Storage object keys and session credentials are excluded.

This service is not a public HTTP endpoint.
Production activation requires authenticated server wiring.
