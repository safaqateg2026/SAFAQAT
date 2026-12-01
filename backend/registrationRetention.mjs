const otpRetentionSeconds = 7 * 86400;

export async function expireTemporaryOtpRecords(db, now) {
  if (!Number.isSafeInteger(now) || now < otpRetentionSeconds) throw new TypeError("Invalid retention clock");

  await db.batch([
    db.prepare("DELETE FROM subscriber_email_phone_challenge WHERE expires_at <= ?1 AND resend_at <= ?1")
      .bind(now - otpRetentionSeconds),
  ]);
}
