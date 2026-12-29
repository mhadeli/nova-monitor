<script lang="ts">
	import { onMount } from 'svelte';
	import { age, clock, current, unwrap, type AlertLayer, type StreamLayer } from '#lib/layers.ts';

	let now = $state(new Date());
	let alerts = $state.raw<AlertLayer>();
	let streams = $state.raw<StreamLayer>();
	let failed = $state({ weather: false, streams: false });
	let shown = $state({ weather: true, streams: true });
	let selected = $state<string | null>(null);

	const activeAlerts = $derived(alerts && current(alerts, now));
	const sortedStreams = $derived(
		streams?.features.toSorted((a, b) => a.properties.name.localeCompare(b.properties.name))
	);

	async function load<Layer>(name: keyof typeof failed): Promise<Layer | undefined> {
		try {
			const response = await fetch(`/data/live/${name}.geojson`, { cache: 'no-cache' });
			if (!response.ok) throw new Error(response.statusText);
			failed[name] = false;
			return await response.json();
		} catch {
			failed[name] = true;
		}
	}

	async function refresh() {
		const [newAlerts, newStreams] = await Promise.all([
			load<AlertLayer>('weather'),
			load<StreamLayer>('streams')
		]);
		now = new Date();
		// on failure keep what we have: its age label shows how old it is
		alerts = newAlerts ?? alerts;
		streams = newStreams ?? streams;
	}

	onMount(() => {
		refresh();
		const timer = setInterval(refresh, 60_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (selected) document.getElementById(selected)?.scrollIntoView({ block: 'nearest' });
	});
</script>

<svelte:head>
	<title>NoVA Monitor: Northern Virginia right now</title>
	<meta
		name="description"
		content="Live weather alerts and stream levels for Northern Virginia, from public data, with a source for everything."
	/>
</svelte:head>

{#snippet heading(title: string, layer: AlertLayer | StreamLayer | undefined, key: keyof typeof shown)}
	{const status = $derived(layer && age(layer, now))}
	<header>
		<h2>{title}</h2>
		<label><input type="checkbox" bind:checked={shown[key]} /> On map</label>
		<p class={['status', status?.stale && 'stale']}>
			{#if status}
				{status.label} · <a href={layer!.source.url}>{layer!.source.name}</a>
			{:else if failed[key]}
				Couldn't load this. Trying again every minute.
			{:else}
				Loading…
			{/if}
		</p>
	</header>
{/snippet}

<div class="screen">
	<div class="map">
		<!-- loaded separately, so the list never waits for the map -->
		{#await import('#lib/Map.svelte') then { default: Map }}
			<Map
				alerts={shown.weather ? activeAlerts : undefined}
				streams={shown.streams ? streams : undefined}
				bind:selected
			/>
		{/await}
	</div>

	<main>
		<div class="masthead">
			<h1>NoVA Monitor</h1>
			<p>
				Northern Virginia, {now.toLocaleDateString('en-US', {
					weekday: 'long',
					month: 'long',
					day: 'numeric',
					timeZone: 'America/New_York'
				})}
			</p>
		</div>

		<section>
			{@render heading('Weather alerts', alerts, 'weather')}
			{#if alerts && activeAlerts?.features.length === 0}
				<p class="empty">
					{age(alerts, now).stale
						? 'No alerts were in effect at the last update.'
						: 'No alerts in effect.'}
				</p>
			{/if}
			<ul>
				{#each activeAlerts?.features ?? [] as { properties: alert } (alert.id)}
					{const open = $derived(selected === alert.id)}
					<li id={alert.id} class={['alert', alert.severity]}>
						<button aria-expanded={open} onclick={() => (selected = open ? null : alert.id)}>
							<strong>{alert.title}</strong>
							<span class="severity">{alert.severity}</span>
							<span class="where">
								{alert.area_names.join(', ')}
								{#if alert.expires_at}· until {clock(alert.expires_at, now)}{/if}
							</span>
						</button>
						{#if open}
							<div class="details">
								{#if alert.instruction}<p class="instruction">{unwrap(alert.instruction)}</p>{/if}
								{#if alert.description}<p>{unwrap(alert.description)}</p>{/if}
								<p>Issued {clock(alert.observed_at, now)}. <a href={alert.source_url}>Source record</a></p>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		<section>
			{@render heading('Stream levels', streams, 'streams')}
			{#if streams}
				<p class="empty">
					{streams.features.length === 0
						? 'No gauges have reported in the last day.'
						: 'Feet above each gauge’s own zero mark. Compare a gauge with itself, not with others.'}
				</p>
			{/if}
			<ul>
				{#each sortedStreams ?? [] as { properties: stream } (stream.id)}
					{const open = $derived(selected === stream.id)}
					<li id={stream.id}>
						<button
							class="stream"
							aria-expanded={open}
							onclick={() => (selected = open ? null : stream.id)}
						>
							<span>{stream.name}</span>
							<span class="value">{stream.value.toFixed(2)} {stream.unit}</span>
						</button>
						{#if open}
							<div class="details">
								<p>
									Measured {clock(stream.observed_at, now)}. Nearest area: {stream.area_name}.
									<a href={stream.source_url}>Gauge page</a>
								</p>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		<footer>
			Not an emergency service. For official warnings see
			<a href="https://www.weather.gov/lwx/">weather.gov</a>. In an emergency call 911.
		</footer>
	</main>
</div>

<style>
	.screen {
		display: grid;
		grid-template-columns: 400px 1fr;
		height: 100dvh;
	}

	.map {
		position: relative;
		order: 1;
	}

	main {
		overflow-y: auto;
		padding: var(--space-4);
		border-right: 1px solid var(--rule);
		background: var(--paper);
	}

	.masthead {
		padding-bottom: var(--space-2);
		border-bottom: 3px double var(--ink);
	}

	h1 {
		font-size: var(--text-masthead);
		font-weight: 780;
		line-height: 1.15;
		letter-spacing: -0.03em;
	}

	.masthead p,
	.status,
	label,
	.empty,
	footer {
		font-size: var(--text-small);
		color: var(--ink-soft);
	}

	section {
		margin-top: var(--space-4);
	}

	section header {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: baseline;
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--ink);
	}

	h2 {
		font-size: var(--text-title);
		font-weight: 680;
		letter-spacing: -0.01em;
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		cursor: pointer;
	}

	input {
		margin: 0;
		accent-color: var(--accent);
	}

	.status {
		grid-column: 1 / -1;
	}

	.status a {
		color: inherit;
	}

	.stale {
		color: var(--ink);
		font-weight: 600;
	}

	.empty {
		padding-top: var(--space-2);
	}

	li {
		border-bottom: 1px solid var(--rule);
		scroll-margin: var(--space-3);
	}

	li button {
		display: grid;
		grid-template-columns: 1fr auto;
		column-gap: var(--space-3);
		width: 100%;
		padding: var(--space-2) 0;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	li button:hover {
		background: var(--accent-wash);
	}

	.alert {
		--color: var(--notice);
		padding-left: var(--space-3);
		box-shadow: inset 4px 0 var(--color);
	}

	.moderate {
		--color: var(--watch);
	}

	.severe,
	.extreme {
		--color: var(--warning);
	}

	.severity {
		font-size: var(--text-small);
		font-weight: 600;
		text-transform: capitalize;
	}

	.where {
		grid-column: 1 / -1;
		font-size: var(--text-small);
		color: var(--ink-soft);
	}

	.value {
		font-weight: 600;
		white-space: nowrap;
	}

	.details {
		display: grid;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
		font-size: var(--text-small);
	}

	.details p {
		white-space: pre-line;
	}

	.instruction {
		font-weight: 600;
	}

	footer {
		margin-top: var(--space-5);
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
			margin-top: 58dvh;
			min-height: 42dvh;
			padding: var(--space-3);
			overflow: visible;
			border: 0;
			border-radius: 16px 16px 0 0;
			box-shadow: 0 -2px 16px rgb(0 0 0 / 0.18);
		}
	}
</style>
