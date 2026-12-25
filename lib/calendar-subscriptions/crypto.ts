import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const ENCRYPTION_VERSION = "v1";
const ENCRYPTION_ALGORITHM = "aes-256-gcm";
const ENCRYPTION_AAD = Buffer.from(
  "choirspace-calendar-subscription:v1",
  "utf8",
);

export function generateCalendarSubscriptionToken() {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function isCalendarSubscriptionToken(value: string) {
  return TOKEN_PATTERN.test(value);
}

export function hashCalendarSubscriptionToken(token: string) {
  if (!isCalendarSubscriptionToken(token)) {
    throw new Error("Invalid calendar subscription token.");
  }

  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function encryptCalendarSubscriptionToken(token: string) {
  if (!isCalendarSubscriptionToken(token)) {
    throw new Error("Invalid calendar subscription token.");
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv(
    ENCRYPTION_ALGORITHM,
    getCalendarSubscriptionEncryptionKey(),
    iv,
  );
  cipher.setAAD(ENCRYPTION_AAD);
  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);

  return [
    ENCRYPTION_VERSION,
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}

export function decryptCalendarSubscriptionToken(ciphertext: string) {
  const [version, encodedIv, encodedToken, encodedTag, ...extra] =
    ciphertext.split(".");
  if (
    version !== ENCRYPTION_VERSION ||
    !encodedIv ||
    !encodedToken ||
    !encodedTag ||
    extra.length > 0
  ) {
    throw new Error("Unsupported calendar subscription ciphertext.");
  }

  const iv = Buffer.from(encodedIv, "base64url");
  const encrypted = Buffer.from(encodedToken, "base64url");
  const authTag = Buffer.from(encodedTag, "base64url");
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid calendar subscription ciphertext.");
  }

  const decipher = createDecipheriv(
    ENCRYPTION_ALGORITHM,
    getCalendarSubscriptionEncryptionKey(),
    iv,
  );
  decipher.setAAD(ENCRYPTION_AAD);
  decipher.setAuthTag(authTag);
  const token = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");

  if (!isCalendarSubscriptionToken(token)) {
    throw new Error("Invalid decrypted calendar subscription token.");
  }

  return token;
}

function getCalendarSubscriptionEncryptionKey() {
  const encoded = process.env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY;
  if (!encoded) {
    throw new Error(
      "CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY is required for calendar subscriptions.",
    );
  }

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error(
      "CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY must be exactly 32 random bytes encoded as base64.",
    );
  }
  return key;
}
