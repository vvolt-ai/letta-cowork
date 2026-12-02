import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeRelayAuthorization} from '../dist-electron/services/letta-runtime/native-git-auth.js';
const A='agent-11111111-1111-4111-8111-111111111111',path=`/v1/git/${A}/state.git/git-upload-pack`,cap='fixture-private-capability',key='fixture-provider-key';
const basic=text=>'Basic '+Buffer.from(text).toString('base64');
test('Git uses a private Basic capability, rewritten to the provider credential only inside the relay',()=>{
 const result=nativeRelayAuthorization(basic('letta:'+cap),path,cap,key,A,true);assert.equal(Buffer.from(result.slice(6),'base64').toString(),'letta:'+key);assert(!result.includes(cap));
});
test('ordinary API Bearer authentication is unchanged',()=>{
 assert.equal(nativeRelayAuthorization('Bearer '+cap,`/v1/agents/${A}`,cap,key,A,false),'Bearer '+key);
});
for(const [header,url,enabled] of [[basic('letta:wrong'),path,true],[basic('letta:'+cap),path,false],[basic('letta:'+cap),path.replace(A,'agent-other'),true],[basic('letta:'+cap),`/v1/agents/${A}`,true],['Bearer '+cap,path.replace(A,'agent-other'),true],['Bearer '+cap,path,false],['Basic !!invalid!!',path,true]])test('invalid capability/scope/transport cannot grant Git access: '+url+'/'+enabled,()=>{
 assert.equal(nativeRelayAuthorization(header,url,cap,key,A,enabled),undefined);
});
