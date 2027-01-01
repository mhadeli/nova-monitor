<script lang="ts">
	import type { Snippet } from 'svelte';
	import { crimeColor, totals } from './crime.ts';
	import { age, points, row, sorted, summary, type Row } from './describe.ts';
	import type { Key, Layer, Measure } from './layers.ts';

	let {
		key,
		title,
		layer,
		failed,
		now,
		measure,
		highlight,
		onhighlight,
		onchoose,
		children
	}: {
		key: Key;
		title: string;
		layer: Layer | undefined;
		/** the last download failed */
		failed: boolean | undefined;
		now: Date;
		measure: Measure;
		/** the color that stands out on the map */
		highlight: string | null;
		onhighlight: (color: string) => void;
		onchoose: (id: string) => void;
		/** controls, above the list */
		children?: Snippet;
	} = $props();

	const status = $derived(layer && age(layer, now));
	const bars = $derived(key === 'crime' && layer ? totals(layer as Layer<'crime'>) : []);
	const most = $derived(Math.max(1, ...bars.map(([, count]) => count)));
</script>

{#snippet line({ name, note, value, trend }: Row)}
	<span class="name">
		<span class="title">{name}</span>
		{#if note}<small>{note}</small>{/if}
	</span>
	{#if trend && trend.length > 1}
		<svg viewBox="-2 -3 52 26" width="52" height="26" aria-hidden="true">
			<polyline points={points(trend, 48, 20)} />
		</svg>
	{/if}
	{#if value}<span class="value">{value}</span>{/if}
{/snippet}

<section aria-labelledby="{key}-title">
	<header>
		<h2 id="{key}-title">{title}</h2>
		{#if layer && status}
			<p class={['status', status.stale && 'stale']}>{status.label}</p>
		{/if}
	</header>
	<!-- it scrolls, so it takes keyboard focus -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="body" tabindex="0" role="group" aria-labelledby="{key}-title">
		{#if layer && status}
			<p class="soft">{summary(key, layer, measure)}</p>
			{@render children?.()}
			{#if bars.length}
				<ul class="bars">
					{#each bars as [type, count] (type)}
						{const color = $derived(crimeColor(type))}
						<li>
							<button
								class={['type', highlight && highlight !== color && 'faint']}
								aria-pressed={highlight === color}
								title="Highlight on the map"
								onclick={() => onhighlight(color)}
							>
								<span>{type}</span>
								<span
									class="bar"
									style:width="{(count / most) * 100}%"
									style:--color="var(--{color})"
								></span>
								<span class="count">{count}</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<ul>
				{#each sorted(layer, key) as item (item.properties.id)}
					{const content = $derived(row(item, now, measure))}
					<li>
						<button class="line" onclick={() => onchoose(item.properties.id)}>
							{@render line(content)}
						</button>
						{#if content.source}
							<a
								class="open"
								href={content.source.url}
								target="_blank"
								rel="noopener"
								aria-label="Source: {content.source.name}, {content.name}">Source ↗</a
							>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="source soft">
				Source:
				{#each Object.values(layer.sources) as { name, url }, i (url)}
					{i ? ' · ' : ''}<a href={url}>{name}</a>
				{/each}
			</p>
		{:else if failed}
			<p class="soft">Couldn't load this. Trying again every 5 minutes.</p>
		{:else}
			<p class="soft">Loading…</p>
		{/if}
	</div>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: var(--paper);
		font-size: var(--text-small);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 var(--space-2);
		padding: var(--space-2) 12px;
		border-bottom: 1px solid var(--rule);
	}

	h2 {
		font-size: var(--text-tiny);
		font-weight: 650;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.status {
		color: var(--ink-soft);
		font-size: var(--text-tiny);
	}

	.stale {
		color: var(--ink);
	}

	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: var(--space-2) 12px;
	}

	.body:focus-visible {
		outline-offset: -2px;
	}

	small {
		color: var(--ink-soft);
	}

	.source {
		padding-top: var(--space-2);
		font-size: var(--text-tiny);
	}

	.source a {
		color: inherit;
	}

	.bars {
		padding: var(--space-2) 0;
	}

	.type {
		display: grid;
		grid-template-columns: 8.5rem 1fr 2rem;
		align-items: center;
		width: calc(100% + 12px);
		min-height: 24px;
		margin: 0 -6px;
		padding: 0 6px;
		border: 0;
		border-radius: 4px;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.type:hover,
	.type[aria-pressed='true'] {
		background: var(--accent-wash);
	}

	.type[aria-pressed='true'] {
		font-weight: 600;
	}

	.faint {
		opacity: 0.5;
	}

	.bar {
		height: 8px;
		border-radius: 0 4px 4px 0;
		background: var(--color);
	}

	.count {
		text-align: right;
	}

	li:has(.line) {
		display: flex;
		margin: 0 -12px; /* the hover color reaches the panel's edges */
		border-top: 1px solid var(--rule);
	}

	li:has(.line):hover {
		background: var(--accent-wash);
	}

	.line {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		min-height: 36px;
		padding: 5px 12px;
		border: 0;
		background: none;
		color: inherit;
		line-height: 1.35;
		text-align: left;
		cursor: pointer;
	}

	.open {
		display: flex;
		flex: none;
		align-items: center;
		padding-right: 12px;
		color: var(--ink-soft);
		font-size: var(--text-tiny);
	}

	.open:hover {
		color: var(--ink);
	}

	.name {
		flex: 1;
		min-width: 0;
	}

	/* some zoning cases are described in a whole paragraph. The pop-up has all of it. */
	.title {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}

	small {
		display: block;
		font-size: var(--text-tiny);
	}

	svg {
		flex: none;
	}

	polyline {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.75;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.value {
		flex: none;
		max-width: 40%;
		font-weight: 600;
		text-align: right;
	}
</style>
