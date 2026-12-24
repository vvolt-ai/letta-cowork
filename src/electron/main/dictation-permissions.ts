import type { WebContents } from 'electron';

export function restrictDictationMedia(contents: WebContents, appUrl: string) {
  const isAppFrame = (sender: WebContents | null, main: boolean, url?: string) =>
    sender === contents && main && url?.split(/[?#]/, 1)[0] === appUrl;

  contents.session.setPermissionCheckHandler((sender, permission, _origin, details) =>
    permission !== 'media' || (details.mediaType === 'audio' &&
      isAppFrame(sender, details.isMainFrame, details.requestingUrl)),
  );
  contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    // Preserve Electron's default handling of unrelated permissions.
    if (permission !== 'media') { callback(true); return; }
    callback(isAppFrame(sender, details.isMainFrame, details.requestingUrl) &&
      'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio');
  });
}
