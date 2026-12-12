-- Zadanie może dotyczyć konkretnego zlecenia albo oferty (link w panelu, lista zadań w karcie)
alter table tasks add column if not exists order_id uuid references orders(id) on delete set null;
alter table tasks add column if not exists offer_id uuid references offers(id) on delete set null;
create index if not exists tasks_order on tasks (org_id, order_id) where order_id is not null;
create index if not exists tasks_offer on tasks (org_id, offer_id) where offer_id is not null;
