-- Latest level at each stream gauge.
-- USGS lists a "latest" reading for retired gauges too, some of them decades old.
select distinct on (p.id)
    p.id,
    p.name,
    a.name as area_name,
    r.value,
    r.unit,
    r.observed_at,
    p.source_url,
    p.geom
from {{ source('usgs', 'places') }} as p
inner join {{ source('usgs', 'readings') }} as r on p.id = r.place_id
inner join {{ source('reference', 'areas') }} as a on p.area_id = a.area_id
where
    p.source = 'usgs'
    and r.metric = 'gage_height'
    and r.observed_at > now() - interval '24 hours'
order by p.id, r.observed_at desc
