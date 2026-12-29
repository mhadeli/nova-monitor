-- Local headlines from the last 7 days. Outlets republish each other, so each title shows once.
select distinct on (lower(title))
    id,
    title,
    raw ->> 'outlet' as outlet,
    source_url,
    observed_at,
    null::geometry as geom
from {{ source('gdelt', 'events') }}
where
    source = 'gdelt'
    and observed_at > now() - interval '7 days'
order by lower(title), observed_at
