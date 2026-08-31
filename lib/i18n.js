/**
 * i18n helper over chrome.i18n.
 *
 * All user-facing strings live in _locales/<lang>/messages.json; the browser
 * picks the best language automatically (English is the fallback, set via
 * "default_locale" in the manifest). `subs` is an array of $1..$9 values.
 */
export function t(key, subs) {
  const msg = subs ? chrome.i18n.getMessage(key, subs) : chrome.i18n.getMessage(key);
  return msg || key;
}