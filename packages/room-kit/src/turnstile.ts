// Server-side check of a Cloudflare Turnstile token, done before creating anything.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileOptions {
  secret: string;
  token: string;
  /** The visitor's IP (CF-Connecting-IP), passed on as an extra signal. */
  remoteIp?: string | null;
  /** If set, the token must have been issued on this hostname. */
  expectedHostname?: string;
  /** Replaces the global fetch, for tests. */
  fetcher?: (request: Request) => Promise<Response>;
}

export interface TurnstileResult {
  success: boolean;
  /** Turnstile's error codes, or our own: "missing-input", "bad-hostname", "network-error". */
  errorCodes: string[];
}

function readResult(body: unknown): { success: boolean; errorCodes: string[]; hostname?: string } {
  if (typeof body !== "object" || body === null) return { success: false, errorCodes: [] };
  const success = "success" in body && body.success === true;
  const codes = "error-codes" in body ? body["error-codes"] : undefined;
  const errorCodes = Array.isArray(codes)
    ? codes.filter((c): c is string => typeof c === "string")
    : [];
  const hostname =
    "hostname" in body && typeof body.hostname === "string" ? body.hostname : undefined;
  return hostname === undefined ? { success, errorCodes } : { success, errorCodes, hostname };
}

/** Ask Turnstile whether the token is valid. Never throws: failures come back as `success: false`. */
export async function verifyTurnstile(options: TurnstileOptions): Promise<TurnstileResult> {
  const { secret, token, remoteIp, expectedHostname, fetcher } = options;
  if (!secret || !token) return { success: false, errorCodes: ["missing-input"] };
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (remoteIp) form.append("remoteip", remoteIp);
  const request = new Request(TURNSTILE_VERIFY_URL, { method: "POST", body: form });
  try {
    const response = await (fetcher ? fetcher(request) : fetch(request));
    if (!response.ok) return { success: false, errorCodes: [`http-${response.status}`] };
    const result = readResult(await response.json());
    if (result.success && expectedHostname && result.hostname !== expectedHostname) {
      return { success: false, errorCodes: ["bad-hostname"] };
    }
    return { success: result.success, errorCodes: result.errorCodes };
  } catch {
    return { success: false, errorCodes: ["network-error"] };
  }
}
