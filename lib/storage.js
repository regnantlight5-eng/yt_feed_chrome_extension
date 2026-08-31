/**
 * Persistent user settings (chrome.storage.local).
 *
 * The API token is the user's own credential for the backend (issued by the
 * Telegram bot via /link). It is stored locally like any other app setting;
 * the backend only ever sees it in the Authorization header.
 */
const DEFAULTS = {
  backendUrl: "http://localhost:8787",
  token: "8665421185:AAG2mc4ST3Ze4PqHy9U8UzithzKQZfNTY8g",
  adminChatId: "487676560",
  linkedName: "Admin",
  mediaType: "video", // "video" | "audio"
  videoQuality: "best", // "best" | "1080p" | "720p" | "480p" | "360p" | "240p"
  audioBitrateKbps: 320, // 320 | 192 | 128
};

export async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

export async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
  return getSettings();
}

export function normalizeBackendUrl(url) {
  let u = (url || "").trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = "http://" + u;
  return u.replace(/\/+$/, "");
}