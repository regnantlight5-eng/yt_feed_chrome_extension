/**
 * Options page: backend URL, Telegram connection (token), media settings.
 *
 * Everything is persisted in chrome.storage.local. The token is verified
 * against the backend on Connect; Disconnect clears it locally (the user can
 * additionally revoke it in the bot with /unlink, which also cancels any
 * in-flight requests).
 */
import { t } from "../lib/i18n.js";
import { getSettings, saveSettings, normalizeBackendUrl } from "../lib/storage.js";

const $ = (id) => document.getElementById(id);

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
}

function sendMessage(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function setConnStatus(text, kind) {
  const el = $("opt-conn-status");
  el.textContent = text || "";
  el.className = "conn-status" + (kind ? " " + kind : "");
}

function mediaType() {
  return document.querySelector('input[name="media-type"]:checked').value;
}

function syncQualityVisibility() {
  const type = mediaType();
  $("field-video-quality").classList.toggle("hidden", type !== "video");
  $("field-audio-quality").classList.toggle("hidden", type !== "audio");
}

async function refreshConnectionStatus(settings) {
  if (!settings.token) {
    setConnStatus(t("optStatusNotLinked"), "warn");
    return;
  }
  const verify = await sendMessage({
    type: "verify-token",
    backendUrl: settings.backendUrl,
    token: settings.token,
  });
  if (verify && verify.ok) {
    setConnStatus(t("optStatusLinked", [verify.name]), "ok");
  } else if (verify && verify.code === "unauthorized") {
    setConnStatus(t("optStatusInvalid"), "err");
  } else {
    setConnStatus(t("optStatusUnreachable"), "err");
  }
}

async function init() {
  applyI18n();
  const settings = await getSettings();

  $("opt-backend").value = settings.backendUrl;
  $("opt-token").value = settings.token;
  document.querySelector(`input[name="media-type"][value="${settings.mediaType}"]`).checked = true;
  $("opt-video-quality").value = settings.videoQuality;
  $("opt-audio-quality").value = String(settings.audioBitrateKbps);
  syncQualityVisibility();

  document.querySelectorAll('input[name="media-type"]').forEach((r) => {
    r.addEventListener("change", syncQualityVisibility);
  });

  await refreshConnectionStatus(settings);

  $("opt-connect").addEventListener("click", async () => {
    const backendUrl = normalizeBackendUrl($("opt-backend").value);
    const token = $("opt-token").value.trim();
    $("opt-connect").disabled = true;
    try {
      await saveSettings({ backendUrl, token });
      await refreshConnectionStatus({ backendUrl, token });
    } finally {
      $("opt-connect").disabled = false;
    }
  });

  $("opt-disconnect").addEventListener("click", async () => {
    if (!confirm(t("optDisconnectConfirm"))) return;
    await saveSettings({ token: "", linkedName: "" });
    $("opt-token").value = "";
    setConnStatus(t("optStatusNotLinked"), "warn");
  });

  $("opt-save").addEventListener("click", async () => {
    await saveSettings({
      backendUrl: normalizeBackendUrl($("opt-backend").value),
      mediaType: mediaType(),
      videoQuality: $("opt-video-quality").value,
      audioBitrateKbps: parseInt($("opt-audio-quality").value, 10),
    });
    const saved = $("opt-saved");
    saved.classList.remove("hidden");
    setTimeout(() => saved.classList.add("hidden"), 2000);
  });
}

init();