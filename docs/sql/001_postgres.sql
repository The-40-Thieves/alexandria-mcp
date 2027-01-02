-- 001. Run once as database owner on a direct connection, before enabling the provider.
begin;
create extension if not exists vector;
create schema if not exists alexandria;
revoke all on schema alexandria from public;
create table if not exists alexandria.libraries(
  library text primary key, model text not null, width int not null check(width in (768,1536)),
  unique(library,width)
);
create table if not exists alexandria.documents(
  library text references alexandria.libraries, namespace text, doc text,
  expires timestamptz, primary key(library,namespace,doc)
);
create table if not exists alexandria.chunks(
  id bigint generated always as identity primary key,
  library text not null, namespace text not null, doc text not null, ordinal int not null,
  body text not null, metadata jsonb not null, embedding vector not null, width int not null,
  check(vector_dims(embedding)=width), unique(library,namespace,doc,ordinal),
  foreign key(library,width) references alexandria.libraries(library,width),
  foreign key(library,namespace,doc) references alexandria.documents on delete cascade
);
create index if not exists alex_expiry on alexandria.documents(library,expires) where expires is not null;
commit;
