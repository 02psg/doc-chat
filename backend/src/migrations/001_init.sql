create extension if not exists vector;
create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  version int not null,
  is_active boolean not null default true,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  error text,
  page_count int,
  file_path text,
  created_at timestamptz not null default now(),
  unique (user_id, name, version)
);

-- only the newest version of a document can be searched
create unique index documents_one_active on documents (user_id, name) where is_active;

create table chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  page int not null,
  chunk_index int not null,
  content text not null,
  embedding vector(768) not null
);

create index chunks_user_idx on chunks (user_id);
create index chunks_document_idx on chunks (document_id);
create index chunks_embedding_idx on chunks using hnsw (embedding vector_cosine_ops);

create table chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text,
  created_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references chats(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create index messages_chat_idx on messages (chat_id, created_at);
