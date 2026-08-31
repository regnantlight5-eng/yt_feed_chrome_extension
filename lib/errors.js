/**
 * Mapping of backend error codes to localized message keys.
 * Shared by the background worker (notifications) and the popup (inline
 * error display) so both surfaces show the same wording.
 */
import { t } from "./i18n.js";

export function errorKeyFor(code) {
  switch (code) {
    case "invalid_url":
    case "invalid_request":
      return "errInvalidUrl";
    case "too_large":
      return "errTooLarge";
    case "blocked":
      return "errBlocked";
    case "not_started":
      return "errNotStarted";
    case "download_failed":
      return "errDownloadFailed";
    case "video_unavailable":
      return "errVideoUnavailable";
    case "youtube_unavailable":
      return "errYoutubeUnavailable";
    case "rate_limited":
    case "too_many_active":
      return "errRateLimited";
    case "unauthorized":
      return "errUnauthorized";
    case "server":
      return "errServer";
    case "network":
    case "timeout":
      return "errNetwork";
    default:
      return "errGeneric";
  }
}

/** Localized user-facing text for a backend error code. */
export function errorText(code) {
  return t(errorKeyFor(code));
}