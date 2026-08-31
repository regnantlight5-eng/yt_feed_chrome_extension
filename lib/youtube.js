/**
 * YouTube URL detection (mirrors the bot's app/yt/urls.py).
 *
 * Returns the 11-char video id for watch/shorts/embed/live/youtu.be URLs,
 * or null for every other page (feeds, channels, search, playlists, ...).
 */
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function isYouTubePage(url) {
  try {
    const host = (new URL(url).hostname || "").toLowerCase();
    return (
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtu.be"
    );
  } catch {
    return false;
  }
}

export function extractVideoId(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = (u.hostname || "").toLowerCase();
  if (host === "youtu.be") {
    const id = (u.pathname.split("/").filter(Boolean)[0] || "");
    return VIDEO_ID_RE.test(id) ? id : null;
  }
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs[0] === "watch") {
      const id = u.searchParams.get("v") || "";
      return VIDEO_ID_RE.test(id) ? id : null;
    }
    if (
      (segs[0] === "shorts" || segs[0] === "embed" || segs[0] === "live" || segs[0] === "v") &&
      segs.length > 1 &&
      VIDEO_ID_RE.test(segs[1])
    ) {
      return segs[1];
    }
  }
  return null;
}

export function videoUrl(videoId) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}