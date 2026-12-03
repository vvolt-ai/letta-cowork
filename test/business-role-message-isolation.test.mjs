import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');

test('desktop SDK send does not fetch or attach a business profile to any message',()=>{
 for(const path of ['../src/electron/libs/runner/sdk/session.ts','../dist-electron/libs/runner/sdk/session.js']){
  const source=read(path);
  assert.doesNotMatch(source,/readBusinessRoleContext|getBusinessRoleContext|businessRoleContext|BUSINESS ROLE CONTEXT/);
  assert.match(source,/memoryNotice/);
 }
});
test('profile storage API remains while the unused automatic desktop context fetch is removed',()=>{
 const api=read('../src/electron/api/client/letta-client.ts');
 for(const name of ['listBusinessRoles','getBusinessRoleProfile','saveBusinessRoleProfile'])assert.ok(api.includes(name));
 assert.doesNotMatch(api,/getBusinessRoleContext/);
});
test('both role Profile views describe storage accurately rather than promising next-turn injection',()=>{
 const desktop=read('../src/ui/features/sidebar/components/ConfigurationTab/BusinessRoleSettings.tsx');
 assert.match(desktop,/not automatically attached to messages/);
 assert.match(desktop,/Business role saved\./);
 assert.doesNotMatch(desktop,/New turns will use this context/);
});
