<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import {
		age,
		CRIMES,
		current,
		liveAlerts,
		MEASURES,
		NO_CRIME_DATA,
		PANELS,
		type Key,
		type Layer,
		type Layers,
		type Measure
	} from '#lib/layers.ts';
	import Panel from '#lib/Panel.svelte';

	let now = $state(new Date());
	let time = $state(''); // empty until the page runs, because the HTML is built ahead of time
	let listOpen = $state(false);
	let shown = $state(Object.fromEntries(PANELS.map(({ key, on }) => [key, on])));
	let measure = $state<Measure>('home_value');
	let loaded = $state.raw<Layers>({});
	let failed = $state<{ [K in Key]?: boolean }>({});
	let chosen = $state.raw<{ key: Key; id: string } | null>(null);

	const layers = $derived<Layers>({
		...loaded,
		weather: loaded.weather && current(loaded.weather, now),
		// not every ZIP code has a rent
		homes: loaded.homes && {
			...loaded.homes,
			features: loaded.homes.features.filter(({ properties }) => properties[measure])
		}
	});
	const visible = $derived<Layers>(
		Object.fromEntries(Object.entries(layers).filter(([key]) => shown[key]))
	);
	const waiting = $derived(PANELS.some(({ key }) => !layers[key] && !failed[key]));
	const behind = $derived(
		PANELS.filter(({ key }) => {
			const layer = layers[key] as Layer | undefined;
			return layer ? age(layer, now).stale : failed[key];
		}).length
	);

	// Straight from the National Weather Service, because a flood warning can't wait for our hourly copy.
	const ALERTS = 'https://api.weather.gov/alerts/active?area=VA&status=actual';

	async function get(url: string) {
		const response = await fetch(url, { cache: 'no-cache' });
		if (!response.ok) throw new Error(response.statusText);
		return response.json();
	}

	async function alerts() {
		const [raw, counties] = await Promise.all([get(ALERTS), get(`${resolve('/')}data/areas.geojson`)]);
		return liveAlerts(raw, counties, new Date());
	}

	async function load(key: Key) {
		try {
			const copy = () => get(`${resolve('/')}data/live/${key}.geojson`);
			const layer: Layer = await (key === 'weather' ? alerts().catch(copy) : copy());
			// the hourly copy can be older than the live alerts we already have
			const have = loaded[key]?.updated_at ?? 0;
			if (new Date(layer.updated_at) < new Date(have)) return;
			loaded = { ...loaded, [key]: layer }; // after the wait: other layers load at the same time
			failed[key] = false;
		} catch {
			failed[key] = true; // keep what we have: its age label shows how old it is
		}
	}

	async function refresh() {
		await Promise.all(PANELS.map(({ key }) => load(key)));
	}

	function tick() {
		time = new Date().toLocaleString('en-US', {
			timeZone: 'America/New_York',
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			second: '2-digit'
		});
	}

	function choose(key: Key, id: string) {
		shown[key] = true;
		chosen = { key, id };
	}

	onMount(() => {
		listOpen = matchMedia('(min-width: 901px)').matches;
		refresh();
		tick();
		const timers = [
			setInterval(refresh, 300_000),
			setInterval(() => {
				now = new Date(); // alerts end on time between downloads
				if (!document.hidden) load('weather');
			}, 60_000),
			setInterval(tick, 1000)
		];
		return () => timers.forEach(clearInterval);
	});
</script>

<svelte:head>
	<title>NoVA Monitor: Northern Virginia on one screen</title>
	<meta
		name="description"
		content="Local news, weather and flood alerts, live rain radar, creek levels, crime reports and home values for Northern Virginia on one screen, with a source for everything."
	/>
</svelte:head>

