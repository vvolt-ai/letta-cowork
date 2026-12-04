/** Explicit tool-supplied display text only; do not summarize raw commands. */
export function toolDescription(input: unknown): string | undefined {
  try {
    const fields = typeof input === 'string' ? JSON.parse(input) : input;
    if (
      fields &&
      typeof fields === 'object' &&
      'description' in fields &&
      typeof fields.description === 'string'
    )
      return fields.description.trim().slice(0, 120) || undefined;
  } catch {
    /* Partial arguments or unstructured input have no display text. */
  }
  return undefined;
}
