export const MISSING_BRIDGE_MESSAGE =
  'الواجهة محتاجة تشتغل جوه التطبيق. شغّل npm run electron:dev';

/**
 * Ensures the Electron IPC bridge (`window.api`) is available.
 * Throws a clear Arabic error when opened in a standalone browser.
 */
export function requireBridge() {
  if (typeof window === 'undefined' || !window.api) {
    throw new Error(MISSING_BRIDGE_MESSAGE);
  }
  return window.api;
}
