-- Notlara fotoğraf/dosya bloğu (11 Ara): özel depo, her kullanıcı yalnız kendi klasörüne (uid/...) erişir.
insert into storage.buckets (id, name, public, file_size_limit)
values ('plan-files', 'plan-files', false, 26214400)
on conflict (id) do nothing;

create policy "plan-files own read" on storage.objects for select to authenticated
  using (bucket_id = 'plan-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "plan-files own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'plan-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "plan-files own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'plan-files' and (storage.foldername(name))[1] = auth.uid()::text);
