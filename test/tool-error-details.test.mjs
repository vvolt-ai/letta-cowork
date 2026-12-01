import test from 'node:test';
import assert from 'node:assert/strict';
import {toolErrorDetails,localToolFailure} from '../dist-electron/services/client-tools/tool-error-details.js';
import {veraTransportFailure} from '../dist-electron/services/client-tools/runners/vera-tool-errors.js';
test('local errors preserve the actual fixable reason and OS code without stacks',()=>{
 const error=Object.assign(Error('The fixture directory does not exist.'),{code:'ENOENT'});error.stack='Error: fixture\n at PRIVATE_INTERNAL_STACK';
 const value=localToolFailure(error,true);assert.equal(value.message,'The fixture directory does not exist.');assert.equal(value.errorDetails.code,'ENOENT');assert.equal(value.execution,'unconfirmed');assert.equal(value.errorDetailsStatus,'provided');assert(!JSON.stringify(value).includes('PRIVATE_INTERNAL_STACK'));
});
test('hook/setup errors before invocation explicitly report not-started state',()=>{
 const value=localToolFailure(Error('Extension fixture blocked this operation.'),false);assert.equal(value.executed,false);assert.equal(value.phase,'validation');assert.equal(value.message,'Extension fixture blocked this operation.');
});
test('HTTP validation bodies pass actual field errors instead of a generic transport placeholder',()=>{
 const error=Object.assign(Error('API error: 422 - '+JSON.stringify({message:['name must not be empty','limit must be an integer'],error:'Unprocessable Entity'})),{httpStatus:422});
 const value=veraTransportFailure(error,'invocation');assert.equal(value.errorDetailsStatus,'provided');assert(value.message.includes('name must not be empty'));assert(value.message.includes('limit must be an integer'));assert.equal(value.execution,'unconfirmed');assert(!('executed' in value));
});
test('nested provider reasons survive API envelope selection',()=>{
 const reason='Cannot write related records through fixture_relation.';
 const value=toolErrorDetails(Object.assign(Error('transport placeholder'),{response:{data:{providerError:{message:reason},debug:'PRIVATE_DEBUG'}}}));assert.equal(value.message,reason);assert(!JSON.stringify(value).includes('PRIVATE_DEBUG'));
});
test('actual reasons survive redaction of known keys, headers and URLs',()=>{
 const error=Error('The fixture record is missing. fixture-opaque-key\nAuthorization: Bearer private-header\nSee https://private.invalid/?token=private-query');
 const value=localToolFailure(error,true,['fixture-opaque-key']);assert(value.message.includes('The fixture record is missing.'));assert(!JSON.stringify(value).match(/fixture-opaque-key|private-header|private-query|private\.invalid/));
});
test('auth boundary explicitly retains exact status but withholds private response details',()=>{
 const error=Object.assign(Error('API error: 403 - PRIVATE_RESOURCE'),{httpStatus:403});const value=veraTransportFailure(error,'invocation');assert.equal(value.httpStatus,403);assert.equal(value.errorDetailsStatus,'redacted_for_scope');assert(!JSON.stringify(value).includes('PRIVATE_RESOURCE'));const local=localToolFailure(error,true);assert.equal(local.errorDetailsStatus,'redacted_for_scope');assert(!JSON.stringify(local).includes('PRIVATE_RESOURCE'));
});
test('missing, HTML or unrelated record data is explicitly unavailable instead of invented',()=>{
 for(const error of [{},Error('<html><body>PRIVATE_LOGIN</body></html>'),Error(JSON.stringify([{customer:'PRIVATE_RECORD'}]))]){const value=localToolFailure(error,true);assert.equal(value.errorDetailsStatus,'unsafe_or_not_supplied');assert(!JSON.stringify(value).match(/PRIVATE_LOGIN|PRIVATE_RECORD/));}
});
