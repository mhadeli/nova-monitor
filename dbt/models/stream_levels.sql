-- Latest level at each stream gauge, and its path there over the last 24 hours.
-- USGS lists a "latest" reading for retired gauges too, some of them decades old.
select
    p.id,
    p.name,
    a.name as area_name,
    (array_agg(r.value order by r.observed_at desc))[1] as value,
    (array_agg(r.unit order by r.observed_at desc))[1] as unit,
    max(r.observed_at) as observed_at,
    jsonb_agg(r.value order by r.observed_at) as trend,
    min(r.observed_at) as trend_from,
    p.source_url,
    p.geom
from {{ source('usgs', 'places') }} as p
inner join {{ source('usgs', 'readings') }} as r on p.id = r.place_id
inner join {{ source('reference', 'areas') }} as a on p.area_id = a.area_id
where
    p.source = 'usgs'
    and r.metric = 'gage_height'
    and r.observed_at > now() - interval '24 hours'
group by p.id, a.area_id
