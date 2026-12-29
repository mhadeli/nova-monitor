-- shortcut: re-runnable create statements, move to a migration tool at the first column change after launch
create extension if not exists postgis;
create schema if not exists raw;

create table if not exists raw.areas (
    area_id text primary key,  -- Census county FIPS code
    name text not null,
    geom geometry(MultiPolygon, 4326) not null
);

create table if not exists raw.zips (
    zip text primary key,
    name text not null,
    geom geometry(MultiPolygon, 4326) not null
);

create table if not exists raw.runs (
    id bigint generated always as identity primary key,
    source text not null,
    started_at timestamptz not null,
    finished_at timestamptz not null default now(),
    ok boolean not null,
    row_count integer,
    error text
);
create index if not exists runs_latest on raw.runs (source, finished_at desc) where ok;

create table if not exists raw.events (
    id text primary key,
    source text not null,
    source_url text not null,
    category text not null,
    title text not null,
    severity text not null,
    geom geometry(Geometry, 4326),
    area_ids text[] not null,
    observed_at timestamptz not null,
    expires_at timestamptz,
    ended_at timestamptz,
    fetched_at timestamptz not null,
    raw jsonb not null
);
create index if not exists events_open on raw.events (source) where ended_at is null;

create table if not exists raw.places (
    id text primary key,
    source text not null,
    source_url text not null,
    kind text not null,
    name text not null,
    geom geometry(Point, 4326) not null,
    area_id text not null references raw.areas,
    fetched_at timestamptz not null
);

create table if not exists raw.readings (
    place_id text not null references raw.places,
    metric text not null,
    observed_at timestamptz not null,
    value double precision not null,
    unit text not null,
    fetched_at timestamptz not null,
    primary key (place_id, metric, observed_at)
);

alter table raw.places add column if not exists details jsonb not null default '{}';

create table if not exists raw.metrics (
    source text not null,
    metric text not null,
    zip text not null references raw.zips,
    period date not null,
    value double precision not null,
    fetched_at timestamptz not null,
    primary key (source, metric, zip, period)
);
