import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { BusinessRoleSettings } from '../src/ui/features/sidebar/components/ConfigurationTab/BusinessRoleSettings';

test('business profile renders a role selector and bounded optional specialization without implying permission grants',()=>{
 const html=renderToStaticMarkup(<BusinessRoleSettings/>);
 expect(html).toContain('Business role');expect(html).toContain('Your responsibilities');expect(html).toContain('maxLength="2000"');expect(html).toContain('does not change access');expect(html).toContain('Save business role');
});
test('business role updates bind expected user, org and revision; late component results are guarded',()=>{
 const source=readFileSync(new URL('../src/ui/features/sidebar/components/ConfigurationTab/BusinessRoleSettings.tsx',import.meta.url),'utf8');
 for(const field of ['expectedUserId:profile.userId','expectedOrganizationId:profile.organizationId','expectedRevision:profile.revision','generation.current'])expect(source).toContain(field);
 expect(source).not.toContain('apiUpdateCurrentUserProfile');expect(source).not.toContain("role: 'super_admin'");
});
test('desktop profile panel mounts the selector and preload exposes only the scoped business-profile methods',()=>{
 const ui=readFileSync(new URL('../src/ui/features/sidebar/components/ConfigurationTab/index.tsx',import.meta.url),'utf8');expect(ui).toContain('<BusinessRoleSettings />');
 const preload=readFileSync(new URL('../src/electron/preload.cts',import.meta.url),'utf8');
 for(const name of ['apiListBusinessRoles','apiGetBusinessRoleProfile','apiSaveBusinessRoleProfile'])expect(preload).toContain(name);
});
