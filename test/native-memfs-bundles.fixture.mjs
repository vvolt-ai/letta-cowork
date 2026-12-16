import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
export const safety=require('../scripts/patch-native-memfs-safety.cjs');
export const NODE_HEADER='#!/usr/bin/env node';
// Exact upstream 0.34.101 scripts/postinstall-patches.js wrapper replacement. This
// helper does not execute the package launcher or run an install hook.
export const BUN_HEADER=`#!/bin/sh
":" //#; exec /usr/bin/env sh -c 'command -v bun >/dev/null && exec bun "$0" "$@" || exec node "$0" "$@"' "$0" "$@"`;
export const sha=value=>createHash('sha256').update(value).digest('hex');
const LAUNCHER_NODE_SHA256='3e41b889abea6719995b9706be6510daccc43c2dc1b51b4b43b1497ec1cac271';
const LAUNCHER_BUN_SHA256='8018181529f5be448b145c6fbd27d50ca5dd368ec2f525d1c965f21878040a2b';
export function assertCliLauncher(source){
 if(![LAUNCHER_NODE_SHA256,LAUNCHER_BUN_SHA256].includes(sha(source)))throw Error('UNVERIFIED_CLI_LAUNCHER');
}
let cached,cachedLaunchers;
export function launcherVariants(){
 if(cachedLaunchers)return cachedLaunchers;
 const root=path.dirname(require.resolve('@letta-ai/letta-code'));
 const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 if(pkg.bin.letta!=='dist/letta.js')throw Error('UNEXPECTED_CLI_LAUNCHER_PATH');
 let source=fs.readFileSync(path.join(root,pkg.bin.letta),'utf8');assertCliLauncher(source);
 if(source.startsWith(BUN_HEADER))source=NODE_HEADER+source.slice(BUN_HEADER.length);
 const bun=BUN_HEADER+source.slice(NODE_HEADER.length);assertCliLauncher(source);assertCliLauncher(bun);
 return cachedLaunchers={node:source,bun};
}
export function cliVariants(){
 if(cached)return cached;
 const cli=require.resolve('@letta-ai/letta-code');
 const version=JSON.parse(fs.readFileSync(path.join(path.dirname(cli),'package.json'),'utf8')).version;
 const prepared=safety.prepareSource(fs.readFileSync(cli,'utf8'),version);
 const start=prepared.indexOf(safety.START),end=prepared.indexOf(safety.END);
 let original=require('../scripts/native-codex-patch.cjs').restoreCodexPatch(prepared.slice(0,start)+safety.NEEDLE+prepared.slice(end+safety.END.length));
 if(!original.startsWith(NODE_HEADER)||sha(original)!==safety.STOCK_SHA256)throw Error('UNVERIFIED_FIXTURE_BASE');
 launcherVariants();
 // Node/Bun postinstall modifies only the wrapper; the SDK payload is identical.
 return cached={node:original,bun:original};
}
