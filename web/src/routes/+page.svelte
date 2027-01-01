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
	let side = $state(42); // the sidebar's width, in percent of the window
	let sideOpen = $state(true);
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

	/** Up to half the window. Pushed nearly to the edge, the sidebar closes. */
	function resize(percent: number) {
		sideOpen = percent > 10;
		side = Math.min(50, Math.max(20, percent));
	}

	function drag(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
		resize((1 - event.clientX / innerWidth) * 100);
	}

	function resizeByKey({ key }: KeyboardEvent) {
		if (key === 'ArrowLeft') resize(side + 2);
		if (key === 'ArrowRight') resize(side - 2);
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
		<button
			class="toggle"
			aria-expanded={sideOpen}
			aria-controls="sidebar"
			onclick={() => (sideOpen = !sideOpen)}
		>
			{sideOpen ? 'Hide sidebar' : 'Show sidebar'}
		</button>
		<button onclick={switchTheme}>{dark ? 'Light mode' : 'Dark mode'}</button>
	</header>

	<main class={{ closed: !sideOpen }} style:--side="{side}%">
		<div class="map">
			<!-- loaded separately, so the panels never wait for the map -->
			{#await import('#lib/Map.svelte') then { default: Map }}
				<Map layers={visible} {measure} {now} bind:chosen />
			{/await}
			<LayerList bind:shown bind:measure />
		</div>

		<!-- a separator that moves is a control, so it takes focus and keys -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="divider"
			role="separator"
			tabindex="0"
			aria-label="Resize the sidebar"
			aria-controls="sidebar"
			aria-orientation="vertical"
			aria-valuemin={0}
			aria-valuemax={50}
			aria-valuenow={sideOpen ? Math.round(side) : 0}
			onpointerdown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
			onpointermove={drag}
			onkeydown={resizeByKey}
		></div>

		<div class="panels" id="sidebar">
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

	header button {
		padding: 2px var(--space-2);
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: none;
		font-size: var(--text-tiny);
		cursor: pointer;
	}

	header button:hover {
		background: var(--accent-wash);
	}

	footer {
		border-top: 1px solid var(--rule);
		color: var(--ink-soft);
		font-size: var(--text-tiny);
	}

	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) max(300px, var(--side));
		min-height: 0;
	}

	/* The map and everything on it is dark in both themes. */
	.map {
		position: relative;
		color-scheme: dark;
		background: var(--paper);
		color: var(--ink);
	}

	/* over the empty left edge of the panels */
	.divider {
		display: grid;
		place-items: center;
		grid-area: 1 / 2;
		z-index: 1;
		width: var(--space-2);
		cursor: col-resize;
		touch-action: none;
		user-select: none;
	}

	.divider::before {
		content: '';
		width: 3px;
		height: 40px;
		border-radius: 2px;
		background: var(--ink-soft);
	}

	.divider:is(:hover, :active, :focus-visible)::before {
		height: 100%;
		background: var(--accent);
	}

	.panels {
		grid-area: 1 / 2;
		display: grid;
		/* two columns when they fit, never three */
		grid-template-columns: repeat(auto-fit, minmax(max(260px, 40%), 1fr));
		grid-auto-rows: minmax(230px, 1fr);
		gap: var(--space-2);
		overflow-y: auto;
		padding: var(--space-2);
	}

	@media (min-width: 901px) {
		.closed {
			grid-template-columns: minmax(0, 1fr) var(--space-2); /* the divider stays, to pull it open */
		}

		.closed .panels {
			display: none;
		}
	}

	/* Small screens: the page scrolls, with the map first and the panels under it. */
	@media (max-width: 900px) {
		.screen,
		main {
			display: block;
			height: auto;
		}

		.toggle,
		.divider {
			display: none;
		}

		.map {
			height: 60dvh;
		}

		.panels {
			grid-template-columns: minmax(0, 1fr);
			grid-auto-rows: auto;
			overflow: visible;
		}

		.panels > :global(section) {
			max-height: 380px;
		}
	}
</style>
