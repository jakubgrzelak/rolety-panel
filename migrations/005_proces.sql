-- Proces firmy: zapytanie z terminem pomiaru → pomiar → oferta → … → montaż z terminem.
-- Role: właściciel (wszystko), biuro (wszystko poza ustawieniami firmy i zespołem), zakład (produkcja), monter (montaże).
alter table users drop constraint if exists users_role_check;
update users set role = 'biuro' where role = 'pracownik';
alter table users add constraint users_role_check check (role in ('wlasciciel', 'biuro', 'zaklad', 'monter'));
alter table users alter column role set default 'biuro';

alter table orders add column pomiar_at   timestamptz;
alter table orders add column pomiar_user uuid references users(id) on delete set null;
alter table orders add column montaz_at   timestamptz;
alter table orders add column montaz_user uuid references users(id) on delete set null;
create index orders_pomiar on orders (org_id, pomiar_at) where pomiar_at is not null;
create index orders_montaz on orders (org_id, montaz_at) where montaz_at is not null;
