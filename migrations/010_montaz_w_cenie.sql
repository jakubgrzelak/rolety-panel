-- Sławek (22.12.2026): narzut 30% na cennikach Kallipso obejmuje już montaż, więc nie doliczamy go osobno.
alter table price_lists add column montaz_w_cenie boolean not null default false;
update price_lists set montaz_w_cenie = true where supplier = 'Kallipso';
