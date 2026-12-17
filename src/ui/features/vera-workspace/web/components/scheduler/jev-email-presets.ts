/** Names/types supplied by the user from a full Zoho Mail event, 2026-11-26.
 * Suggestions only, never evidence that a different/future event contains a field.
 * Byte lengths are event values, not schema defaults, so are deliberately omitted. */
export const ZOHO_MAIL_FIELDS:ReadonlyArray<{path:string;type:'object'|'string'|'number'}>=[
 {path:'body',type:'object'},
 {path:'body.IntegIdList',type:'string'}, {path:'body.Mode',type:'number'},
 {path:'body.folderId',type:'string'}, {path:'body.fromAddress',type:'string'},
 {path:'body.hasAttachment',type:'string'}, {path:'body.html',type:'string'},
 {path:'body.messageId',type:'string'}, {path:'body.messageIdString',type:'string'},
 {path:'body.receivedTime',type:'number'}, {path:'body.sender',type:'string'},
 {path:'body.sentDateInGMT',type:'number'}, {path:'body.size',type:'number'},
 {path:'body.subject',type:'string'}, {path:'body.summary',type:'string'},
 {path:'body.threadId',type:'string'}, {path:'body.toAddress',type:'string'},
 {path:'body.zuid',type:'number'}, {path:'query',type:'object'},
];
export const ZOHO_MAIL_DEFAULT_MAPPINGS:ReadonlyArray<{source:string;target:string}>=[
 {source:'body.subject',target:'email.subject'},
 {source:'body.summary',target:'email.summary'},
];
/** Explicit additive preset application; preserve existing/partial user mappings. */
export function addZohoMailDefaults(current:{source:string;target:string}[]){
 const rows=current.filter(row=>row.source.trim()||row.target.trim()).map(row=>({...row}));
 for(const preset of ZOHO_MAIL_DEFAULT_MAPPINGS){if(!rows.some(row=>row.source.trim()===preset.source||row.target.trim()===preset.target))rows.push({...preset});}
 if(rows.length>64)throw Error('Zoho defaults would exceed the 64 mapping limit. Remove an unused row first.');
 return rows;
}
