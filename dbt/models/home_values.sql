-- Typical home value and rent by ZIP code, with the change over a year, and the homes for sale.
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

compared as (
    select
        *,
        period = latest as is_latest,
        date_trunc('month', period) = date_trunc('month', latest - interval '1 year') as is_year_ago
    from months
),

by_zip as (
    select
        zip,
        max(latest) filter (where metric = 'home_value') as month,
        max(value) filter (where metric = 'home_value' and is_latest) as home_value,
        max(value) filter (where metric = 'home_value' and is_year_ago) as home_value_last_year,
        jsonb_agg(round(value) order by period) filter (where metric = 'home_value') as trend,
        max(value) filter (where metric = 'rent' and is_latest) as rent,
        max(value) filter (where metric = 'rent' and is_year_ago) as rent_last_year,
        jsonb_agg(round(value) order by period) filter (where metric = 'rent') as rent_trend
    from compared
    group by zip
),

listings as (
    select
        zip,
        max(period) as listed_month,
        max(value) filter (where metric = 'for_sale') as for_sale,
        max(value) filter (where metric = 'asking_price') as asking_price,
        max(value) filter (where metric = 'days_on_market') as days_on_market
    from {{ source('realtor', 'metrics') }}
    where
        source = 'realtor'
        and period = (select max(period) from {{ source('realtor', 'metrics') }} where source = 'realtor')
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
    l.listed_month,
    l.for_sale,
    l.asking_price,
    l.days_on_market,
    z.geom
from by_zip as v
inner join {{ source('reference', 'zips') }} as z on v.zip = z.zip
left join listings as l on v.zip = l.zip
where v.home_value is not null
