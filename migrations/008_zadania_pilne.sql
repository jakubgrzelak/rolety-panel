-- Zadanie pilne („priorytetowo”, „na już”): na czerwono i na górze listy.
alter table tasks add column if not exists pilne boolean not null default false;
create index if not exists tasks_assignee on tasks (org_id, assignee_id) where assignee_id is not null;
