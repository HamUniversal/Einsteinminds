-- Read-only account-closure catalog inventory.
-- Reads catalog metadata only; never reads learner content or modifies records.
begin transaction read only;

select n.nspname as schema_name,c.relname as table_name,
       c.relrowsecurity as rls_enabled,c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where c.relkind='r' and n.nspname in ('public','private')
order by n.nspname,c.relname;

select src_ns.nspname as referencing_schema,src.relname as referencing_table,
       string_agg(src_a.attname, ', ' order by u.ord) as referencing_columns,
       con.conname,
       case con.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL'
         when 'r' then 'RESTRICT' when 'a' then 'NO ACTION' when 'd' then 'SET DEFAULT' end as on_delete
from pg_constraint con
join pg_class src on src.oid=con.conrelid
join pg_namespace src_ns on src_ns.oid=src.relnamespace
join pg_class dst on dst.oid=con.confrelid
join pg_namespace dst_ns on dst_ns.oid=dst.relnamespace
join unnest(con.conkey) with ordinality as u(attnum,ord) on true
join pg_attribute src_a on src_a.attrelid=src.oid and src_a.attnum=u.attnum
where con.contype='f' and dst_ns.nspname='auth' and dst.relname='users'
group by src_ns.nspname,src.relname,con.conname,con.confdeltype
order by src_ns.nspname,src.relname,con.conname;

select t.tgname as trigger_name,pg_get_triggerdef(t.oid) as trigger_definition,
       p.proname as function_name
from pg_trigger t
join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace
join pg_proc p on p.oid=t.tgfoid
where n.nspname='auth' and c.relname='users' and not t.tgisinternal
order by t.tgname;

select b.name,b.public,b.file_size_limit,
       count(o.id)::bigint as object_count
from storage.buckets b
left join storage.objects o on o.bucket_id=b.id
group by b.name,b.public,b.file_size_limit
order by b.name;

rollback;
