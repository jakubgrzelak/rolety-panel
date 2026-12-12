-- Zadanie pilne („priorytetowo”, „na już”): na czerwono i na górze listy.
alter table tasks add column if not exists pilne boolean not null default false;
-- Zadanie dla całego działu (np. wszyscy z zakładu): widzą je wszyscy z tą rolą, pierwszy odhaczony zamyka je dla wszystkich.
alter table tasks add column if not exists assignee_role text check (assignee_role in ('wlasciciel','biuro','zaklad','monter'));
create index if not exists tasks_assignee on tasks (org_id, assignee_id) where assignee_id is not null;
create index if not exists tasks_assignee_role on tasks (org_id, assignee_role) where assignee_role is not null;
