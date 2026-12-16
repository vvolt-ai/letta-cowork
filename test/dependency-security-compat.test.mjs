import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, readFile, rm, access, copyFile, chmod } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'));
const gypRequire = createRequire(require.resolve('node-gyp/package.json'));
const codeRequire = createRequire(require.resolve('@letta-ai/letta-code'));

test('Node-standard attachment multipart preserves metadata and bytes without a network request', async () => {
  const form = new FormData();
  form.append(
    'attach',
    new File([Buffer.from('synthetic attachment')], 'fixture.txt', { type: 'text/plain' }),
  );
  const request = new Request('https://fixture.invalid', { method: 'POST', body: form });
  const decoded = (await request.formData()).get('attach');
  assert.equal(decoded.name, 'fixture.txt');
  assert.equal(decoded.type, 'text/plain');
  assert.equal(await decoded.text(), 'synthetic attachment');
});

test('actual packaging/rebuild consumers resolve the reviewed archive security release', () => {
  for (const consumer of [builderRequire, gypRequire]) {
    assert.equal(consumer('tar/package.json').version, '7.5.24');
    const tar = consumer('tar');
    assert.equal(typeof tar.create, 'function');
    assert.equal(typeof tar.extract, 'function');
  }
  assert.equal(codeRequire('cross-spawn/package.json').version, '7.1.2');
});

test('patched cross-spawn preserves literal arguments on the current host', () => {
  const args = ['space separated', '"quoted"', 'back\\slash', 'semi;colon', 'amp&ersand'];
  const result = codeRequire('cross-spawn').sync(
    process.execPath,
    ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', ...args],
    { encoding: 'utf8', shell: false },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), args);
});

test('compatible tar patch retains node-gyp file and streaming header extraction APIs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cowork-tar-header-'));
  try {
    const tar = gypRequire('tar');
    const source = join(root, 'source');
    await mkdir(join(source, 'include/node'), { recursive: true });
    await writeFile(
      join(source, 'include/node/node_version.h'),
      '#define FIXTURE_NODE_VERSION 1\n',
    );
    const archive = join(root, 'headers.tar.gz');
    await tar.create({ cwd: source, file: archive, gzip: true, prefix: 'node-fixture' }, [
      'include',
    ]);
    for (const mode of ['file', 'stream']) {
      const cwd = join(root, mode);
      await mkdir(cwd);
      const options = { cwd, strip: 1, filter: (path) => path.endsWith('.h') };
      if (mode === 'file') await tar.extract({ ...options, file: archive });
      else await pipeline(createReadStream(archive), tar.extract(options));
      assert.equal(
        await readFile(join(cwd, 'include/node/node_version.h'), 'utf8'),
        '#define FIXTURE_NODE_VERSION 1\n',
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('actual app-builder archive helper creates a readable prefixed tar.gz without downloads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cowork-builder-archive-'));
  const sevenZip = builderRequire('./out/toolsets/7zip.js');
  const original = sevenZip.getPath7za;
  // Use only the already-installed executable, never a toolset download or signer.
  try {
    const executable = join(root, process.platform === 'win32' ? '7za.exe' : '7za');
    await copyFile(require('7zip-bin').path7za, executable);
    await chmod(executable, 0o700);
    sevenZip.getPath7za = async () => executable;
    const source = join(root, 'source');
    await mkdir(source);
    await writeFile(join(source, 'fixture.txt'), 'synthetic package payload');
    const output = join(root, 'fixture-app.tar.gz');
    await builderRequire('./out/targets/archive.js').tar({
      compression: 'normal',
      format: 'tar.gz',
      outFile: output,
      dirToArchive: source,
      isMacApp: false,
      tempDirManager: { getTempFile: async () => join(root, 'staging.tar') },
    });
    const extracted = join(root, 'extracted');
    await mkdir(extracted);
    await builderRequire('tar').extract({ cwd: extracted, file: output });
    assert.equal(
      await readFile(join(extracted, 'fixture-app/fixture.txt'), 'utf8'),
      'synthetic package payload',
    );
  } finally {
    sevenZip.getPath7za = original;
    await rm(root, { recursive: true, force: true });
  }
});

test('archive extraction cannot write a relative-prefix entry outside its temporary destination', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cowork-tar-containment-'));
  try {
    const tar = gypRequire('tar');
    const source = join(root, 'source'),
      cwd = join(root, 'destination');
    await mkdir(source);
    await mkdir(cwd);
    await writeFile(join(source, 'fixture.txt'), 'synthetic containment fixture');
    const archive = join(root, 'relative.tar');
    await tar.create({ cwd: source, file: archive, prefix: '../outside' }, ['fixture.txt']);
    await tar.extract({ cwd, file: archive, onwarn() {} });
    await assert.rejects(access(join(root, 'outside/fixture.txt')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
