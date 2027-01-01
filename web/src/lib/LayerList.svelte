<!-- The list over the map: switch layers on and off, and read their legends. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { CRIMES, NO_CRIME_DATA } from './crime.ts';
	import { BUILDS, MEASURES, PANELS, type Key, type Measure } from './layers.ts';
	import MeasureButtons from './MeasureButtons.svelte';

	let {
		shown = $bindable(),
		measure = $bindable(),
		highlight,
		onhighlight,
		onhide
	}: {
		/** which layers are switched on */
		shown: { [K in Key]?: boolean };
		measure: Measure;
		/** the color that stands out on the map */
		highlight: string | null;
		onhighlight: (color: string) => void;
		/** a layer was switched off, and maybe the highlighted color with it */
		onhide: () => void;
	} = $props();

	let open = $state(false);
	onMount(() => {
		open = matchMedia('(min-width: 901px)').matches; // on phones it would cover the map
	});
</script>

{#snippet swatch(color: string, label: string, shape = '')}
	<li>
		<button
			class={[highlight && highlight !== color && 'faint']}
			aria-pressed={highlight === color}
			onclick={() => onhighlight(color)}
		>
			<span class={['swatch', shape]} style:--color="var(--{color})"></span>{label}
		</button>
	</li>
{/snippet}

{#snippet legend(key: Key)}
	<ul class="legend">
		{#if key === 'crime'}
			{#each CRIMES as { color, types } (color)}{@render swatch(color, types.join(', '))}{/each}
		{:else if key === 'development'}
			{#each BUILDS as { color, label } (color)}{@render swatch(color, label, 'ring')}{/each}
		{:else}
			{#each MEASURES[measure].steps as { color, label } (color)}
				{@render swatch(color, label, 'step')}
			{/each}
		{/if}
	</ul>
	{#if key === 'crime'}
		<p class="soft">One dot per report, spread evenly over its ZIP code or town. They fade when you zoom in close, because the exact places aren't public. {NO_CRIME_DATA}</p>
	{/if}
{/snippet}

<details class="layers" bind:open>
	<summary>Layers</summary>
	<p class="hint soft">Select a color below to highlight it.</p>
	{#each PANELS as { key, title, on } (key)}
		{#if on !== undefined}
			<label><input type="checkbox" bind:checked={shown[key]} onchange={onhide} />{title}</label>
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
		width: 268px;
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

	.hint {
		font-size: var(--text-tiny);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0 2px;
		margin: 0 -6px;
	}

	.legend button {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 24px;
		padding: 0 6px;
		border: 0;
		border-radius: 4px;
		background: none;
		cursor: pointer;
	}

	.legend button:hover,
	.legend button[aria-pressed='true'] {
		background: var(--accent-wash);
	}

	.legend button[aria-pressed='true'] {
		font-weight: 600;
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.faint {
		opacity: 0.5;
	}

	.swatch {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--color);
	}

	.ring {
		border: 3px solid var(--color);
		background: none;
	}

	.step {
		width: 16px;
		border-radius: 2px;
		opacity: 0.5; /* as on the map */
	}
</style>
