<script lang="ts">
	import { clock, dollars, schoolYear, unwrap, type Item, type Layer } from './layers.ts';

	let { item, layer, now }: { item: Item; layer: Layer; now: Date } = $props();

	const change = (percent: number | null) =>
		percent === null ? '' : `${percent > 0 ? '+' : ''}${percent.toFixed(1)}% in a year`;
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
		<a href={alert.source_url}>{layer.source.name} record</a>
	</p>
{:else if item.key === 'streams'}
	{const stream = $derived(item.properties)}
	<h3>{stream.name}</h3>
	<p class="figure">{stream.value.toFixed(2)} {stream.unit}</p>
	<p class="soft">
		Height above this gauge's own zero mark. Compare it with itself, not with other gauges.
	</p>
	<p class="source">
		Measured {clock(stream.observed_at, now)} · near {stream.area_name} ·
		<a href={stream.source_url}>{layer.source.name}</a>
	</p>
{:else if item.key === 'schools'}
	{const school = $derived(item.properties)}
	<h3>{school.name}</h3>
	<p class="soft">
		Grades {school.grades}
		{#if school.students}· {school.students.toLocaleString('en-US')} students{/if}
	</p>
	{#if school.year}
		<table>
			<thead>
				<tr>
					<th scope="col">{schoolYear(school.year)}</th>
					<th scope="col">School</th>
					<th scope="col">State target</th>
				</tr>
			</thead>
			<tbody>
				<tr>
					<th scope="row">Pass reading</th>
					<td>{school.reading}%</td>
					<td>{school.reading_target}%</td>
				</tr>
				<tr>
					<th scope="row">Pass math</th>
					<td>{school.math}%</td>
					<td>{school.math_target}%</td>
				</tr>
				<tr>
					<th scope="row">Miss 10% of days or more</th>
					<td>{school.absent}%</td>
					<td>{school.absent_target}% or less</td>
				</tr>
			</tbody>
		</table>
		<p class="soft">Compared with the state's targets. This is not its overall school rating.</p>
	{:else}
		<p>The state has no results for this school.</p>
	{/if}
	<p class="soft">{school.address}</p>
	<p class="source">{school.division} · <a href={school.source_url}>State school profile</a></p>
{:else if item.key === 'crime'}
	{const crime = $derived(item.properties)}
	<h3>{crime.name}</h3>
	<p class="figure">{crime.reports} {crime.reports === 1 ? 'report' : 'reports'}</p>
	<p class="soft">In 7 days, for the whole ZIP code</p>
	<table>
		<tbody>
			{#each crime.by_type as [type, count] (type)}
				<tr><th scope="row">{type}</th><td>{count}</td></tr>
			{/each}
		</tbody>
	</table>
	<p class="soft">
		County police only. Fairfax City, Falls Church, Herndon and Vienna have their own. Busy places
		get more reports, so this is not a measure of safety.
	</p>
	<p class="source"><a href={layer.source.url}>{layer.source.name}</a></p>
{:else}
	{const home = $derived(item.properties)}
	<h3>{home.name}</h3>
	<table>
		<tbody>
			<tr>
				<th scope="row">Typical home value</th>
				<td><strong>{dollars(home.home_value)}</strong><br />{change(home.home_value_change)}</td>
			</tr>
			{#if home.rent}
				<tr>
					<th scope="row">Typical rent</th>
					<td><strong>{dollars(home.rent)}</strong> a month<br />{change(home.rent_change)}</td>
				</tr>
			{/if}
		</tbody>
	</table>
	<p class="source">Estimates by <a href={layer.source.url}>{layer.source.name}</a></p>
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

	thead th {
		color: var(--ink-soft);
	}
</style>
