/**
 * 五分典 FiveIdioms — 內建瀏覽器（LINE / FB / IG / WeChat）偵測與外部瀏覽器跳轉輔助
 *
 * 通訊軟體內建 WebView 常限制 Web Speech API 朗讀與背景音訊播放。
 * 透過官方 `?openExternalBrowser=1` 參數與 Android Intent 連結，引導改用 Chrome / Safari 開啟。
 */

export function detectInAppBrowser(ua = "") {
  const s = String(ua || "");
  const isAndroid = /Android/i.test(s);
  const isIOS = /iPhone|iPad|iPod/i.test(s);

  let app = null;
  if (/Line\//i.test(s)) app = "line";
  else if (/FBAN|FBAV|FB_IAB/i.test(s)) app = "facebook";
  else if (/Instagram/i.test(s)) app = "instagram";
  else if (/MicroMessenger/i.test(s)) app = "wechat";

  return {
    isInApp: app !== null,
    app,
    isAndroid,
    isIOS,
  };
}

/** 產生 LINE 專用分享網址（點擊時 LINE 會直接跳開外部預設瀏覽器） */
export function buildLineShareUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.searchParams.set("openExternalBrowser", "1");
  return url.toString();
}

/** 產生 Android 系統喚起外部預設瀏覽器的 Intent URI */
export function buildAndroidIntentUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.searchParams.delete("openExternalBrowser");
  const cleanUrl = url.toString();
  const hostPath = `${url.host}${url.pathname}${url.search}${url.hash}`;
  const fallback = encodeURIComponent(cleanUrl);
  return `intent://${hostPath}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${fallback};end`;
}
