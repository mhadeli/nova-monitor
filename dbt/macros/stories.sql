{# Headlines from one source, each with the area it is about: the place its title names, or else
   everywhere the source covers. #}
{% macro stories(connector, days) %}
    select
        e.id,
        e.title,
        e.raw ->> 'outlet' as outlet,
        e.source_url,
        e.observed_at,
        p.name as place,
        coalesce(p.geom, everywhere.geom) as geom
    from {{ source(connector, 'events') }} as e
    -- shortcut: only the longest name counts, list several places when stories often span them
    left join lateral (
        select
            named.name,
            -- growing and shrinking closes the thin gaps between neighboring ZIP codes
            st_simplifypreservetopology(
                st_buffer(st_buffer(st_union(named.geom), 0.003), -0.003), 0.0005
            ) as geom
        from (
            -- "Loudoun County", "Fairfax City"
            select name as words, initcap(name) as name, geom
            from {{ source('reference', 'areas') }}
            union all
            -- "Loudoun". Plain "Fairfax" nearly always means the county.
            select regexp_replace(name, ' (County|city)$', ''), initcap(name), geom
            from {{ source('reference', 'areas') }}
            where name != 'Fairfax city'
            union all
            -- "Reston". Towns that share a city's or county's name are left to the lines above.
            select substr(z.name, 7), substr(z.name, 7), z.geom
            from {{ source('reference', 'zips') }} as z
            where
                substr(z.name, 7) != ''
                and not exists (
                    select 1 from {{ source('reference', 'areas') }} as a
                    where a.name ~ ('^' || substr(z.name, 7) || ' (County|city)$')
                )
        ) as named
        where e.title ~* ('\m' || named.words || '\M')
        group by named.words, named.name
        order by length(named.words) desc
        limit 1
    ) as p on true
    cross join lateral (
        select st_simplifypreservetopology(st_union(a.geom), 0.004) as geom
        from {{ source('reference', 'areas') }} as a
        where a.area_id = any(e.area_ids)
    ) as everywhere
    where
        e.source = '{{ connector }}'
        and e.observed_at > now() - interval '{{ days }} days'
{% endmacro %}
