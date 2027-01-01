-- Crime reports by ZIP code over each department's last 7 complete days.
-- Published as the whole ZIP code or town, never where something happened.
{% set departments = {
    'fairfax_police': '51059',
    'loudoun_sheriff': '51107',
    'prince_william_police': '51153',
} %}

with metrics as (
    {% for department, county in departments.items() %}
        select source, metric, zip, period, value, '{{ county }}' as area_id
        from {{ source(department, 'metrics') }}
        where source = '{{ department }}'
        {{ 'union all' if not loop.last }}
    {% endfor %}
),

latest as (
    select source, area_id, max(period) as today
    from metrics
    group by source, area_id
),

by_type as (
    select
        m.source,
        m.area_id,
        m.zip,
        m.metric,
        l.today,
        sum(m.value)::integer as reports
    from metrics as m
    inner join latest as l on m.source = l.source
    where m.period between l.today - 7 and l.today - 1
    group by m.source, m.area_id, m.zip, m.metric, l.today
),

by_zip as (
    select
        source,
        area_id,
        zip,
        today,
        sum(reports)::integer as reports,
        jsonb_agg(jsonb_build_array(metric, reports) order by reports desc, metric) as by_type
    from by_type
    group by source, area_id, zip, today
),

-- The Sheriff names only the town, so those reports are for all ZIP codes with that name.
places as (
    select
        zip,
        name,
        geom,
        substr(name, 7) as town
    from {{ source('reference', 'zips') }}
),

-- Places without reports are a 0, not a gap. Under 1 km2 is only the edge of a neighbor's ZIP code.
counted as (
    select * from by_zip
    union all
    select
        l.source,
        l.area_id,
        min(p.zip) as zip,
        l.today,
        0 as reports,
        '[]'::jsonb as by_type
    from latest as l
    inner join {{ source('reference', 'areas') }} as a on l.area_id = a.area_id
    inner join places as p
        on
            st_intersects(p.geom, a.geom)
            and st_area(st_intersection(p.geom, a.geom)::geography) > 1000000
    where not exists (
        select 1
        from by_zip as b
        inner join places as named on b.zip = named.zip
        where
            b.source = l.source
            and (named.zip = p.zip or (l.source = 'loudoun_sheriff' and named.town = p.town))
    )
    group by
        l.source, l.area_id, l.today, case when l.source = 'loudoun_sheriff' then p.town else p.zip end
),

shaped as (
    select
        'crime:' || b.source || ':' || b.zip as id,
        b.source,
        case when b.source = 'loudoun_sheriff' then z.town else z.name end as name,
        b.today - 7 as first_day,
        b.today - 1 as last_day,
        b.reports,
        b.by_type,
        -- inside the department's own county, so two departments never cover the same ground
        st_simplifypreservetopology(
            st_collectionextract(st_intersection(st_union(part.geom), a.geom), 3), 0.0005
        ) as geom
    from counted as b
    inner join places as z on b.zip = z.zip
    inner join {{ source('reference', 'areas') }} as a on b.area_id = a.area_id
    -- a ZIP code outside the county is a typing error, so it is left out
    inner join places as part
        on
            (part.zip = z.zip or (b.source = 'loudoun_sheriff' and part.town = z.town))
            and st_intersects(part.geom, a.geom)
    group by b.source, b.zip, z.town, z.name, b.today, b.reports, b.by_type, a.geom
)

select
    *,
    -- the roomiest spot of the area, for its number on the map
    st_asgeojson((st_maximuminscribedcircle(geom)).center, 5)::jsonb -> 'coordinates' as center
from shaped
