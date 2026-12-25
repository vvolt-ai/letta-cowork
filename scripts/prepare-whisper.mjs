import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Local whisper.cpp setup requires Apple Silicon macOS.');
const library = '/opt/homebrew/opt/whisper.cpp';
if (!(await stat(`${library}/include/whisper.h`).catch(() => null))?.isFile()) {
  throw Error('Homebrew whisper.cpp is required. Install it separately, then rerun preparation.');
}
if (!(await stat('/opt/homebrew/opt/ggml/libexec/libggml-cpu-apple_m1.so').catch(() => null))?.isFile()) {
  throw Error('The installed Homebrew GGML does not have the Apple Silicon baseline CPU backend required by this pilot.');
}
const root = new URL('../.cowork-whisper.local/', import.meta.url);
const target = name => fileURLToPath(new URL(name, root));
const source = fileURLToPath(new URL('native/cowork-whisper.cpp', import.meta.url));
const model = 'ggml-tiny.en-q5_1.bin';
const revision = '5359861c739e955e79d9a303bcbc70fb988958b1';
const digest = 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b';
const validModel = async path => {
  if ((await stat(path).catch(() => null))?.size !== 32166155) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex') === digest;
};
await mkdir(root, { recursive: true });
const stagedModel = target(`${model}.${process.pid}`);
const stagedHelper = target(`cowork-whisper.${process.pid}`);
try {
  if (!(await validModel(target(model)))) {
    execFileSync('/usr/bin/curl', ['--fail', '--location', '--proto', '=https', '--proto-redir', '=https',
      '--max-filesize', '32166155', '--max-time', '120', '--output', stagedModel,
      `https://huggingface.co/ggerganov/whisper.cpp/resolve/${revision}/${model}`], { stdio: 'inherit' });
    if (!(await validModel(stagedModel))) throw Error('The downloaded whisper.cpp model did not match its pinned SHA-256.');
    await rename(stagedModel, target(model));
  }
  execFileSync('/usr/bin/xcrun', ['clang++', '-arch', 'arm64', '-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror',
    '-I', `${library}/include`, '-I', '/opt/homebrew/include', source,
    '-L', `${library}/lib`, '-lwhisper', '-L', '/opt/homebrew/opt/ggml/lib', '-lggml', '-o', stagedHelper], { stdio: 'inherit' });
  const ready = execFileSync(stagedHelper, [target(model)], {
    input: Buffer.alloc(0), timeout: 15_000, env: { LANG: 'en_US.UTF-8' }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  if (!ready.equals(Buffer.alloc(4))) throw Error('whisper.cpp helper did not return its ready receipt.');
  await rename(stagedHelper, target('cowork-whisper'));
  console.log('whisper.cpp prepared. Run bun run dev and enable the mic in Discuss live.');
} finally {
  await Promise.all([rm(stagedModel, { force: true }), rm(stagedHelper, { force: true })]);
}
