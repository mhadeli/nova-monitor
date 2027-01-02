<script lang="ts">
	import { crimeColor } from './crime.ts';
	import { ago, day, dollars, month, number, plural, yearly } from './format.ts';
	import type { Item, Layer } from './layers.ts';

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

{#if item.key === 'crime'}
	{const crime = $derived(item.properties)}
	<h3>{crime.name}</h3>
	<p class="figure">{plural(crime.reports, 'report')}</p>
	<p class="soft">
		{day(crime.first_day)} to {day(crime.last_day)}, for the whole outlined area.
		{#if crime.reports}The police don't publish where each one happened.{/if}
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
	<p class="source soft"><a href={source.url}>{source.name}</a></p>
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
			{#if home.for_sale}
				<tr>
					<th scope="row">For sale in {month(home.listed_month!)}</th>
					<td>
						<strong>{plural(home.for_sale, 'home')}</strong><br />
						typically {dollars(home.asking_price ?? 0)},<br />{home.days_on_market} days on the market
					</td>
				</tr>
			{/if}
		</tbody>
	</table>
	<p class="source soft">
		Estimates and listings by
		{#each Object.values(layer.sources) as { name, url }, i (url)}
			{i ? ' and ' : ''}<a href={url}>{name}</a>
		{/each}
	</p>
{:else if item.key === 'population'}
	{const residents = $derived(item.properties)}
	<h3>{residents.name}</h3>
	<p class="figure">{number(residents.population)} people</p>
	<p class="soft">
		Average of {residents.years}. It is an estimate from a survey{#if residents.margin}, give or take
			{number(residents.margin)}{/if}.
	</p>
	<p class="source soft"><a href={source.url}>{source.name}</a></p>
{:else if item.key === 'development'}
	{const project = $derived(item.properties)}
	<h3>{project.title}</h3>
	<p class="soft">{project.kind} · {project.place}</p>
	<p><strong>{project.status}</strong></p>
	{#if project.planned}
		<p>
			{plural(project.planned, 'building')} planned, {project.built} built so far, as of
			{month(project.as_of)}.
		</p>
	{:else}
		<p>Filed in {month(project.as_of)}. A case is a request, so it may change or be refused.</p>
	{/if}
	<p class="source soft">
		<a href={project.source_url} target="_blank" rel="noopener">
			{project.planned ? "The county's data center page" : 'Open the case'}
		</a>
	</p>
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
	<p class="source soft">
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

	.figure {
		font-size: var(--text-masthead);
		font-weight: 700;
		line-height: 1.2;
	}

	.source {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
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
		margin-right: var(--space-2);
	}
</style>
