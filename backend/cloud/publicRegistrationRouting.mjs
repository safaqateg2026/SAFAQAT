import registrationWorker from "./worker.mjs";
import { googleAuthConfigured } from "../googleAuthApi.mjs";
import { approvedVersions } from "../googleRegistrationSubmission.mjs";
import { phoneEmailDeliveryConfigured } from "../providers/phoneAuthorizationEmail.mjs";

export function withPublicRegistration(existingWorker) {
  return {
    fetch(request, env, ctx) {
      const { pathname } = new URL(request.url);
      const registrationRoute = pathname === "/api/registration/complete" || pathname.startsWith("/api/auth/google/");
      if (registrationRoute && env.GOOGLE_PUBLIC_REGISTRATION_ENABLED === "true" &&
          env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true" && approvedVersions(env) &&
          googleAuthConfigured(env) && phoneEmailDeliveryConfigured(env)) {
        return registrationWorker.fetch(request, env);
      }
      return existingWorker.fetch(request, env, ctx);
    },
  };
}
