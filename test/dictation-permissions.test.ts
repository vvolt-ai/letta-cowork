import { expect, test } from 'bun:test';
import type { Session, WebContents } from 'electron';
import { restrictDictationMedia } from '../src/electron/main/dictation-permissions';

test('only the Cowork main document can open its microphone', () => {
  let check: NonNullable<Parameters<Session['setPermissionCheckHandler']>[0]> | undefined;
  let request: NonNullable<Parameters<Session['setPermissionRequestHandler']>[0]> | undefined;
  const owner = { session: {
    setPermissionCheckHandler(handler: typeof check) { check = handler; },
    setPermissionRequestHandler(handler: typeof request) { request = handler; },
  } } as unknown as WebContents;
  const guest = {} as WebContents;
  const requestingUrl = 'file:///fixture/app.asar/dist-react/index.html';
  restrictDictationMedia(owner, requestingUrl);
  if (!check || !request) throw Error('Permission handlers were not installed');
  const appFrame = { requestingUrl, isMainFrame: true };
  expect(check(owner, 'media', 'file://', { ...appFrame, mediaType: 'audio' })).toBe(true);
  expect(check(guest, 'media', 'file://', { ...appFrame, mediaType: 'audio' })).toBe(false);
  expect(check(owner, 'media', 'file://', { ...appFrame, isMainFrame: false, mediaType: 'audio' })).toBe(false);
  expect(check(owner, 'media', 'file://', { ...appFrame, mediaType: 'video' })).toBe(false);
  const decide = (mediaTypes: ('audio' | 'video')[], url = requestingUrl) => {
    let granted: boolean | undefined;
    request!(owner, 'media', result => { granted = result; }, { ...appFrame, requestingUrl: url, mediaTypes });
    return granted;
  };
  expect(decide(['audio'])).toBe(true);
  expect(decide(['audio', 'video'])).toBe(false);
  expect(decide(['audio'], 'https://other.example/')).toBe(false);
});
