<script lang="ts">
	import {
		ago,
		clock,
		crimeColor,
		day,
		dollars,
		movement,
		unwrap,
		yearly,
		type Item,
		type Layer
	} from './layers.ts';

	let { item, layer, now }: { item: Item; layer: Layer; now: Date } = $props();

	const source = $derived(
		item.key === 'crime' ? layer.sources[item.properties.source] : Object.values(layer.sources)[0]
	);

	/** What each department's counts leave out. */
	const COVERAGE: Record<string, string> = {
		fairfax_police:
			'County police only. Fairfax City, Falls Church, Herndon and Vienna have their own.',
		prince_william_police:
			'County police only. Manassas, Manassas Park and some of the towns have their own.',
		loudoun_sheriff:
			"From the Sheriff's daily reports, which name only the town and don't list everything. Leesburg, Middleburg and Purcellville also have their own police."
	};
</script>

{#if item.key === 'weather'}
	{const alert = $derived(item.properties)}
	<h3>{alert.title}</h3>
	<p class="soft">
		<span class="severity">{alert.severity}</span> · {alert.area_names.join(', ')}
	</p>
	{#if alert.expires_at}<p>Until <strong>{clock(alert.expires_at, now)}</strong></p>{/if}
	{#if alert.instruction}<p class="text">{unwrap(alert.instruction)}</p>{/if}
	{#if alert.description}
		<details>
			<summary>Full text</summary>
			<p class="text">{unwrap(alert.description)}</p>
		</details>
	{/if}
	<p class="source">
		Issued {clock(alert.observed_at, now)} ·
		<a href={alert.source_url}>{source.name} record</a>
	</p>
{:else if item.key === 'streams'}
	{const stream = $derived(item.properties)}
	<h3>{stream.name}</h3>
	<p class="figure">{stream.value.toFixed(2)} {stream.unit}</p>
	<p>{movement(stream, now)}</p>
	<p class="soft">
		Height above this gauge's own zero mark. Compare it with itself, not with other gauges.
	</p>
	<p class="source">
		Measured {clock(stream.observed_at, now)} · near {stream.area_name} ·
		<a href={stream.source_url}>{source.name}</a>
	</p>
{:else if item.key === 'crime'}
	{const crime = $derived(item.properties)}
	<h3>{crime.name}</h3>
	<p class="figure">{crime.reports} {crime.reports === 1 ? 'report' : 'reports'}</p>
	<p class="soft">
		{day(crime.first_day)} to {day(crime.last_day)}, for the whole area. The dots don't show where
		they happened.
	</p>
	<table>
		<tbody>
			{#each crime.by_type as [type, count] (type)}
				<tr>
					<th scope="row"><span class="dot" style:--color="var(--{crimeColor(type)})"></span>{type}</th>
					<td>{count}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="soft">
		{COVERAGE[crime.source]} Busy places get more reports, so this is not a measure of safety.
	</p>
	<p class="source"><a href={source.url}>{source.name}</a></p>
{:else if item.key === 'homes'}
	{const home = $derived(item.properties)}
	<h3>{home.name}</h3>
	<table>
		<tbody>
			<tr>
				<th scope="row">Typical home value</th>
				<td><strong>{dollars(home.home_value)}</strong><br />{yearly(home.home_value_change)}</td>
			</tr>
			{#if home.rent}
				<tr>
					<th scope="row">Typical rent</th>
					<td><strong>{dollars(home.rent)}</strong> a month<br />{yearly(home.rent_change)}</td>
				</tr>
			{/if}
		</tbody>
	</table>
	<p class="source">Estimates by <a href={source.url}>{source.name}</a></p>
{:else}
	{const story = $derived(item.properties)}
	<h3>{story.title}</h3>
	<p class="soft">
		{#if story.place}
			Outlined: <strong>{story.place}</strong>, from the headline. The exact spot isn't known.
		{:else}
			We found no town or county in this headline, so the whole
			{item.key === 'official' ? 'county' : 'region'} is outlined.
		{/if}
	</p>
	<p class="source">
		{ago(story.observed_at, now)} ·
		<a href={story.source_url} target="_blank" rel="noopener">Read it at {story.outlet}</a>
	</p>
{/if}

<style>
	h3 {
		margin: 0;
		padding-right: var(--space-4);
		font-size: var(--text-title);
		font-weight: 680;
		line-height: 1.3;
	}

	.soft,
	.source {
		color: var(--ink-soft);
	}

	.severity {
		text-transform: capitalize;
	}

	.figure {
		font-size: var(--text-masthead);
		font-weight: 700;
		line-height: 1.2;
	}

	.text {
		white-space: pre-line;
	}

	.source {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}

	summary {
		cursor: pointer;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: var(--space-1) 0 var(--space-1) var(--space-3);
		border-bottom: 1px solid var(--rule);
		font-weight: 400;
		text-align: right;
		vertical-align: top;
	}

	tbody tr:last-child > * {
		border-bottom: 0;
	}

	th:first-child {
		padding-left: 0;
		text-align: left;
	}

	.dot {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: var(--space-2);
		border-radius: 50%;
		background: var(--color);
	}
</style>
