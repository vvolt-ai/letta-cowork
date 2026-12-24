export const MAX_FAVORITE_AGENTS = 500;
export const hasFavoriteScope = (scope: string) => Boolean(scope && scope !== ':');

const storageKey = (scope: string) => `cowork.agent-favorites.v1:${encodeURIComponent(scope)}`;

function normalizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200))]
    .slice(0, MAX_FAVORITE_AGENTS);
}

export function readAgentFavorites(storage: Pick<Storage, 'getItem'> | undefined, scope: string): string[] {
  if (!hasFavoriteScope(scope)) return [];
  try {
    return normalizeIds(JSON.parse(storage?.getItem(storageKey(scope)) ?? '[]'));
  } catch {
    return [];
  }
}

export function writeAgentFavorites(storage: Pick<Storage, 'setItem'> | undefined, scope: string, ids: string[]): boolean {
  if (!storage || !hasFavoriteScope(scope)) return false;
  try {
    storage.setItem(storageKey(scope), JSON.stringify(normalizeIds(ids)));
    return true;
  } catch {
    return false;
  }
}
