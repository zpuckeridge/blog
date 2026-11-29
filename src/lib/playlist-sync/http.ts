import { timingSafeEqual } from "node:crypto";

const textEncoder = new TextEncoder();

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  isRecord(value) ? value : null;

export const asString = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const asFiniteNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export const parseJson = (raw: string | null): unknown => {
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

export const readResponseJson = async (
  response: Response
): Promise<unknown> => {
  const text = await response.text();
  return parseJson(text);
};

export const serviceStatusError = (service: string, status: number): Error => {
  const error = new Error(`${service} returned ${status}`);
  error.name = "ServiceStatusError";
  return error;
};

export const youtubeQuotaError = (): Error => {
  const error = new Error("YouTube Data API quota was exhausted.");
  error.name = "YoutubeQuotaError";
  return error;
};

export const isYoutubeQuotaError = (error: unknown): boolean =>
  error instanceof Error && error.name === "YoutubeQuotaError";

export const bytesToHex = (bytes: Uint8Array): string => {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
};

export const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(value)
  );
  return bytesToHex(new Uint8Array(digest));
};

/** Compare two secrets without leaking the expected value through timing. */
export const secretsMatch = async (
  provided: string,
  expected: string
): Promise<boolean> => {
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(provided)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(expected)),
  ]);
  return timingSafeEqual(
    new Uint8Array(providedHash),
    new Uint8Array(expectedHash)
  );
};
