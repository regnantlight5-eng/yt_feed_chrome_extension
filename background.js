/**
 * YT Feed — background service worker (MV3).
 *
 * Responsibilities:
 *  - context menu on the toolbar icon (right-click → settings)
 *  - "send current video" orchestration: validate the tab, call the backend,
 *    poll the job, and report progress via notifications
 *
 * The popup is only for short UI interactions; all long-running work lives
 * here so the popup can close immediately after a click.
 */
import { t } from "./lib/i18n.js";
import { getSettings } from "./lib/storage.js";
import { extractVideoId, isYouTubePage, videoUrl } from "./lib/youtube.js";
import { api, ApiError } from "./lib/api.js";
import { errorKeyFor } from "./lib/errors.js";

// --------------------------------------------------------------------------- #
// Context menu (right-click on the toolbar icon → settings)
// --------------------------------------------------------------------------- #
function createContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ytfeed-options",
      title: t("ctxOptions"),
      contexts: ["action"],
    });
  });
}

chrome.runtime.onInstalled.addListener(createContextMenu);
chrome.runtime.onStartup.addListener(createContextMenu);

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "ytfeed-options") {
    chrome.runtime.openOptionsPage();
  }
});

// --------------------------------------------------------------------------- #
// Notifications
// --------------------------------------------------------------------------- #
const pendingBotUrl = new Map(); // notification id -> bot URL for the action button

function notify(titleKey, messageKey, type = "info", botUrl = null) {
  const n = {
    type,
    iconUrl: "icons/icon128.png",
    title: t(titleKey),
    message: t(messageKey),
  };
  if (botUrl) {
    n.buttons = [{ title: t("errOpenBot") }];
  }
  chrome.notifications.create("", n, (id) => {
    if (botUrl && id) pendingBotUrl.set(id, botUrl);
  });
}

chrome.notifications.onButtonClicked.addListener((id, index) => {
  const url = pendingBotUrl.get(id);
  pendingBotUrl.delete(id);
  if (url && index === 0) chrome.tabs.create({ url });
});

// --------------------------------------------------------------------------- #
// Send orchestration
// --------------------------------------------------------------------------- #
const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 150; // ~5 minutes of client-side tracking
const MAX_POLL_RETRIES = 10; // transient network errors while polling

/** job_id -> { polls, netFails, processingShown } */
const tracked = new Map();

async function getActiveTabUrl() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && tab.url ? tab.url : null;
}

/**
 * Start sending the current tab's video.
 * Returns a result object the popup can render:
 *   { ok: true, job_id } | { ok: false, code: "no_token"|"not_youtube"|"no_video"|<ApiError.code> }
 */
async function startSend() {
  const settings = await getSettings();
  const url = await getActiveTabUrl();
  if (!url) return { ok: false, code: "not_youtube" };
  if (!isYouTubePage(url)) return { ok: false, code: "not_youtube" };
  const videoId = extractVideoId(url);
  if (!videoId) return { ok: false, code: "no_video" };

  const botToken = (settings.token || "").trim();
  const chatId = String(settings.adminChatId || "").trim();
  if (!botToken || !chatId) return { ok: false, code: "no_token" };

  try {
    const telegramUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const response = await fetch(telegramUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `📺 ${videoUrl(videoId)}`,
        disable_web_page_preview: false,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || !payload.ok) {
      const code = payload && payload.error_code === 401 ? "unauthorized" : "telegram";
      return { ok: false, code, error: payload && payload.description ? payload.description : "" };
    }

    notify("notifSent", "notifSent", "success");
    return { ok: true, job_id: String(Date.now()) };
  } catch (e) {
    return { ok: false, code: "network", error: String(e) };
  }
}

