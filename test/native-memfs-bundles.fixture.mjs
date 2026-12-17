import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
export const safety=require('../scripts/patch-native-memfs-safety.cjs');
export const NODE_HEADER='#!/usr/bin/env node';
// Exact upstream 0.34.103 scripts/postinstall-patches.js wrapper replacement. This
// helper does not execute the package launcher or run an install hook.
export const BUN_HEADER=`#!/bin/sh
":" //#; exec /usr/bin/env sh -c 'command -v bun >/dev/null && exec bun "$0" "$@" || exec node "$0" "$@"' "$0" "$@"`;
export const sha=value=>createHash('sha256').update(value).digest('hex');
const LAUNCHER_NODE_SHA256='94b9bcfde13adf2559586d758e8f342f42fb21cf4f38cab3579808b84822b7fe';
const LAUNCHER_BUN_SHA256='de23ec6d643d9089790dda51e0d875763fe5784fa5a808fd55bb81ca4cddddaf';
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
