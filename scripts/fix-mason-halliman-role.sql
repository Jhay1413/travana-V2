-- One-off fix (30 Dec 2026): Mason Halliman in Tinas Travel Deals should be a Social Media Manager AND an Agent,
-- not an Owner. His stored roles still include Owner (org_admin), so today he signs in with Owner access.
-- After the fix he holds: social_media_manager + agent. The app's main role is the higher of the two (agent),
-- the same rule Travana uses when roles are changed in the app.
-- Run the PREVIEW first; if it shows exactly the rows described, run the FIX block.

-- ── PREVIEW ────────────────────────────────────────────────────────────────
select 'user' as source, u.name, u.org_role as role
  from "user" u where u.id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc'
union all
select 'membership', o.name, bm.org_role
  from branch_members bm join organization o on o.id = bm.org_id
 where bm.user_id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc'
union all
select 'extra role', o.name, r.role
  from user_org_roles r join organization o on o.id = r.org_id
 where r.user_id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc';
-- Expected before the fix:
--   user        | Mason Halliman     | social_media_manager
--   membership  | Tinas Travel Deals | org_admin
--   extra role  | Tinas Travel Deals | agent
--   extra role  | Tinas Travel Deals | org_admin

-- ── FIX ────────────────────────────────────────────────────────────────────
begin;

-- Shop membership: Social Media Manager instead of Owner.
update branch_members
   set org_role = 'social_media_manager'
 where user_id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc'
   and org_id  = '129f4700-ba0f-4741-a131-063de4d3b39c';

-- Remove the Owner role; keep Agent.
delete from user_org_roles
 where user_id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc'
   and org_id  = '129f4700-ba0f-4741-a131-063de4d3b39c'
   and role = 'org_admin';

-- Make sure both roles are recorded.
insert into user_org_roles (user_id, org_id, role)
select 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc', '129f4700-ba0f-4741-a131-063de4d3b39c', r.role
  from (values ('social_media_manager'), ('agent')) as r(role)
 where not exists (
   select 1 from user_org_roles x
    where x.user_id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc'
      and x.org_id  = '129f4700-ba0f-4741-a131-063de4d3b39c'
      and x.role = r.role);

-- Main role = the higher of the two, as the app itself would set it.
update "user" set org_role = 'agent'
 where id = 'yzluWDIq9Kh2whYka9lFt7ObNsn2XPTc';

commit;
-- Afterwards the preview should show: user agent, membership social_media_manager,
-- extra roles agent + social_media_manager.
-- No sign-out needed: roles are read fresh on every request, so his next page load uses the new roles.
