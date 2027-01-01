-- What may be built: zoning cases in Fairfax County and data centers in Loudoun County.
-- Published as one point inside each site.
with cases as (
    select * from {{ source('fairfax_zoning', 'events') }}
    where source = 'fairfax_zoning'
    union all
    select * from {{ source('loudoun_data_centers', 'events') }}
    where source = 'loudoun_data_centers'
)

select
    c.id,
    c.source,
    c.title,
    c.raw ->> 'kind' as kind,
    c.raw ->> 'status' as status,
    (c.raw ->> 'planned')::integer as planned,
    (c.raw ->> 'built')::integer as built,
    (c.observed_at at time zone 'UTC')::date as as_of,
    z.name as place,
    c.source_url,
    st_pointonsurface(c.geom) as geom
from cases as c
cross join lateral (
    select name
    from {{ source('reference', 'zips') }}
    order by geom <-> st_pointonsurface(c.geom)
    limit 1
) as z
where c.ended_at is null
