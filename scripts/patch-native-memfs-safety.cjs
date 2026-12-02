'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const VERSION = '0.34.73';
const STOCK_SHA256 = 'f1450dd7df2c5eed2417aa7e908131029eb529ec5c8d5b02e0b0a93644e29f86';
const NEEDLE = 'await removeRefusedCheckout(agentId, err);';
const START = '/* COWORK_MEMFS_PRESERVE_V1_START */';
const END = '/* COWORK_MEMFS_PRESERVE_V1_END */';
const VALUE = 'if (process.env.VERA_MANAGED_MEMFS_PRESERVE !== "1") await removeRefusedCheckout(agentId, err);';
const hash = text => createHash('sha256').update(text).digest('hex');
function prepareSource(source, version) {
  if (version !== VERSION) throw Error('MEMFS_SAFETY_UNSUPPORTED_CODE_VERSION');
  let original = source;
  const start = source.indexOf(START), end = source.indexOf(END);
  if (start >= 0 || end >= 0) {
    if (start < 0 || end < start || source.indexOf(START,start+START.length)>=0 || source.indexOf(END,end+END.length)>=0) throw Error('MEMFS_SAFETY_AMBIGUOUS_PATCH');
    original = source.slice(0,start) + NEEDLE + source.slice(end+END.length);
  }
  if (hash(original) !== STOCK_SHA256 || original.split(NEEDLE).length !== 2) throw Error('MEMFS_SAFETY_BUNDLE_FINGERPRINT_MISMATCH');
  return original.replace(NEEDLE, START+'\n'+VALUE+'\n'+END);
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
module.exports = {prepareSource,VERSION,STOCK_SHA256,NEEDLE,START,END,VALUE};
