/**
 * When the opening logo (splash) is shown: once per browser tab, before the first
 * paint, so a reload in the same tab goes straight to the app. `?splash=1` forces it
 * (for recording the promotional video) and `?splash=0` skips it (screen captures).
 */

export const SPLASH_SESSION_KEY = "tsumugu-splash-seen";

/** Total time on screen; the fade-out takes the last SPLASH_FADE_MS. */
export const SPLASH_MS = 2600;
export const SPLASH_FADE_MS = 600;
/** With reduced motion: a short, still logo. */
export const SPLASH_REDUCED_MS = 900;

/**
 * Inline script for <head>: marks <html data-splash="skip"> before the first paint
 * when the splash should not show, and remembers that it was shown in this tab.
 */
export const SPLASH_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get("splash");var seen=sessionStorage.getItem("${SPLASH_SESSION_KEY}");if(q==="0"||(q!=="1"&&seen)){document.documentElement.setAttribute("data-splash","skip");return}sessionStorage.setItem("${SPLASH_SESSION_KEY}","1")}catch(e){document.documentElement.setAttribute("data-splash","skip")}})();`;
