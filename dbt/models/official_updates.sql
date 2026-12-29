-- Announcements by the county police and county governments in the last 14 days
select
    id,
    title,
    raw ->> 'outlet' as outlet,
    source_url,
    observed_at,
    null::geometry as geom
from {{ source('county_news', 'events') }}
where
    source = 'county_news'
    and observed_at > now() - interval '14 days'
