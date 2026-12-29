-- Public schools with their latest results next to the state's own targets.
-- targets_met counts reading and math only. It is not the state's overall school rating.
select
    p.id,
    p.name,
    p.details ->> 'division' as division,
    p.details ->> 'address' as address,
    p.details ->> 'level' as level,
    p.details ->> 'grades' as grades,
    (p.details ->> 'students')::integer as students,
    (p.details ->> 'year')::integer as year,
    (p.details ->> 'reading')::integer as reading,
    (p.details ->> 'reading_target')::integer as reading_target,
    (p.details ->> 'math')::integer as math,
    (p.details ->> 'math_target')::integer as math_target,
    (p.details ->> 'absent')::integer as absent,
    (p.details ->> 'absent_target')::integer as absent_target,
    ((p.details ->> 'reading')::integer >= (p.details ->> 'reading_target')::integer)::integer
    + ((p.details ->> 'math')::integer >= (p.details ->> 'math_target')::integer)::integer
        as targets_met,
    p.source_url,
    p.geom
from {{ source('schools', 'places') }} as p
where
    p.source = 'schools'
    -- a school missing from the latest list has closed
    and p.fetched_at = (
        select max(fetched_at) from {{ source('schools', 'places') }} where source = 'schools'
    )
