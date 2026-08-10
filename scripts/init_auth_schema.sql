-- Minimal stand-in for the `auth.users` table that nhost's Auth service
-- normally owns and manages. Only used by the docker-compose fallback path
-- (`nhost up` gives you the real Auth service instead — see README).
create extension if not exists pgcrypto;
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  created_at timestamptz not null default now()
);
