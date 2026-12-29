<script lang="ts">
	import { onMount } from 'svelte';
	import {
		age,
		current,
		GROUPS,
		HOME_STEPS,
		TARGETS,
		type Key,
		type Layer,
		type Layers,
		UNKNOWN
	} from '#lib/layers.ts';
	import Panel from '#lib/Panel.svelte';

	const ALL = GROUPS.flatMap((group) => group.layers);

	let now = $state(new Date());
	let time = $state(''); // empty until the page runs, because the HTML is built ahead of time
	let listOpen = $state(false);
	let shown = $state(Object.fromEntries(ALL.map(({ key, on }) => [key, on])) as Record<Key, boolean>);
	let loaded = $state.raw<Layers>({});
	let failed = $state<{ [K in Key]?: boolean }>({});
	let chosen = $state.raw<{ key: Key; id: string } | null>(null);

	const layers = $derived<Layers>({
		...loaded,
		weather: loaded.weather && current(loaded.weather, now)
	});
	const visible = $derived<Layers>(
		Object.fromEntries(Object.entries(layers).filter(([key]) => shown[key as Key]))
	);
	const waiting = $derived(ALL.some(({ key }) => !layers[key] && !failed[key]));
	const behind = $derived(
		ALL.filter(({ key }) => {
			const layer = layers[key] as Layer | undefined;
			return layer ? age(layer, now).stale : failed[key];
		}).length
	);

	async function load(key: Key) {
		try {
			const response = await fetch(`/data/live/${key}.geojson`, { cache: 'no-cache' });
			if (!response.ok) throw new Error(response.statusText);
			const layer = await response.json();
			loaded = { ...loaded, [key]: layer }; // after the wait: other layers load at the same time
			failed[key] = false;
		} catch {
			failed[key] = true; // keep what we have: its age label shows how old it is
		}
	}

	async function refresh() {
		await Promise.all(ALL.map(({ key }) => load(key)));
		now = new Date();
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
		const timers = [setInterval(refresh, 60_000), setInterval(tick, 1000)];
		return () => timers.forEach(clearInterval);
	});
</script>

<svelte:head>
	<title>NoVA Monitor: Northern Virginia on one screen</title>
	<meta
		name="description"
		content="Weather and flood alerts, creek levels, school results, crime reports and home values for Northern Virginia on one screen, with a source for everything."
	/>
</svelte:head>

{#snippet swatch(color: string, label: string, shape = 'dot')}
	<li><span class={['swatch', shape]} style:--color="var(--{color})"></span>{label}</li>
{/snippet}

{#snippet legend(key: Key)}
	{#if key === 'schools'}
		<p class="soft">State targets for reading and math</p>
	{/if}
	<ul class="legend">
		{#if key === 'weather'}
			{@render swatch('warning', 'Severe', 'area')}
			{@render swatch('watch', 'Moderate', 'area')}
			{@render swatch('notice', 'Minor', 'area')}
		{:else if key === 'streams'}
			{@render swatch('stream', 'Gauge', 'ring')}
		{:else if key === 'schools'}
			{#each TARGETS as { color, label } (color)}{@render swatch(color, label)}{/each}
			{@render swatch(UNKNOWN.color, UNKNOWN.label)}
		{:else if key === 'crime'}
			{@render swatch('crime', 'Reports in one ZIP code. A bigger circle means more.')}
		{:else}
			{#each HOME_STEPS as { color, label } (color)}{@render swatch(color, label, 'step')}{/each}
		{/if}
	</ul>
{/snippet}

<div class="screen">
	<header>
		<h1>NoVA Monitor</h1>
		<p class={['status', behind && 'behind']} role="status">
			{#if behind}
				{behind} of {ALL.length} sources out of date
			{:else if waiting}
				Loading…
			{:else}
				All {ALL.length} sources up to date
			{/if}
		</p>
		<p class="time">{time}</p>
	</header>

	<main>
		<div class="map">
			<!-- loaded separately, so the panels never wait for the map -->
			{#await import('#lib/Map.svelte') then { default: Map }}
				<Map layers={visible} {now} bind:chosen />
			{/await}
			<details class="layers" bind:open={listOpen}>
				<summary>Layers</summary>
				{#each GROUPS as group (group.title)}
					<fieldset>
						<legend>{group.title}</legend>
						{#each group.layers as { key, title } (key)}
							<label><input type="checkbox" bind:checked={shown[key]} />{title}</label>
							{#if shown[key]}
								<div class="key">{@render legend(key)}</div>
							{/if}
						{/each}
					</fieldset>
				{/each}
			</details>
		</div>

		<div class="panels">
			{#each ALL as { key, title } (key)}
				<Panel
					{key}
					{title}
					layer={layers[key]}
					failed={failed[key]}
					{now}
					onchoose={(id) => choose(key, id)}
				/>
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
		grid-template-rows: auto;
		grid-auto-rows: minmax(240px, 1fr);
		gap: var(--space-2);
		overflow-y: auto;
		padding: var(--space-2);
	}

	.panels > :global(.weather) {
		grid-column: 1 / -1;
		max-height: 240px;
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

	fieldset {
		margin: var(--space-2) 0 0;
		padding: 0;
		border: 0;
	}

	legend,
	.soft {
		padding: 0;
		color: var(--ink-soft);
		font-size: var(--text-tiny);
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

	.step {
		width: 16px;
		border-radius: 2px;
	}

	@media (min-width: 2800px) {
		.panels {
			grid-template-columns: repeat(4, minmax(0, 1fr));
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
