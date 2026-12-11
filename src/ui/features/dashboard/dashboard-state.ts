/** Reject app/file/data/javascript URLs and credential-bearing external links. */
export function dashboardUrl(value: string): string {
  try {
    if (
      [...value].some(
        (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
      )
    )
      return '';
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}

/** Results from superseded reads/mutations must never replace newer UI state. */
export class DashboardRequestGate {
  private generation = 0;
  next() {
    return ++this.generation;
  }
  current(request: number) {
    return request === this.generation;
  }
  invalidate() {
    this.generation++;
  }
}
