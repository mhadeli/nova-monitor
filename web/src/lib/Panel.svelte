<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		age,
		crimeColor,
		points,
		row,
		sorted,
		summary,
		totals,
		type Key,
		type Layer,
		type Measure,
		type Row
	} from './layers.ts';

	let {
		key,
		title,
		layer,
		failed,
		now,
		measure,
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
		onchoose: (id: string) => void;
		/** controls, above the list */
		children?: Snippet;
	} = $props();

	const status = $derived(layer && age(layer, now));
	const bars = $derived(key === 'crime' && layer ? totals(layer as Layer<'crime'>) : []);
	const most = $derived(Math.max(1, ...bars.map(([, count]) => count)));
</script>

{#snippet line({ name, note, value, color, trend }: Row)}
	{#if color}<span class="dot" style:--color="var(--{color})"></span>{/if}
	<span class="name">
		{name}
		{#if note}<small>{note}</small>{/if}
	</span>
	{#if trend && trend.length > 1}
		<svg viewBox="-2 -3 52 26" width="52" height="26" aria-hidden="true">
			<polyline points={points(trend, 48, 20)} />
		</svg>
	{/if}
	<span class="value">{value}</span>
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
			<p class="summary">{summary(key, layer, status.stale, measure)}</p>
			{@render children?.()}
			{#if bars.length}
				<ul class="bars">
					{#each bars as [type, count] (type)}
						<li>
							<span>{type}</span>
							<span
								class="bar"
								style:width="{(count / most) * 100}%"
								style:--color="var(--{crimeColor(type)})"
							></span>
							<span class="count">{count}</span>
						</li>
					{/each}
				</ul>
			{/if}
			<ul>
				{#each sorted(layer, key) as item (item.properties.id)}
					{const content = $derived(row(item, now, measure))}
					<li>
						{#if content.href}
							<a class="line" href={content.href} target="_blank" rel="noopener">
								{@render line(content)}
							</a>
						{:else}
							<button class="line" onclick={() => onchoose(item.properties.id)}>
								{@render line(content)}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="source">Source: <a href={layer.source.url}>{layer.source.name}</a></p>
		{:else if failed}
			<p class="summary">Couldn't load this. Trying again every minute.</p>
		{:else}
			<p class="summary">Loading…</p>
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

	.status::before {
		content: '';
		display: inline-block;
		width: 7px;
		height: 7px;
		margin-right: 6px;
		border-radius: 50%;
		background: var(--fresh);
	}

	.stale {
		color: var(--ink);
		font-weight: 600;
	}

	.stale::before {
		background: var(--watch);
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

	.summary,
	.source,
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

	.bars li {
		display: grid;
		grid-template-columns: 8.5rem 1fr 2rem;
		align-items: center;
		min-height: 20px;
	}

	.bar {
		height: 8px;
		border-radius: 0 4px 4px 0;
		background: var(--color);
	}

	.count {
		text-align: right;
	}

	.line {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: calc(100% + 24px); /* the hover color reaches the panel's edges */
		min-height: 36px;
		margin: 0 -12px;
		padding: 5px 12px;
		border: 0;
		border-top: 1px solid var(--rule);
		background: none;
		color: inherit;
		line-height: 1.35;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.line:hover {
		background: var(--accent-wash);
	}

	.dot {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--color);
	}

	.name {
		flex: 1;
		min-width: 0;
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

	.value::first-letter {
		text-transform: uppercase;
	}
</style>
