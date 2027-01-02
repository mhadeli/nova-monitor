-- Residents by ZIP code: the latest Census estimate, which is an average over five years.
with latest as (
    select
        zip,
        max(extract(year from period))::integer as last_year,
        max(value) filter (where metric = 'population')::integer as population,
        max(value) filter (where metric = 'margin')::integer as margin
    from {{ source('census_population', 'metrics') }}
    where
        source = 'census_population'
        and period = (
            select max(period) from {{ source('census_population', 'metrics') }}
            where source = 'census_population'
        )
    group by zip
)

select
    'population:' || z.zip as id,
    z.name,
    (l.last_year - 4) || '–' || l.last_year as years,
    l.population,
    l.margin,
    z.geom
from latest as l
inner join {{ source('reference', 'zips') }} as z on l.zip = z.zip
where l.population is not null
