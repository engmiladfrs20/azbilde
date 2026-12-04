import { OFFLINE_HTML_FILENAME } from './version';

/**
 * Triggers a pure client-side Blob download of the self-contained
 * offline single-file HTML bundle so browser download requests are never
 * intercepted by hosting/preview cookie-check gateways.
 */
export async function downloadStandaloneOfflineHtml(): Promise<void> {
  if (typeof __IS_SINGLE_FILE_BUILD__ !== 'undefined' && __IS_SINGLE_FILE_BUILD__) {
    return;
  }

  const mod = await import('../generated/AsBuilt-MEP-Offline.txt?raw');
  const html = mod.default;

  if (
    !html ||
    !html.startsWith('<!doctype html>') ||
    !html.includes('مستندساز چونساخت تاسیسات') ||
    html.includes('Cookie check')
  ) {
    throw new Error('فایل آفلاین معتبر نیست. لطفاً مجدداً تلاش کنید.');
  }

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = OFFLINE_HTML_FILENAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

