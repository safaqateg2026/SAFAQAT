import { createAccountApi } from "../accountApi.mjs";
import { createDeliveryApi } from "../deliveryApi.mjs";
import { handleSupabaseEmailPasswordAuth, resolveSupabaseActor } from "../supabaseEmailPasswordAuth.mjs";
import { handleSupabaseEmailHook } from "../supabaseEmailHook.mjs";
import { handleGmailSmtpOwnerTest } from "../gmailSmtpOwnerTest.mjs";
import { handleOwnerAuthentication } from "../ownerAuthentication.mjs";
import { handleOwnerAdministration } from "../ownerAdministrationApi.mjs";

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

  async fetch(request, env, context) {
    try {
      const url = new URL(request.url);

      if (!env.APP_ORIGIN ||
          url.protocol !== "https:" ||
          url.origin !== env.APP_ORIGIN) {
        return json(403, { error: "origin_denied" });
      }

      if (url.pathname === "/api/auth/supabase/email-hook") {
        return await handleSupabaseEmailHook(request, env);
      }

      const origin = request.headers.get("Origin");

      if (origin && origin !== env.APP_ORIGIN) {
        return json(403, { error: "origin_denied" });
      }

      if (url.pathname.startsWith("/api/auth/native/")) {
        return json(404, { error: "not_found" });
      }
      if (url.pathname.startsWith("/api/auth/supabase/")) {
        return await handleSupabaseEmailPasswordAuth(request, env);
      }
      if (url.pathname.startsWith("/api/auth/google/") ||
          url.pathname.startsWith("/api/auth/firebase/") || url.pathname.startsWith("/api/auth/email/registration/") ||
          url.pathname.startsWith("/api/registration/") || url.pathname === "/api/webhooks/whatsapp") return json(404, { error: "not_found" });

      if (url.pathname.startsWith("/api/owner/")) {
        if (url.pathname.startsWith("/api/owner/admin/")) {
          return await handleOwnerAdministration(request, env);
        }
        return await handleOwnerAuthentication(request, env);
      }

      if (url.pathname === "/api/operations/gmail-smtp-test") {
        return await handleGmailSmtpOwnerTest(request, env);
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

      if (!env.DB) {
        return json(503, { error: "service_unavailable" });
      }

      const handler = createAccountApi({
        database: env.DB,
        privateBucket: env.PRIVATE_BUCKET,
        membershipEnabled: env.APP_ORIGIN === "https://safaqat-testing.pages.dev" && env.MEMBERSHIP_READ_ENABLED === "true",
        origin: env.APP_ORIGIN,
        resolveActor: request => resolveSupabaseActor(request, env),
        clock: () => Math.floor(Date.now() / 1000)
      });

      return await handler(request);

    } catch {
      return json(503, { error: "service_unavailable" });
    }
  }
};