async function pollJob(jobId) {
  const entry = tracked.get(jobId);
  if (!entry) return;
  const settings = await getSettings();
  let job;
  try {
    job = await api.job(settings.backendUrl, settings.token, jobId);
    entry.netFails = 0;
  } catch (e) {
    // Transient network hiccup while polling: retry a few times, then stop
    // tracking (the job keeps running server-side and will still be delivered).
    entry.netFails += 1;
    if (entry.netFails >= MAX_POLL_RETRIES) {
      finishJob(jobId, "timeout");
    } else {
      setTimeout(() => pollJob(jobId), POLL_INTERVAL_MS * 2);
    }
    return;
  }

  if (job.status === "delivered") {
    finishJob(jobId, "sent");
    return;
  }
  if (job.status === "failed") {
    finishJob(jobId, "failed", job.error_code);
    return;
  }
  if (job.status === "cancelled") {
    finishJob(jobId, "cancelled");
    return;
  }

  // queued / processing
  entry.polls += 1;
  if (job.status === "processing" && !entry.processingShown) {
    entry.processingShown = true;
    notify("notifProcessing", "notifProcessing");
  }
  if (entry.polls >= MAX_POLLS) {
    finishJob(jobId, "timeout");
    return;
  }
  setTimeout(() => pollJob(jobId), POLL_INTERVAL_MS);
}

function finishJob(jobId, outcome, errorCode) {
  tracked.delete(jobId);
  let titleKey, messageKey, type, botUrl = null;
  if (outcome === "sent") {
    titleKey = messageKey = "notifSent";
    type = "success";
  } else if (outcome === "cancelled") {
    titleKey = messageKey = "notifCancelled";
    type = "info";
  } else if (outcome === "timeout") {
    titleKey = "notifTimeout";
    messageKey = "notifTimeout";
    type = "info";
  } else {
    titleKey = "notifFailed";
    messageKey = errorKeyFor(errorCode);
    type = "error";
    if (errorCode === "not_started" || errorCode === "blocked") {
      // Offer a button to open the bot so the user can press Start/unblock.
      const settings = getSettings();
      settings.then((s) => {
        api.health(s.backendUrl)
          .then((h) => {
            if (h.bot_username) {
              botUrl = `https://t.me/${h.bot_username}`;
              notify(titleKey, messageKey, type, botUrl);
            }
          })
          .catch(() => notify(titleKey, messageKey, type));
        return;
      });
      return;
    }
  }
  notify(titleKey, messageKey, type, botUrl);
}

// --------------------------------------------------------------------------- #
// Messaging with the popup / options page
// --------------------------------------------------------------------------- #
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case "send-current": {
          sendResponse(await startSend());
          break;
        }
        case "get-bot-username": {
          const settings = await getSettings();
          const botToken = (settings.token || "").trim();
          if (!botToken) {
            sendResponse({ ok: false, bot_username: "" });
            break;
          }
          try {
            const response = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
              method: "POST",
            });
            const payload = await response.json().catch(() => null);
            const username = payload && payload.ok ? payload.result?.username || "" : "";
            sendResponse({ ok: !!(payload && payload.ok), bot_username: username });
          } catch {
            sendResponse({ ok: false, bot_username: "" });
          }
          break;
        }
        case "verify-token": {
          const token = (msg && msg.token ? msg.token : (await getSettings()).token || "").trim();
          if (!token) {
            sendResponse({ ok: false, code: "unauthorized" });
            break;
          }
          try {
            const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
              method: "POST",
            });
            const payload = await response.json().catch(() => null);
            if (!payload || !payload.ok) {
              sendResponse({ ok: false, code: "unauthorized" });
              break;
            }
            const name = payload.result?.username || payload.result?.first_name || "admin";
            sendResponse({ ok: true, name });
          } catch {
            sendResponse({ ok: false, code: "network" });
          }
          break;
        }
        default:
          sendResponse({ ok: false, code: "unknown_message" });
      }
    } catch (e) {
      sendResponse({ ok: false, code: "generic", error: String(e) });
    }
  })();
  return true; // keep the message channel open for the async response
});