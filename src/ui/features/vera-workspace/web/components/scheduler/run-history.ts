import type { WebhookDelivery } from './types';

/** Keep latest results first without mutating API snapshots or shuffling ties. */
export function newestFirst<T>(items: readonly T[], timestamp: (item: T) => string): T[] {
  return items.map((item, index) => {
    const parsed = Date.parse(timestamp(item));
    return { item, index, time: Number.isFinite(parsed) ? parsed : -Infinity };
  }).sort((a, b) => a.time === b.time ? a.index - b.index : a.time > b.time ? -1 : 1)
    .map(({ item }) => item);
}

export function deliveryOverview(deliveries: readonly WebhookDelivery[]): string {
  const pending = deliveries.filter(item => item.status === 'queued' || item.status === 'running').length;
  const review = deliveries.filter(item => item.status === 'failed' || item.status === 'uncertain').length;
  return [pending ? `${pending} pending` : '', review ? `${review} need review` : ''].filter(Boolean).join(' · ');
}