{#snippet swatch(color: string, label: string, shape = 'dot')}
	<li><span class={['swatch', shape]} style:--color="var(--{color})"></span>{label}</li>
{/snippet}

{#snippet legend(key: Key)}
	<ul class="legend">
		{#if key === 'weather'}
			{@render swatch('warning', 'Severe', 'area')}
			{@render swatch('watch', 'Moderate', 'area')}
			{@render swatch('notice', 'Minor', 'area')}
			<li><span class="swatch rain"></span>Rain now, light to heavy</li>
		{:else if key === 'streams'}
			{@render swatch('stream', 'Gauge', 'ring')}
		{:else if key === 'crime'}
			{#each CRIMES as { color, types } (color)}{@render swatch(color, types.join(', '))}{/each}
		{:else}
			{#each MEASURES[measure].steps as { color, label } (color)}
				{@render swatch(color, label, 'step')}
			{/each}
		{/if}
	</ul>
	{#if key === 'crime'}
		<p class="soft">One dot per report, grouped by ZIP code or town. {NO_CRIME_DATA}</p>
	{/if}
{/snippet}

{#snippet measures()}
	<div class="measures">
		{#each Object.entries(MEASURES) as [key, { label }] (key)}
			<button aria-pressed={measure === key} onclick={() => (measure = key as Measure)}>
				{label}
			</button>
		{/each}
	</div>
{/snippet}

<div class="screen">
	<header>
		<h1>NoVA Monitor</h1>
		<p class={['status', behind && 'behind']} role="status">
			{#if behind}
				{behind} of {PANELS.length} sources out of date
			{:else if waiting}
				Loading…
			{:else}
				All {PANELS.length} sources up to date
			{/if}
		</p>
		<p class="time">{time}</p>
	</header>

	<main>
		<div class="map">
			<!-- loaded separately, so the panels never wait for the map -->
			{#await import('#lib/Map.svelte') then { default: Map }}
				<Map layers={visible} radar={!!shown.weather} {measure} {now} bind:chosen />
			{/await}
			<details class="layers" bind:open={listOpen}>
				<summary>Layers</summary>
				{#each PANELS as { key, title, on } (key)}
					{#if on !== undefined}
						<label><input type="checkbox" bind:checked={shown[key]} />{title}</label>
						{#if shown[key]}
							<div class="key">
								{#if key === 'homes'}{@render measures()}{/if}
								{@render legend(key)}
							</div>
						{/if}
					{/if}
				{/each}
			</details>
		</div>

		<div class="panels">
			{#each PANELS as { key, title } (key)}
				<Panel
					{key}
					{title}
					layer={layers[key]}
					failed={failed[key]}
					{now}
					{measure}
					onchoose={(id) => choose(key, id)}
				>
					{#if key === 'homes'}{@render measures()}{/if}
				</Panel>
			{/each}
		</div>
	</main>

	<footer>
		Not an emergency service. For official warnings see
		<a href="https://www.weather.gov/lwx/">weather.gov</a>. In an emergency call 911.
	</footer>
</div>

<style>
	.screen {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		height: 100dvh;
		background: var(--ground);
	}

	header,
	footer {
		padding: var(--space-2) var(--space-3);
		background: var(--paper);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-3);
		border-bottom: 1px solid var(--rule);
	}

	h1 {
		font-size: var(--text-title);
		font-weight: 780;
		letter-spacing: -0.02em;
	}

	.status {
		font-size: var(--text-small);
	}

	.status::before {
		content: '';
		display: inline-block;
		width: 8px;
		height: 8px;
		margin-right: 6px;
		border-radius: 50%;
		background: var(--fresh);
	}

	.behind {
		font-weight: 600;
	}

	.behind::before {
		background: var(--watch);
	}

	.time {
		margin-left: auto;
		color: var(--ink-soft);
		font-size: var(--text-small);
	}

	footer {
		border-top: 1px solid var(--rule);
		color: var(--ink-soft);
		font-size: var(--text-tiny);
	}

	footer a {
		color: inherit;
	}

	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 42%;
		min-height: 0;
	}

	/* The map and everything on it is dark in both themes. */
	.map {
		position: relative;
		color-scheme: dark;
		background: var(--paper);
		color: var(--ink);
	}

	.panels {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-auto-rows: minmax(230px, 1fr);
		gap: var(--space-2);
		overflow-y: auto;
		padding: var(--space-2);
	}

	.layers {
		position: absolute;
		top: var(--space-2);
		left: var(--space-2);
		z-index: 2; /* over the map, under its pop-up */
		width: 256px;
		max-height: calc(100% - 48px);
		overflow-y: auto;
		padding: var(--space-2) 12px;
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: color-mix(in srgb, var(--paper) 92%, transparent);
		font-size: var(--text-small);
	}

	.layers:not([open]) {
		width: auto;
	}

	summary {
		font-weight: 650;
		cursor: pointer;
	}

	.soft {
		color: var(--ink-soft);
	}

	.measures {
		display: flex;
		gap: var(--space-1);
		padding: var(--space-1) 0;
	}

	.measures button {
		padding: 2px var(--space-2);
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: none;
		font-size: var(--text-tiny);
		cursor: pointer;
	}

	.measures button[aria-pressed='true'] {
		border-color: var(--accent);
		background: var(--accent-wash);
		font-weight: 600;
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 28px;
		cursor: pointer;
	}

	input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}

	.key {
		padding: 0 0 var(--space-1) 24px;
		font-size: var(--text-tiny);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
	}

	.legend li {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--color);
	}

	.area {
		width: 16px;
		border: 2px solid var(--color);
		border-radius: 2px;
		background: color-mix(in srgb, var(--color) 25%, transparent);
	}

	.ring {
		border: 3px solid var(--color);
		background: none;
	}

	.rain {
		width: 28px;
		border-radius: 2px;
		background: linear-gradient(90deg, #1fb5e8, #1fcf2e, #f3e21b, #e8321c); /* as the radar draws it */
	}

	.step {
		width: 16px;
		border-radius: 2px;
	}

	@media (min-width: 2200px) {
		.panels {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (max-width: 1339px) {
		.panels {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* Small screens: the page scrolls, with the map first and the panels under it. */
	@media (max-width: 900px) {
		.screen,
		main {
			display: block;
			height: auto;
		}

		.map {
			height: 60dvh;
		}

		.panels {
			grid-auto-rows: auto;
			overflow: visible;
		}

		.panels > :global(section) {
			max-height: 380px;
		}
	}
</style>
