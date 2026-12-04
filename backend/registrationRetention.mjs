const otpRetentionSeconds = 7 * 86400;
const nativeArtifactRetentionSeconds = 7 * 86400;

export async function expireTemporaryOtpRecords(db, now) {
  if (!Number.isSafeInteger(now) || now < otpRetentionSeconds) throw new TypeError("Invalid retention clock");

  await db.batch([
    db.prepare("DELETE FROM subscriber_email_phone_challenge WHERE expires_at <= ?1 AND resend_at <= ?1")
      .bind(now - otpRetentionSeconds),
  ]);
}

// Keep only short-lived authentication artifacts after their validity ends.
// Active account and membership records are intentionally outside this cleanup.
export async function expireNativeAuthArtifacts(db, now) {
  if (!Number.isSafeInteger(now) || now < nativeArtifactRetentionSeconds) throw new TypeError("Invalid retention clock");
  const cutoff = now - nativeArtifactRetentionSeconds;
  await db.batch([
    db.prepare(`DELETE FROM subscriber_native_account
      WHERE account_state = 'pending_email' AND created_at <= ?1
        AND NOT EXISTS (SELECT 1 FROM subscriber_native_challenge
          WHERE account_id = subscriber_native_account.id AND purpose = 'confirm_email'
            AND consumed_at IS NULL AND expires_at > ?2)`).bind(now - 1800, now),
    db.prepare("DELETE FROM subscriber_native_challenge WHERE expires_at <= ?1").bind(cutoff),
    db.prepare("DELETE FROM subscriber_native_challenge WHERE consumed_at <= ?1").bind(cutoff),
    db.prepare("DELETE FROM subscriber_native_session WHERE expires_at <= ?1").bind(cutoff),
    db.prepare("DELETE FROM subscriber_native_session WHERE revoked_at <= ?1").bind(cutoff),
    db.prepare("DELETE FROM subscriber_auth_rate_limit WHERE window_start <= ?1").bind(cutoff),
  ]);
}
