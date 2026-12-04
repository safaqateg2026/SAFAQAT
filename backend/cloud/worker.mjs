import {
  createPendingRegistrationApi
} from "../pendingRegistrationApi.mjs";

import { handleWhatsAppRoute } from "../providers/whatsappRoute.mjs";
import { createAccountApi } from "../accountApi.mjs";
import { createDeliveryApi } from "../deliveryApi.mjs";
import { handleGooglePhoneAuthorization } from "../googlePhoneAuthorization.mjs";
import { handleDirectEmailRegistration } from "../directEmailRegistration.mjs";
import { handleGmailSmtpOwnerTest } from "../gmailSmtpOwnerTest.mjs";
import { handleOwnerAuthentication } from "../ownerAuthentication.mjs";
import { handleOwnerAdministration } from "../ownerAdministrationApi.mjs";
import { googleAuthConfigured, googleOAuthClientStatus, handleGoogleAuth, handleGoogleEnrollmentStatus } from "../googleAuthApi.mjs";
import {
  handleSupabaseGoogleAuth, supabaseAuthConfigured, supabaseRegistrationConfigured,
} from "../supabaseGoogleAuthApi.mjs";
import { approvedVersions } from "../googleRegistrationSubmission.mjs";

import { phoneEmailDeliveryConfigured } from "../providers/phoneAuthorizationEmail.mjs";

import { expireTemporaryOtpRecords } from "../registrationRetention.mjs";

function json(status, body) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'"
    }
  });
}

