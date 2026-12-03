import { useEffect, useRef, useState } from 'react';
import type { BusinessRole, BusinessRoleProfile } from '../../../../../electron/api/types/business-role';

export function BusinessRoleSettings() {
  const [roles,setRoles]=useState<BusinessRole[]>([]),[profile,setProfile]=useState<BusinessRoleProfile|null>(null);
  const [roleId,setRoleId]=useState(''),[description,setDescription]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[reload,setReload]=useState(0);
  const generation=useRef(0);
  const field='mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm text-ink-900 disabled:opacity-50';
  function accept(value:BusinessRoleProfile){setProfile(value);setRoleId(value.businessRoleId??'');setDescription(value.description??'');}
  useEffect(()=>{
    const current=++generation.current;setProfile(null);setRoles([]);setMessage('');setBusy(false);
    if (typeof window.electron?.apiListBusinessRoles !== 'function' || typeof window.electron?.apiGetBusinessRoleProfile !== 'function' || typeof window.electron?.apiSaveBusinessRoleProfile !== 'function') {
      setMessage('Restart Cowork after updating to load the business-role Profile API.');
      return ()=>{generation.current++;};
    }
    void Promise.all([window.electron.apiListBusinessRoles(),window.electron.apiGetBusinessRoleProfile(),window.electron.apiGetCurrentUser()]).then(([items,value,user])=>{
      if(current!==generation.current)return;
      if(!user||value.userId!==user.id||value.organizationId!==user.organizationId)throw new Error('Profile identity changed. Reload before saving.');
      setRoles(items);accept(value);
    }).catch(error=>{if(current===generation.current)setMessage(error instanceof Error?error.message:'Could not load business roles.');});
    return()=>{generation.current++;};
  },[reload]);
  async function save(){
    if(!profile||busy)return;const current=generation.current;setBusy(true);setMessage('');
    try{
      const value=await window.electron.apiSaveBusinessRoleProfile({businessRoleId:roleId||null,description:roleId?description.trim()||null:null,expectedUserId:profile.userId,expectedOrganizationId:profile.organizationId,expectedRevision:profile.revision});
      if(current===generation.current){accept(value);setMessage('Business role saved.');}
    }catch(error){if(current===generation.current)setMessage(error instanceof Error?error.message:'Save could not be confirmed. Reload before retrying.');}
    finally{if(current===generation.current)setBusy(false);}
  }
  const selected=roles.find(role=>role.id===roleId)??(profile?.businessRole?.id===roleId?profile.businessRole:null);
  return <section className="mt-5 border-t border-[var(--color-border)] pt-4" aria-label="Business role">
    <h4 className="text-sm font-semibold text-ink-900">Business role</h4>
    <p className="mt-1 text-xs text-muted">Save your work profile for this organization. It is not automatically attached to messages and does not change access, permissions or approval authority.</p>
    <label className="mt-3 block text-sm text-ink-700">Role<select className={field} value={roleId} disabled={!profile||busy} onChange={event=>setRoleId(event.target.value)}><option value="">No business role selected</option>{profile?.businessRole&&!profile.businessRole.isActive?<option value={profile.businessRole.id} disabled>{profile.businessRole.name} (inactive)</option>:null}{roles.map(role=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
    {selected?<p className="mt-2 text-xs text-muted">{selected.description}</p>:null}
    <label className="mt-3 block text-sm text-ink-700">Your responsibilities<textarea className={field} value={description} maxLength={2000} rows={3} disabled={!profile||!roleId||busy} onChange={event=>setDescription(event.target.value)} placeholder="Optional specialization, team or responsibilities. No secrets."/></label>
    {selected?<><p className="mt-2 text-xs text-muted">Suggested tools only: {selected.defaultTools.join(', ')||'Use available tools as needed'}. Existing tool access still applies.</p><details className="mt-2 text-xs text-muted"><summary>Role guidance</summary><p className="mt-1">{selected.rolePrompt}</p></details></>:null}
    <div className="mt-3 flex gap-2"><button type="button" disabled={!profile||busy} onClick={()=>void save()} className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-sm text-white disabled:opacity-50">{busy?'Saving…':'Save business role'}</button><button type="button" disabled={busy} onClick={()=>setReload(value=>value+1)} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm text-ink-700">Reload profile</button></div>
    {message?<p role="status" className="mt-2 text-xs text-muted">{message}</p>:null}
  </section>;
}
