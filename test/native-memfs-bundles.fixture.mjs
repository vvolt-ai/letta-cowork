import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
export const safety=require('../scripts/patch-native-memfs-safety.cjs');
export const NODE_HEADER='#!/usr/bin/env node';
// Exact upstream 0.34.89 scripts/postinstall-patches.js replacement. This
// helper does not execute the package launcher or run an install hook.
export const BUN_HEADER=`#!/bin/sh
":" //#; exec /usr/bin/env sh -c 'command -v bun >/dev/null && exec bun "$0" "$@" || exec node "$0" "$@"' "$0" "$@"`;
export const sha=value=>createHash('sha256').update(value).digest('hex');
let cached;
export function cliVariants(){
 if(cached)return cached;
 const cli=require.resolve('@letta-ai/letta-code');
 const version=JSON.parse(fs.readFileSync(path.join(path.dirname(cli),'package.json'),'utf8')).version;
 const prepared=safety.prepareSource(fs.readFileSync(cli,'utf8'),version);
 const start=prepared.indexOf(safety.START),end=prepared.indexOf(safety.END);
 let original=prepared.slice(0,start)+safety.NEEDLE+prepared.slice(end+safety.END.length);
 if(original.startsWith(BUN_HEADER))original=NODE_HEADER+original.slice(BUN_HEADER.length);
 if(!original.startsWith(NODE_HEADER)||sha(original)!==safety.STOCK_SHA256)throw Error('UNVERIFIED_FIXTURE_BASE');
 const bun=BUN_HEADER+original.slice(NODE_HEADER.length);
 if(sha(bun)!==safety.BUN_STOCK_SHA256)throw Error('UNVERIFIED_UPSTREAM_BUN_VARIANT');
 return cached={node:original,bun};
}
