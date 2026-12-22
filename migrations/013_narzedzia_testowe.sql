-- „Sprawdzian bota” i „Firma demo” tylko w firmach testowych; zwykła firma ich nie widzi i nie może uruchomić.
alter table settings add column narzedzia_test boolean not null default false;
-- zostają tam, gdzie firma demo już jest: w firmie, która ją założyła, i w samej firmie demo
update settings s set narzedzia_test = true
where s.demo_dla is not null or exists (select 1 from settings d where d.demo_dla = s.org_id);
