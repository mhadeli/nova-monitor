<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { getLayer } from '#lib/data.ts';
	import { age } from '#lib/describe.ts';
	import LayerList from '#lib/LayerList.svelte';
	import { PANELS, type Key, type Layer, type Layers, type Measure } from '#lib/layers.ts';
	import MeasureButtons from '#lib/MeasureButtons.svelte';
	import Panel from '#lib/Panel.svelte';

	let now = $state(new Date());
	let time = $state(''); // empty until the page runs, because the HTML is built ahead of time
	let shown = $state<{ [K in Key]?: boolean }>(
		Object.fromEntries(PANELS.map(({ key, on }) => [key, on]))
	);
	let measure = $state<Measure>('home_value');
	let theme = $state(''); // empty follows the visitor's system
	const systemDark = new MediaQuery('prefers-color-scheme: dark');
	const dark = $derived(theme ? theme === 'dark' : systemDark.current);
	let loaded = $state.raw<Layers>({});
	let failed = $state<{ [K in Key]?: boolean }>({});
	let chosen = $state.raw<{ key: Key; id: string } | null>(null);

	const layers = $derived<Layers>({
		...loaded,
		// not every ZIP code has a rent
		homes: loaded.homes && {
			...loaded.homes,
			features: loaded.homes.features.filter(({ properties }) => properties[measure])
		}
	});
	const visible = $derived<Layers>(
		Object.fromEntries(Object.entries(layers).filter(([key]) => shown[key as Key]))
	);
	const waiting = $derived(PANELS.some(({ key }) => !layers[key] && !failed[key]));
	const behind = $derived(
		PANELS.filter(({ key }) => {
			const layer = layers[key] as Layer | undefined;
			return layer ? age(layer, now).stale : failed[key];
		}).length
	);

	async function load(key: Key) {
		try {
			const layer = await getLayer(key);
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

	function switchTheme() {
		theme = dark ? 'light' : 'dark';
		document.documentElement.style.colorScheme = theme;
		localStorage.setItem('nova-theme', theme); // last, because it fails if the browser blocks storage
	}

	onMount(() => {
		theme = document.documentElement.style.colorScheme; // set in app.html
		refresh();
		tick();
		const timers = [
			setInterval(refresh, 300_000),
			setInterval(() => (now = new Date()), 60_000),
			setInterval(tick, 1000)
		];
		return () => timers.forEach(clearInterval);
	});
</script>

<svelte:head>
	<title>NoVA Monitor: Northern Virginia on one screen</title>
	<meta
		name="description"
		content="Local news, police and county news, crime reports and home values for Northern Virginia on one screen, with a source for everything."
	/>
</svelte:head>

<div class="screen">
	<header>
		<h1>NoVA Monitor</h1>
		<p class={['status', behind && 'stale']} role="status">
			{#if behind}
				{behind} of {PANELS.length} sources out of date
			{:else if waiting}
				Loading…
			{:else}
				All {PANELS.length} sources up to date
			{/if}
		</p>
		<p class="time">{time}</p>
		<button class="theme" onclick={switchTheme}>{dark ? 'Light mode' : 'Dark mode'}</button>
	</header>

	<main>
		<div class="map">
			<!-- loaded separately, so the panels never wait for the map -->
			{#await import('#lib/Map.svelte') then { default: Map }}
				<Map layers={visible} {measure} {now} bind:chosen />
			{/await}
			<LayerList bind:shown bind:measure />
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
					{#if key === 'homes'}<MeasureButtons bind:measure />{/if}
				</Panel>
			{/each}
		</div>
	</main>

	<footer>
		Not an emergency service. In an emergency call 911.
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

	.time {
		margin-left: auto;
		color: var(--ink-soft);
		font-size: var(--text-small);
	}

	.theme {
		padding: 2px var(--space-2);
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: none;
		font-size: var(--text-tiny);
		cursor: pointer;
	}

	.theme:hover {
		background: var(--accent-wash);
	}

	footer {
		border-top: 1px solid var(--rule);
		color: var(--ink-soft);
		font-size: var(--text-tiny);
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
