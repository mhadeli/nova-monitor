<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { getLayer, getOffices } from '#lib/data.ts';
	import { age } from '#lib/describe.ts';
	import LayerList from '#lib/LayerList.svelte';
	import { PANELS, type Key, type Layer, type Layers, type Measure } from '#lib/layers.ts';
	import MeasureButtons from '#lib/MeasureButtons.svelte';
	import Panel from '#lib/Panel.svelte';
	import ThemeSwitch from '#lib/ThemeSwitch.svelte';

	let now = $state(new Date());
	let time = $state(''); // empty until the page runs, because the HTML is built ahead of time
	let shown = $state<{ [K in Key]?: boolean }>(
		Object.fromEntries(PANELS.map(({ key, on }) => [key, on]))
	);
	let measure = $state<Measure>('home_value');
	let highlight = $state<string | null>(null); // the color chosen in a legend
	let level = $state<number | null>(null); // the step chosen in the crime legend
	let roads = $state(true);
	let offices = $state.raw<Awaited<ReturnType<typeof getOffices>>>();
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
		// not every ZIP code has a rent or listings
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

	function refresh() {
		for (const { key } of PANELS) load(key);
		getOffices().then(
			(answer) => (offices = answer),
			() => (offices = undefined) // no answer is better than an old one
		);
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

	function clear() {
		highlight = null;
		level = null;
	}

	/** Make one color stand out, or go back to normal if it already does. */
	function pick(color: string, key?: Key) {
		const next = highlight === color ? null : color;
		clear(); // another type of crime has other steps
		highlight = next;
		if (key) shown[key] = true;
		if (highlight) scrollTo({ top: 0 }); // on phones the map may be scrolled out of view
	}

	/** Homes and population color the same ZIP codes, so one takes the place of the other. */
	function takeTurns(key: Key) {
		const other = key === 'homes' ? 'population' : key === 'population' ? 'homes' : undefined;
		if (!other || !shown[key] || !shown[other]) return;
		shown[other] = false;
		clear(); // a color of the other one may be highlighted
	}

	function choose(key: Key, id: string) {
		shown[key] = true;
		takeTurns(key);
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
		content="Local news, police and county news, crime reports, homes, population and new development for Northern Virginia on one screen, with a source for everything."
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
		{#if offices}
			<p class="offices">
				<a href="https://www.opm.gov/policy-data-oversight/snow-dismissal-procedures/current-status/"
					>Federal offices</a
				>: <strong>{offices.status}</strong>, {offices.day}
			</p>
		{/if}
		<p class="time">{time}</p>
		<ThemeSwitch {dark} onswitch={switchTheme} />
	</header>

	<main class={{ closed: !sideOpen }} style:--side="{side}%">
		<div class="map">
			<!-- loaded separately, so the panels never wait for the map -->
			{#await import('#lib/Map.svelte') then { default: Map }}
				<Map layers={visible} {measure} {dark} {highlight} {level} {roads} {now} bind:chosen />
			{/await}
			<LayerList
				bind:shown
				bind:measure
				bind:level
				bind:roads
				{highlight}
				onhighlight={pick}
				years={loaded.population?.features[0]?.properties.years}
				onswitch={(key) => {
					clear();
					takeTurns(key);
				}}
			/>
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

		<button
			class="tab"
			aria-expanded={sideOpen}
			aria-controls="sidebar"
			aria-label={sideOpen ? 'Hide news and data' : 'Show News & data'}
			title={sideOpen ? 'Hide news and data' : undefined}
			onclick={() => (sideOpen = !sideOpen)}
		>
			<svg viewBox="0 0 8 12" width="8" height="12" aria-hidden="true">
				<path d={sideOpen ? 'M2 1l5 5-5 5' : 'M6 1 1 6l5 5'} />
			</svg>
			{#if !sideOpen}News &amp; data{/if}
		</button>

		<div class="panels" id="sidebar">
			{#each PANELS as { key, title } (key)}
				<Panel
					{key}
					{title}
					layer={layers[key]}
					failed={failed[key]}
					{now}
					{measure}
					{highlight}
					onhighlight={(color) => pick(color, key)}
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
		align-items: center;
		gap: 0 var(--space-3);
		border-bottom: 1px solid var(--rule);
	}

	h1 {
		font-size: var(--text-title);
		font-weight: 780;
		letter-spacing: -0.02em;
	}

	.status,
	.offices {
		font-size: var(--text-small);
	}

	.offices a {
		color: inherit;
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

	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) max(300px, var(--side));
		min-height: 0;
	}

	.map {
		position: relative;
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
		grid-auto-rows: minmax(300px, 1fr);
		gap: var(--space-2);
		overflow-y: auto;
		padding: var(--space-2);
	}

	/* an odd one at the end takes the whole row */
	.panels > :global(section:last-child:nth-child(odd)) {
		grid-column: 1 / -1;
	}

	/* On the map's edge, next to what it hides. It stays when the sidebar is gone. */
	.tab {
		grid-area: 1 / 2;
		place-self: center start;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 18px 5px;
		border: 1px solid var(--rule);
		border-right: 0;
		border-radius: 8px 0 0 8px;
		background: var(--paper);
		box-shadow: -2px 0 8px rgb(0 0 0 / 0.2);
		font-size: var(--text-small);
		font-weight: 600;
		writing-mode: vertical-rl;
		cursor: pointer;
		translate: -100%;
	}

	.closed .tab {
		padding: 14px 8px;
		border-color: var(--accent);
	}

	.tab:hover {
		background: var(--accent-wash);
	}

	.tab path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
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

		.tab,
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
