import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceRoute, isWorkspaceScheduleMutation } from '../dist-electron/api/workspace-parity-routes.js';

const id = 'a0000000-0000-4000-8000-000000000001';
test('workspace IPC admits only the selected channel and scheduler UI routes', () => {
  for (const [method, path] of [
    ['GET','/channels/accessible'], ['POST',`/channels/${id}/shares`], ['PUT',`/channels/${id}/credentials`], ['GET',`/channels/${id}/credentials`],
    ['GET',`/schedules/${id}/history?limit=20`], ['POST',`/schedules/${id}/webhook/rotate`],
    ['PUT',`/public-access/channels/${id}`], ['PATCH',`/schedules/${id}`],
  ]) assert.equal(workspaceRoute(method,path)?.path,path);
  for (const [method,path] of [
    ['GET','/auth/me'], ['GET','//example.invalid/channels/accessible'], ['GET','/channels/%2e%2e/auth'],
    ['GET','/channels/email/tokens'], ['POST',`/channels/${id}/send`], ['POST','/schedules/wakes'],
    ['GET','/channels/email/oauth/connect'], ['POST','/channels/email/oauth/connect'], ['PUT',`/public-access/mcp/${id}`], ['GET','/schedules#redirect'],
    ['toString','/schedules'], ['GET','/schedules\\..\\auth'], ['DELETE','/channels/organization'],
  ]) assert.equal(workspaceRoute(method,path),undefined);
  assert.equal(isWorkspaceScheduleMutation('PATCH',`/schedules/${id}/toggle`),true);
  assert.equal(isWorkspaceScheduleMutation('POST',`/schedules/${id}/run-now`),false);
});
