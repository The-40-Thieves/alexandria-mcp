-- Apply after the README schema, before upgrading hosted writers.
-- Replace knowledge_chunks throughout for a custom SUPABASE_TABLE.
create or replace function public.ingest_library_document(
  target_table text, doc_key text, namespace text, chunks jsonb
) returns integer language plpgsql security invoker set search_path = public, extensions, pg_temp as $$
declare
  n integer := jsonb_array_length(chunks);
  first_meta jsonb := chunks->0->'metadata';
begin
  if target_table is distinct from 'knowledge_chunks' or n is null or n < 1
    or exists (select 1 from jsonb_array_elements(chunks) x
      where x->'metadata'->>'sourceId' is distinct from doc_key
         or x->'metadata'->>'source' is distinct from first_meta->>'source')
  then raise exception 'Invalid ingestion target or document'; end if;

  -- A conflicting writer waits for commit or takes over after rollback.
  insert into public.source_docs(source_url,mcp_name,title,source,chunk_count,indexed_at)
    values (doc_key,namespace,first_meta->>'title',first_meta->>'source',n,now())
    on conflict(source_url,mcp_name) do nothing;
  if not found then return 0; end if;

  -- Remove only unregistered leftovers from pre-transaction writers.
  delete from public.knowledge_chunks
    where mcp_name=namespace and metadata->>'sourceId'=doc_key;
  insert into public.knowledge_chunks(content,embedding,mcp_name,metadata)
    select x->>'content',(x->>'embedding')::vector,namespace,x->'metadata'
    from jsonb_array_elements(chunks) x;
  return n;
end $$;
revoke all on function public.ingest_library_document(text,text,text,jsonb) from public;
grant execute on function public.ingest_library_document(text,text,text,jsonb) to service_role;
