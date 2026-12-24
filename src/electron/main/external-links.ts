import type { WebContents } from 'electron';

/** Use the OS browser for web links that would open a new Cowork window. */
export function routeExternalLinks(
  contents: WebContents,
  workspaceUrl: string,
  openExternal: (url: string) => Promise<void>,
): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (contents.getURL().split(/[?#]/, 1)[0] === workspaceUrl && /^https?:\/\//i.test(url)) {
      const destination = URL.parse(url);
      if (destination && !destination.username && !destination.password) {
        void openExternal(destination.href).catch(() => {
          // A link can contain private query parameters; never log its address.
          console.warn('[external-links] Could not open the system browser');
        });
      }
    }
    return { action: 'deny' };
  });
}
