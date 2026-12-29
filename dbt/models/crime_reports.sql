-- Crime reports by ZIP code over the last 7 complete days.
-- Published as one point per ZIP, never where something happened.
with latest as (
    select max(period) as today
    from {{ source('fairfax_police', 'metrics') }}
    where source = 'fairfax_police'
),

by_type as (
    select
        m.zip,
        m.metric,
        sum(m.value)::integer as reports
    from {{ source('fairfax_police', 'metrics') }} as m
    cross join latest as l
    where
        m.source = 'fairfax_police'
        and m.period between l.today - 7 and l.today - 1
    group by m.zip, m.metric
)

select
    'crime:' || z.zip as id,
    z.name,
    l.today - 7 as first_day,
    l.today - 1 as last_day,
    sum(b.reports)::integer as reports,
    jsonb_agg(jsonb_build_array(b.metric, b.reports) order by b.reports desc, b.metric) as by_type,
    st_pointonsurface(z.geom) as geom
from by_type as b
inner join {{ source('reference', 'zips') }} as z on b.zip = z.zip
cross join latest as l
group by z.zip, z.name, z.geom, l.today