export default {
  async scheduled(controller, env) {
    if (env.TEMPORARY_OTP_RETENTION_ENABLED !== "true") return;
    await expireTemporaryOtpRecords(env.DB, Math.floor(controller.scheduledTime / 1000));
  },

  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      if (!env.APP_ORIGIN ||
          url.protocol !== "https:" ||
          url.origin !== env.APP_ORIGIN) {
        return json(403, { error: "origin_denied" });
      }

      const origin = request.headers.get("Origin");

      if (origin && origin !== env.APP_ORIGIN) {
        return json(403, { error: "origin_denied" });
      }

      if (url.pathname === "/api/webhooks/whatsapp") {
        return await handleWhatsAppRoute(request, env);
      }

      if (url.pathname === "/api/auth/google/config" && !url.search) {
        if (request.method !== "GET") return json(405, { error: "method_not_allowed" });
        const directEmailEnabled = env.GOOGLE_REGISTRATION_REQUIRED !== "true" && env.DIRECT_EMAIL_REGISTRATION_ENABLED === "true" &&
          env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED === "true" && Boolean(approvedVersions(env)) &&
          phoneEmailDeliveryConfigured(env) && Boolean(env.DB);
        let oauthBinding;
        if (env.SUPABASE_AUTH_ENABLED === "true") {
          oauthBinding = { provider: "supabase_google", configured: supabaseAuthConfigured(env) };
        } else if (env.GOOGLE_EXPECTED_CLIENT_ID !== undefined) {
          const { clientIdMatches, clientSecretConfigured } = googleOAuthClientStatus(env);
          oauthBinding = { clientIdMatches, clientSecretConfigured };
        }
        return json(200, {
          googleSignInEnabled: env.SUPABASE_AUTH_ENABLED === "true" && supabaseAuthConfigured(env),
          enrollmentEnabled: directEmailEnabled || (Boolean(env.SUPABASE_AUTH_ENABLED === "true"
            ? supabaseRegistrationConfigured(env) : googleAuthConfigured(env)) &&
            env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true" && phoneEmailDeliveryConfigured(env)),
          directEmailEnabled,
          ...(env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && { adultEligibilityRequired: true }),
          ...(oauthBinding && { oauthBinding }),
        });
      }

      if (url.pathname.startsWith("/api/auth/email/registration/")) {
        return await handleDirectEmailRegistration(request, env);
      }

      if (url.pathname.startsWith("/api/owner/")) {
        if (url.pathname.startsWith("/api/owner/admin/")) {
          return await handleOwnerAdministration(request, env);
        }
        return await handleOwnerAuthentication(request, env);
      }

      if (url.pathname === "/api/operations/gmail-smtp-test") {
        return await handleGmailSmtpOwnerTest(request, env);
      }

      if (url.pathname.startsWith("/api/auth/google/phone/") || url.pathname === "/api/registration/complete") {
        return await handleGooglePhoneAuthorization(request, env);
      }

      if (url.pathname.startsWith("/api/auth/google/")) {
        if (env.SUPABASE_AUTH_ENABLED === "true") {
          if (["start", "callback", "browse/start", "browse/status", "browse/logout", "enrollment/start"]
            .includes(url.pathname.slice("/api/auth/google/".length))) {
            return await handleSupabaseGoogleAuth(request, env);
          }
          if (url.pathname === "/api/auth/google/status") return await handleGoogleEnrollmentStatus(request, env);
          if (["authorize", "callback/legacy"].includes(url.pathname.slice("/api/auth/google/".length))) {
            return json(404, { error: "not_found" });
          }
        }
        return await handleGoogleAuth(request, env);
      }

      if (url.pathname.startsWith("/api/registration/")) {
        if (env.PENDING_REGISTRATION_ENABLED !== "true" ||
            env.WHATSAPP_WEBHOOK_ENABLED !== "true" ||
            !env.DB ||
            typeof env.WHATSAPP_APP_SECRET !== "string" ||
            env.WHATSAPP_APP_SECRET.length < 32 ||
            env.WHATSAPP_APP_SECRET.length > 512 ||
            typeof env.WHATSAPP_VERIFY_TOKEN !== "string" ||
            env.WHATSAPP_VERIFY_TOKEN.length < 32 ||
            env.WHATSAPP_VERIFY_TOKEN.length > 512 ||
            !/^[0-9]{1,32}$/.test(
              env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? ""
            ) ||
            !/^[0-9]{1,32}$/.test(
              env.WHATSAPP_PHONE_NUMBER_ID ?? ""
            ) ||
            typeof env.AUTH_HMAC_SECRET !== "string" ||
            env.AUTH_HMAC_SECRET.length < 32 ||
            env.AUTH_HMAC_SECRET.length > 512 ||
            !/^201[0-9]{9}$/.test(
              env.WHATSAPP_BUSINESS_PHONE ?? ""
            )) {
          return json(503, {
            error: "registration_disabled"
          });
        }

        const key = await crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(env.AUTH_HMAC_SECRET),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"]
        );

        const handler = createPendingRegistrationApi({
          database: env.DB,
          key,
          origin: env.APP_ORIGIN,
          businessPhone: env.WHATSAPP_BUSINESS_PHONE,
          googleEnabled: Boolean(googleAuthConfigured(env)),
          googleRequired: env.GOOGLE_REGISTRATION_REQUIRED === "true",
          trustedRateSubject: request => {
            const ip = request.headers.get(
              "CF-Connecting-IP"
            );

            return ip && /^[0-9a-f:.]{3,64}$/i.test(ip)
              ? ip
              : null;
          }
        });

        return await handler(request);
      }

      if (url.pathname.startsWith("/api/delivery/")) {
        if (
          env.ACCOUNTS_ENABLED !== "true" ||
          env.DELIVERY_ENABLED !== "true" ||
          !env.DB
        ) {
          return json(503, { error: "delivery_disabled" });
        }

        const handler = createDeliveryApi({
          database: env.DB,
          origin: env.APP_ORIGIN
        });

        return await handler(request);
      }

      if (url.pathname.startsWith("/api/admin/")) {
        return json(503, { error: "administration_disabled" });
      }

      if (url.pathname === "/api/health") {
        if (request.method !== "GET") {
          return json(405, { error: "method_not_allowed" });
        }

        return json(200, { status: "ok" });
      }

      if (!url.pathname.startsWith("/api/account/")) {
        return json(404, { error: "not_found" });
      }

      if (env.ACCOUNTS_ENABLED !== "true") {
        return json(503, { error: "accounts_disabled" });
      }

      if (!env.DB || !env.PRIVATE_BUCKET) {
        return json(503, { error: "service_unavailable" });
      }

      const handler = createAccountApi({
        database: env.DB,
        privateBucket: env.PRIVATE_BUCKET,
        membershipEnabled: env.APP_ORIGIN === "https://safaqat-testing.pages.dev" && env.MEMBERSHIP_READ_ENABLED === "true",
        origin: env.APP_ORIGIN,
        clock: () => Math.floor(Date.now() / 1000)
      });

      return await handler(request);

    } catch {
      return json(503, { error: "service_unavailable" });
    }
  }
};
