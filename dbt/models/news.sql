-- Local headlines from the last 7 days. Outlets republish each other, so each title shows once.
select distinct on (lower(title)) *
from ({{ stories('gdelt', 7) }}) as story
order by lower(title), observed_at
