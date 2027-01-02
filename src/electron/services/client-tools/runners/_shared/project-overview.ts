import { constants, lstatSync, promises as fs } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const LOCKFILES = [
  ['bun', 'bun.lock', 'bun.lockb'],
  ['pnpm', 'pnpm-lock.yaml'],
  ['yarn', 'yarn.lock'],
  ['npm', 'package-lock.json', 'npm-shrinkwrap.json'],
] as const;
const IMPORTANT_DIRS = ['src', 'app', 'lib', 'test', 'tests', 'docs', 'scripts', 'packages', 'services', 'apps'];
const CONFIG_FILES = [
  'package.json', 'tsconfig.json', 'vite.config.ts', 'vite.config.js', 'nest-cli.json',
  'electron-builder.json', 'eslint.config.js', 'pyproject.toml', 'requirements.txt',
  'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'Makefile', 'Dockerfile',
];
const ENTRYPOINTS = [
  'src/main.ts', 'src/index.ts', 'src/main.tsx', 'src/index.tsx', 'src/main.js', 'src/index.js',
  'src/app.ts', 'src/main.py', 'src/main.rs', 'main.ts', 'index.ts', 'main.py', 'main.go',
];
const MAX_MANIFEST_BYTES = 256 * 1024;

function isFile(path: string): boolean {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

function lockfile(root: string, boundary: string) {
  for (let current = root; ; current = dirname(current)) {
    for (const [manager, ...names] of LOCKFILES) {
      const file = names.find(name => isFile(join(current, name)));
      if (file) return { manager, file: join(current, file) };
    }
    if (current === boundary || dirname(current) === current) return undefined;
  }
}

export function detectPackageManager(root: string, boundary = root): string {
  return lockfile(root, boundary)?.manager ?? 'unknown';
}

export function inferFrameworks(pkg: Record<string, unknown> | undefined, root: string): string[] {
  const deps = { ...object(pkg?.dependencies), ...object(pkg?.devDependencies) };
  const frameworks = new Set<string>();
  if (deps.electron) frameworks.add('Electron');
  if (deps.react) frameworks.add('React');
  if (deps.vite || isFile(join(root, 'vite.config.ts')) || isFile(join(root, 'vite.config.js'))) frameworks.add('Vite');
  if (deps['@nestjs/core'] || isFile(join(root, 'nest-cli.json'))) frameworks.add('NestJS');
  if (deps.jest || pkg?.jest) frameworks.add('Jest');
  if (deps.typescript || isFile(join(root, 'tsconfig.json'))) frameworks.add('TypeScript');
  if (deps.typeorm) frameworks.add('TypeORM');
  return [...frameworks];
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

async function readManifest(root: string) {
  const path = join(root, 'package.json');
  try {
    const stat = await fs.lstat(path);
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return { status: 'skipped' as const };
    const handle = await fs.open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size > MAX_MANIFEST_BYTES || opened.dev !== stat.dev || opened.ino !== stat.ino)
        return { status: 'skipped' as const };
      const buffer = Buffer.alloc(MAX_MANIFEST_BYTES + 1);
      let total = 0;
      while (total < buffer.length) {
        const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total > MAX_MANIFEST_BYTES) return { status: 'skipped' as const };
      const pkg = object(JSON.parse(buffer.subarray(0, total).toString('utf8')));
      return pkg ? { status: 'read' as const, pkg } : { status: 'invalid' as const };
    } finally {
      await handle.close();
    }
  } catch (error) {
    return {
      status: error instanceof SyntaxError ? 'invalid' as const
        : (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' as const : 'unavailable' as const,
    };
  }
}

/** Fresh, bounded filesystem evidence only. Never execute scripts or read a source tree. */
export async function detectProjectOverview(root: string, repoRoot: string, includeScripts: boolean) {
  const [manifest, entries] = await Promise.all([readManifest(root), fs.readdir(root, { withFileTypes: true })]);
  const files = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  const dirs = new Set(entries.filter(entry => entry.isDirectory()).map(entry => entry.name));
  const { pkg } = manifest;
  const configFiles = CONFIG_FILES.filter(file => files.has(file));
  const manager = lockfile(root, repoRoot);
  const likelyEntrypoints = (await Promise.all(ENTRYPOINTS.map(async file => {
    if (!file.includes('/')) return files.has(file) ? file : undefined;
    if (!dirs.has('src')) return undefined;
    const path = join(root, file);
    const stat = await fs.lstat(path).catch(() => undefined);
    return stat?.isFile() && await fs.realpath(path).catch(() => undefined) === path ? file : undefined;
  }))).filter((file): file is string => file !== undefined);
  const allScripts = includeScripts ? Object.entries(object(pkg?.scripts) ?? {}).sort(([a], [b]) => a.localeCompare(b)) : [];
  const scripts = allScripts.filter(([name, command]) => name.length <= 100 && typeof command === 'string' && command.length <= 300).slice(0, 30);
  const name = typeof pkg?.name === 'string' && pkg.name.trim() ? pkg.name.slice(0, 200) : basename(root);
  return {
    overview: {
      source: 'detected_from_project_files',
      name,
      ...(typeof pkg?.version === 'string' ? { version: pkg.version.slice(0, 80) } : {}),
      ...(typeof pkg?.description === 'string' ? { description: pkg.description.slice(0, 400) } : {}),
      packageManifest: manifest.status,
      packageManager: manager?.manager ?? 'unknown',
      ...(manager ? { packageManagerSource: manager.file } : {}),
      frameworks: inferFrameworks(pkg, root),
      importantDirs: IMPORTANT_DIRS.filter(dir => dirs.has(dir)),
      configFiles,
      likelyEntrypoints,
      ...(includeScripts && scripts.length !== allScripts.length ? { scriptsTruncated: true } : {}),
    },
    entries: entries.map(entry => entry.name).sort().slice(0, 80),
    scripts: includeScripts && pkg ? Object.fromEntries(scripts) : undefined,
  };
}
