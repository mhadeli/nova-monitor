<!-- The list over the map: switch layers on and off, and read their legends. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { CRIMES, NO_CRIME_DATA } from './crime.ts';
	import { MEASURES, PANELS, type Key, type Measure } from './layers.ts';
	import MeasureButtons from './MeasureButtons.svelte';

	let {
		shown = $bindable(),
		measure = $bindable()
	}: {
		/** which layers are switched on */
		shown: { [K in Key]?: boolean };
		measure: Measure;
	} = $props();

	let open = $state(false);
	onMount(() => {
		open = matchMedia('(min-width: 901px)').matches; // on phones it would cover the map
	});
</script>

{#snippet swatch(color: string, label: string, shape = '')}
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

<details class="layers" bind:open>
	<summary>Layers</summary>
	{#each PANELS as { key, title, on } (key)}
		{#if on !== undefined}
			<label><input type="checkbox" bind:checked={shown[key]} />{title}</label>
			{#if shown[key]}
				<div class="key">
					{#if key === 'homes'}<MeasureButtons bind:measure />{/if}
					{@render legend(key)}
				</div>
			{/if}
		{/if}
	{/each}
</details>

<style>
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
</style>
