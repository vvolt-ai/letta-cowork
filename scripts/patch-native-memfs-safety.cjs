'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {applyCodexPatch,restoreCodexPatch} = require('./native-codex-patch.cjs');
const {applyNativeChildToolPatch,restoreNativeChildToolPatch} = require('./native-child-tool-patch.cjs');
const VERSION = '0.34.120';
const STOCK_SHA256 = '7079560302ad8f7519b908845e7e104282e248d6007f1b6e80017c929d26bf7c';
// Upstream now patches dist/letta.js, not the exported runtime payload.
// Its Node and Bun install environments therefore retain the same payload hash.
const BUN_STOCK_SHA256 = STOCK_SHA256;
const STOCK_SHA256S = Object.freeze([STOCK_SHA256, BUN_STOCK_SHA256]);
const NEEDLE = 'await removeRefusedCheckout(agentId, err);';
const START = '/* COWORK_MEMFS_PRESERVE_V1_START */';
const END = '/* COWORK_MEMFS_PRESERVE_V1_END */';
const VALUE = 'if (process.env.VERA_MANAGED_MEMFS_PRESERVE !== "1") await removeRefusedCheckout(agentId, err);';
const hash = text => createHash('sha256').update(text).digest('hex');
function prepareSource(source, version) {
  if (version !== VERSION) throw Error('MEMFS_SAFETY_UNSUPPORTED_CODE_VERSION');
  source = restoreNativeChildToolPatch(restoreCodexPatch(source));
  let original = source;
  const start = source.indexOf(START), end = source.indexOf(END);
  if (start >= 0 || end >= 0) {
    if (start < 0 || end < start || source.indexOf(START,start+START.length)>=0 || source.indexOf(END,end+END.length)>=0) throw Error('MEMFS_SAFETY_AMBIGUOUS_PATCH');
    if (source.slice(start+START.length,end) !== '\n'+VALUE+'\n') throw Error('MEMFS_SAFETY_PATCH_CONTENT_MISMATCH');
    original = source.slice(0,start) + NEEDLE + source.slice(end+END.length);
  }
  const observed = hash(original), sites = original.split(NEEDLE).length - 1;
  if (!STOCK_SHA256S.includes(observed) || sites !== 1) throw Error('MEMFS_SAFETY_BUNDLE_FINGERPRINT_MISMATCH: version='+version+' sha256='+observed+' refusalSites='+sites+'; expected a pinned Node or upstream Bun launcher bundle.');
  return applyNativeChildToolPatch(applyCodexPatch(original.replace(NEEDLE, START+'\n'+VALUE+'\n'+END)));
}
function main() {
  const cli = require.resolve('@letta-ai/letta-code', {paths:[path.join(__dirname,'..')]});
  const modules = path.join(fs.realpathSync(path.join(__dirname,'..')),'node_modules')+path.sep;
  if (!fs.realpathSync(cli).startsWith(modules) || fs.lstatSync(cli).isSymbolicLink()) throw Error('MEMFS_SAFETY_NONLOCAL_BUNDLE');
  const version = JSON.parse(fs.readFileSync(path.join(path.dirname(cli),'package.json'),'utf8')).version;
  const source = fs.readFileSync(cli,'utf8'), prepared = prepareSource(source,version);
  if (source !== prepared) fs.writeFileSync(cli,prepared);
  if (prepareSource(fs.readFileSync(cli,'utf8'),version) !== prepared) throw Error('MEMFS_SAFETY_READBACK_FAILED');
  console.log('Native MemFS preservation verified for Letta Code '+version+'; access-refusal disabling remains unchanged.');
}
if (require.main === module) main();
module.exports = {prepareSource,VERSION,STOCK_SHA256,BUN_STOCK_SHA256,STOCK_SHA256S,NEEDLE,START,END,VALUE};
