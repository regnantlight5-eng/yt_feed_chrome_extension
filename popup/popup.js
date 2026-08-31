/**
 * Popup: short-lived UI only.
 *
 * - No token yet  -> setup view (backend URL + token + instructions).
 * - Token present -> show the detected video + a Send button. Clicking Send
 *   hands the long-running work to the background worker and closes the
 *   popup; progress is reported via notifications.
 */
import { t } from "../lib/i18n.js";
import { getSettings, saveSettings, normalizeBackendUrl } from "../lib/storage.js";
import { extractVideoId, isYouTubePage } from "../lib/youtube.js";
import { errorText } from "../lib/errors.js";

const $ = (id) => document.getElementById(id);

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
}

function sendMessage(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function show(viewId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
  $(viewId).classList.remove("hidden");
}

// --------------------------------------------------------------------------- #
// Setup view
// --------------------------------------------------------------------------- #
async function renderSetup(settings, tabUrl) {
  show("view-setup");
  $("setup-backend").value = settings.backendUrl;

  // Resolve the bot's t.me link from the backend (not hardcoded).
  const res = await sendMessage({ type: "get-bot-username" });
  const link = $("setup-bot-link");
  if (res && res.ok && res.bot_username) {
    link.href = `https://t.me/${res.bot_username}`;
  } else {
    // Backend unreachable: keep the link visible but inert.
    link.removeAttribute("href");
    link.style.opacity = "0.5";
  }

  $("setup-open-options").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  $("setup-connect").addEventListener("click", async () => {
    const backendUrl = normalizeBackendUrl($("setup-backend").value);
    const token = $("setup-token").value.trim();
    const errEl = $("setup-error");
    errEl.classList.add("hidden");
    if (!backendUrl || !token) {
      errEl.textContent = t("setupErrorGeneric");
      errEl.classList.remove("hidden");
      return;
    }
    const btn = $("setup-connect");
    btn.disabled = true;
    btn.textContent = t("setupConnecting");
    try {
      await saveSettings({ backendUrl, token });
      const verify = await sendMessage({ type: "verify-token", backendUrl, token });
      if (verify && verify.ok) {
        // Connected: remember the identity and immediately process the
        // current video if it is a YouTube video page.
        await saveSettings({ linkedName: verify.name });
        const videoId = tabUrl ? extractVideoId(tabUrl) : null;
        if (videoId) {
          await sendMessage({ type: "send-current" });
        }
        window.close();
        return;
      }
      const code = verify && verify.code;
      errEl.textContent =
        code === "unauthorized"
          ? t("setupErrorInvalidToken")
          : code === "network" || code === "timeout" || code === "server"
            ? t("setupErrorNoBackend")
            : t("setupErrorGeneric");
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = t("setupConnect");
    }
  });
}

// --------------------------------------------------------------------------- #
// Main view
// --------------------------------------------------------------------------- #
function renderMain(settings, tabUrl) {
  show("view-main");
  $("main-status").textContent = t("linkedAs", [settings.linkedName || "?"]);

  const errEl = $("main-error");
  const videoBox = $("main-video");
  const btn = $("send-button");
  errEl.classList.add("hidden");

  if (!tabUrl || !isYouTubePage(tabUrl)) {
    videoBox.classList.add("hidden");
    errEl.textContent = t("notYouTube");
    errEl.classList.remove("hidden");
    btn.disabled = true;
    return;
  }
  const videoId = extractVideoId(tabUrl);
  if (!videoId) {
    videoBox.classList.add("hidden");
    errEl.textContent = t("noVideo");
    errEl.classList.remove("hidden");
    btn.disabled = true;
    return;
  }

  videoBox.classList.remove("hidden");
  btn.disabled = false;
  // The tab title is the best available label for the current video.
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    $("main-video-title").textContent = (tab && tab.title) || videoId;
  });

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = t("sendButtonWorking");
    const result = await sendMessage({ type: "send-current" });
    if (result && result.ok) {
      // The background worker now owns the flow (notifications).
      window.close();
      return;
    }
    const code = result ? result.code : "generic";
    if (code === "no_token") {
      const s = await getSettings();
      renderSetup(s, tabUrl);
      return;
    }
    btn.disabled = false;
    btn.textContent = t("sendButton");
    errEl.textContent =
      code === "not_youtube"
        ? t("notYouTube")
        : code === "no_video"
          ? t("noVideo")
          : errorText(code);
    errEl.classList.remove("hidden");
  });
}

// --------------------------------------------------------------------------- #
// Init
// --------------------------------------------------------------------------- #
applyI18n();
(async () => {
  const settings = await getSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab && tab.url ? tab.url : null;
  if (settings.token) {
    renderMain(settings, tabUrl);
  } else {
    renderSetup(settings, tabUrl);
  }
})();