// The pinned web CSS supplies component geometry. Cowork owns colors; map the
// upstream palette at the shadow boundary so drawers and nested forms use the
// same tokens as the rest of the desktop in either appearance.
const palette = {
  'surface': 'fff ffffff fffdf8 fffaf7',
  'surface-secondary': 'f8fafc f8fbff f5f8fb f5f7fb f6f8fb f8f9fc',
  'surface-tertiary': 'f1f5f9 eef2f7 eef0f4 edf0f7',
  'border': 'e2e8f0 dbe3ee dfe3ec e1e4ea dbe3e9 e5e7eb ddd',
  'border-hover': 'cbd5e1',
  'ink-900': '0f172a 172033 111827 171717 111',
  'ink-700': '334155 27324a',
  'ink-600': '475569 64748b 74808c 777',
  'ink-500': '94a3b8',
  'accent': '2563eb 3b82f6 60a5fa 4f46e5 6366f1 818cf8 7868e6',
  'accent-hover': '1e40af',
  'brand-light-content': '1d4ed8 1e3a8a 0369a1 4338ca 3730a3',
  'accent-subtle': 'eff6ff dbeafe e0f2fe eef2ff ebe9ff e8e5ff f5f9ff f7f8ff f8f7ff faf9ff',
  'accent-light': '93c5fd bfdbfe d8d9ef',
  'error-light': 'fef2f2 fee2e2 fecaca fef3f2 fff7f7 fff1f2',
  'warning-light': 'fef3c7 fffbeb fffaeb',
  'success-light': 'dcfce7 ecfdf5 bbF7d0 f0fdf4 ecfdf3',
};
const tokens = new Map<string, string>(Object.entries(palette).flatMap(([name, values]) =>
  values.toLowerCase().split(' ').map(value => [value, `var(--color-${name})`] as const),
));
for (const [token, values] of Object.entries({
  '--workspace-danger': 'b91c1c 991b1b b42318 dc2626',
  '--workspace-warning': '92400e b45309 9a6700',
  '--workspace-success': '047857 166534 15803d 1f7a4d 187344',
})) for (const value of values.split(' ')) tokens.set(value, `var(${token})`);

export function coworkWorkspacePalette(css: string): string {
  return css
    .replace(/((?:^|[;{\s])color:\s*)(?:#fff(?:fff)?|white)(?=\s*[;}!])/gim, '$1var(--color-brand-content)')
    .replace(/#([\da-f]{3,8})\b/gi, (original, value: string) => tokens.get(value.toLowerCase()) ?? original)
    .replace(/rgba\(\s*(?:37,\s*99,\s*235|59,\s*130,\s*246|29,\s*78,\s*216)\s*,\s*([\d.]+)\)/g,
      (_, opacity: string) => `color-mix(in srgb, var(--color-accent) ${Number(opacity) * 100}%, transparent)`)
    .replace(/rgba\(248,\s*250,\s*252,\s*([\d.]+)\)/g,
      (_, opacity: string) => `color-mix(in srgb, var(--color-surface-secondary) ${Number(opacity) * 100}%, transparent)`)
    .replace(/(background(?:-color)?:\s*)white(?=\s*[;}!])/gi, '$1var(--color-surface)');
}
