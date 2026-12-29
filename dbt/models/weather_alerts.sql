-- Weather alerts in effect now in Northern Virginia
select
    e.id,
    e.title,
    e.severity,
    e.raw ->> 'headline' as headline,
    e.raw ->> 'description' as description,
    e.raw ->> 'instruction' as instruction,
    e.source_url,
    e.observed_at,
    e.expires_at,
    a.area_names,
    -- alerts issued by county have no shape of their own
    coalesce(e.geom, a.geom) as geom
from {{ source('nws', 'events') }} as e
cross join lateral (
    select
        array_agg(name order by name) as area_names,
        st_union(geom) as geom
    from {{ source('reference', 'areas') }}
    where area_id = any(e.area_ids)
) as a
where
    e.source = 'nws'
    and e.ended_at is null
    and (e.expires_at is null or e.expires_at > now())
