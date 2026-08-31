/**
 * Minimal client for the YouTube Feed Bot HTTP API.
 *
 * The extension never talks to Telegram directly: every request goes to the
 * backend with the user's per-user token (Authorization: Bearer). Error codes
 * are stable and machine-readable; the UI maps them to localized messages.
 */
export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "ApiError";
    this.code = code; // network | timeout | unauthorized | rate_limited | invalid_request | ...
    this.status = status;
  }
}

async function request(base, path, { method = "GET", token, body, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let resp;
  try {
    resp = await fetch(base + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e && e.name === "AbortError") throw new ApiError("timeout", "timeout", 0);
    throw new ApiError("network", (e && e.message) || String(e), 0);
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await resp.json();
  } catch {
    /* non-JSON response body */
  }
  if (!resp.ok) {
    let code = (data && data.error) || "server";
    if (resp.status === 401) code = "unauthorized";
    else if (resp.status === 404) code = "not_found";
    else if (resp.status === 429) code = "rate_limited";
    else if (resp.status >= 500) code = "server";
    throw new ApiError(code, (data && data.message) || `HTTP ${resp.status}`, resp.status);
  }
  return data;
}

export const api = {
  /** Public: liveness + bot username (for the t.me setup link). */
  health: (base) => request(base, "/api/v1/health"),
  /** Auth: the Telegram identity bound to the token. */
  me: (base, token) => request(base, "/api/v1/me", { token }),
  /** Auth: queue a one-shot "send me this video" job. Returns {job_id, status}. */
  send: (base, token, payload) =>
    request(base, "/api/v1/send", { method: "POST", token, body: payload }),
  /** Bot-token admin path: queues the same one-shot job as if the admin sent the URL in chat. */
  sendAdmin: (base, botToken, payload) =>
    request(base, "/api/v1/send-admin", {
      method: "POST",
      token: botToken,
      body: payload,
    }),
  /** Auth: poll a job. Returns {status, error_code?, video_title?}. */
  job: (base, token, jobId) => request(base, `/api/v1/jobs/${jobId}`, { token }),
};