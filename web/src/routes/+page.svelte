<script lang="ts">
	import { onMount } from 'svelte';
	import {
		age,
		current,
		GROUPS,
		HOME_STEPS,
		row,
		summary,
		TARGETS,
		type Item,
		type Key,
		type Layer,
		type Layers
	} from '#lib/layers.ts';

	const ALL = GROUPS.flatMap((group) => group.layers);

	let now = $state(new Date());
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

	/** Only layers that are switched on are downloaded. */
	async function refresh() {
		await Promise.all(ALL.filter(({ key }) => shown[key]).map(({ key }) => load(key)));
		now = new Date();
	}

	function toggle(key: Key) {
		if (shown[key]) load(key);
	}

	function items(key: Key): Item[] {
		const features = (layers[key]?.features ?? []) as { properties: Item['properties'] }[];
		return features
			.map(({ properties }) => ({ key, properties }) as Item)
			.sort((a, b) => row(a).name.localeCompare(row(b).name));
	}

	onMount(() => {
		refresh();
		const timer = setInterval(refresh, 60_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head>
	<title>NoVA Monitor: Northern Virginia on one map</title>
	<meta
		name="description"
		content="Weather and flood alerts, stream levels, school results, crime reports and home values for Northern Virginia on one map, with a source for everything."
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
		{:else if key === 'streams'}
			{@render swatch('stream', 'Gauge', 'ring')}
		{:else if key === 'schools'}
			{#each TARGETS as { color, label } (color)}{@render swatch(color, label)}{/each}
			{@render swatch('none', 'No results')}
		{:else if key === 'crime'}
			{@render swatch('crime', 'Reports in one ZIP code. A bigger circle means more.')}
		{:else}
			{#each HOME_STEPS as { color, label } (color)}{@render swatch(color, label, 'step')}{/each}
		{/if}
	</ul>
	{#if key === 'schools'}
		<p class="soft">State targets for reading and math</p>
	{/if}
{/snippet}

<div class="screen">
	<div class="map">
		<!-- loaded separately, so the panel never waits for the map -->
		{#await import('#lib/Map.svelte') then { default: Map }}
			<Map layers={visible} {now} bind:chosen />
		{/await}
	</div>

	<main>
		<div class="masthead">
			<h1>NoVA Monitor</h1>
			<p class="soft">Public data for Northern Virginia. Pick layers, then click the map.</p>
		</div>

		{#each GROUPS as group (group.title)}
			<section>
				<h2>{group.title}</h2>
				{#each group.layers as { key, title } (key)}
					{const layer = $derived(layers[key] as Layer | undefined)}
					{const status = $derived(layer && age(layer, now))}
					<div class="layer">
						<label>
							<input type="checkbox" bind:checked={shown[key]} onchange={() => toggle(key)} />
							{title}
						</label>
						{#if shown[key]}
							<div class="about">
								{#if layer && status}
									<p>{summary(key, layer, status.stale)}</p>
									{@render legend(key)}
									<p class={['soft', status.stale && 'stale']}>
										{status.label} · <a href={layer.source.url}>{layer.source.name}</a>
									</p>
									{#if layer.features.length}
										<details>
											<summary>List</summary>
											<ul class="list">
												{#each items(key) as item (item.properties.id)}
													{const { name, value } = $derived(row(item))}
													<li>
														<button onclick={() => (chosen = { key, id: item.properties.id })}>
															<span>{name}</span><span class="value">{value}</span>
														</button>
													</li>
												{/each}
											</ul>
										</details>
									{/if}
								{:else if failed[key]}
									<p class="soft">Couldn't load this. Trying again every minute.</p>
								{:else}
									<p class="soft">Loading…</p>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</section>
		{/each}

		<footer class="soft">
			Not an emergency service. For official warnings see
			<a href="https://www.weather.gov/lwx/">weather.gov</a>. In an emergency call 911.
		</footer>
	</main>
</div>

<style>
	.screen {
		display: grid;
		grid-template-columns: 340px 1fr;
		height: 100dvh;
	}

	.map {
		position: relative;
		order: 1;
	}

	main {
		overflow-y: auto;
		padding: var(--space-4);
		background: var(--paper);
		box-shadow: 0 0 16px rgb(0 0 0 / 0.18);
		z-index: 1;
	}

	h1 {
		font-size: var(--text-masthead);
		font-weight: 780;
		line-height: 1.15;
		letter-spacing: -0.03em;
	}

	.soft {
		font-size: var(--text-small);
		color: var(--ink-soft);
	}

	.soft a {
		color: inherit;
	}

	section {
		margin-top: var(--space-4);
	}

	h2 {
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--ink);
		font-size: var(--text-small);
		font-weight: 600;
		color: var(--ink-soft);
	}

	.layer {
		padding: var(--space-2) 0;
		border-bottom: 1px solid var(--rule);
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 28px;
		font-weight: 600;
		cursor: pointer;
	}

	input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
	}

	.about {
		display: grid;
		gap: var(--space-1);
		padding-left: 26px;
		font-size: var(--text-small);
	}

	.stale {
		color: var(--ink);
		font-weight: 600;
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
	}

	.legend li {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		flex: none;
		width: 11px;
		height: 11px;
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

	summary {
		width: fit-content;
		color: var(--accent);
		cursor: pointer;
	}

	.list {
		max-height: 260px;
		overflow-y: auto;
	}

	.list button {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		width: 100%;
		padding: 6px 0;
		border: 0;
		border-bottom: 1px solid var(--rule);
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.list button:hover {
		background: var(--accent-wash);
	}

	.value {
		flex: none;
		color: var(--ink-soft);
	}

	.value::first-letter {
		text-transform: uppercase;
	}

	footer {
		margin-top: var(--space-4);
	}

	/* Phones: the map fills the screen and the panel slides up over it. */
	@media (max-width: 760px) {
		.screen {
			display: block;
			height: auto;
		}

		.map {
			position: fixed;
			inset: 0;
		}

		main {
			position: relative;
			margin-top: 60dvh;
			min-height: 40dvh;
			padding: var(--space-3);
			overflow: visible;
			border-radius: 16px 16px 0 0;
		}
	}
</style>
