-- Typical home value and rent by ZIP code, with the change over a year.
-- The trends hold the value of each month in that year.
with months as (
    select
        zip,
        metric,
        period,
        value,
        max(period) over (partition by metric) as latest
    from {{ source('zillow', 'metrics') }}
    where source = 'zillow'
),

by_zip as (
    select
        zip,
        max(latest) filter (where metric = 'home_value') as month,
        max(value) filter (where metric = 'home_value' and period = latest) as home_value,
        max(value) filter (
            where metric = 'home_value' and to_char(period, 'YYYY-MM') = to_char(latest - interval '1 year', 'YYYY-MM')
        ) as home_value_last_year,
        jsonb_agg(round(value) order by period) filter (where metric = 'home_value') as trend,
        jsonb_agg(round(value) order by period) filter (where metric = 'rent') as rent_trend,
        max(value) filter (where metric = 'rent' and period = latest) as rent,
        max(value) filter (
            where metric = 'rent' and to_char(period, 'YYYY-MM') = to_char(latest - interval '1 year', 'YYYY-MM')
        ) as rent_last_year
    from months
    group by zip
)

select
    'homes:' || z.zip as id,
    z.name,
    v.month,
    round(v.home_value) as home_value,
    round((100 * (v.home_value / v.home_value_last_year - 1))::numeric, 1) as home_value_change,
    v.trend,
    v.rent_trend,
    round(v.rent) as rent,
    round((100 * (v.rent / v.rent_last_year - 1))::numeric, 1) as rent_change,
    z.geom
from by_zip as v
inner join {{ source('reference', 'zips') }} as z on v.zip = z.zip
where v.home_value is not null
