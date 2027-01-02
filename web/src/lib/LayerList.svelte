<!-- The list over the map: switch layers on and off, and read their legends. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { ALL_CRIME, CRIMES, crimeShown, NO_CRIME_DATA, shades } from './crime.ts';
	import { BUILDS, MEASURES, PANELS, RESIDENTS, type Key, type Measure } from './layers.ts';
	import MeasureButtons from './MeasureButtons.svelte';

	let {
		shown = $bindable(),
		measure = $bindable(),
		level = $bindable(),
		roads = $bindable(),
		years,
		highlight,
		onhighlight,
		onswitch
	}: {
		/** which layers are switched on */
		shown: { [K in Key]?: boolean };
		measure: Measure;
		/** the step of the crime legend that stands out on the map */
		level: number | null;
		/** whether the base map has its roads */
		roads: boolean;
		/** the years the population is an average of, once it is loaded */
		years: string | undefined;
		/** the color that stands out on the map */
		highlight: string | null;
		onhighlight: (color: string) => void;
		/** a layer was switched on or off, and maybe what was highlighted in it */
		onswitch: (key: Key) => void;
	} = $props();

	const crime = $derived(crimeShown(highlight));

	let open = $state(false);
	onMount(() => {
		open = matchMedia('(min-width: 901px)').matches; // on phones it would cover the map
	});

	/** Another color of the same layer is chosen. */
	const faint = (color: string) =>
		highlight !== null && highlight !== color && highlight.split('-')[0] === color.split('-')[0];
</script>

{#snippet swatch(color: string, label: string, shape = '')}
	<li>
		<button
			class={[faint(color) && 'faint']}
			aria-pressed={highlight === color}
			onclick={() => onhighlight(color)}
		>
			<span class={['swatch', shape]} style:--color="var(--{color})"></span>{label}
		</button>
	</li>
{/snippet}

{#snippet crimes()}
	<p class="soft">Reports in 7 days. Select to highlight.</p>
	<ul class="ramp" style:--color="var(--{crime})">
		{#each shades(crime) as { label, opacity }, i (i)}
			<li>
				<button
					class={[level !== null && level !== i && 'faint']}
					style:--opacity={opacity}
					aria-pressed={level === i}
					aria-label="{label} reports"
					onclick={() => (level = level === i ? null : i)}>{label}</button
				>
			</li>
		{/each}
	</ul>
	<ul class="legend" aria-label="Show one type">
		<li>
			<button
				aria-pressed={crime === ALL_CRIME}
				onclick={() => crime !== ALL_CRIME && onhighlight(crime)}
			>
				<span class="swatch" style:--color="var(--{ALL_CRIME})"></span>All types
			</button>
		</li>
		{#each CRIMES as { color, types } (color)}{@render swatch(color, types.join(', '))}{/each}
	</ul>
	<p class="soft none"><span></span>{NO_CRIME_DATA}</p>
{/snippet}

<details class="layers" bind:open>
	<summary>Layers</summary>
	{#each PANELS as { key, title, on } (key)}
		{#if on !== undefined}
			<section>
				<label><input type="checkbox" bind:checked={shown[key]} onchange={() => onswitch(key)} />{title}</label>
				{#if shown[key]}
					{#if key === 'crime'}
						{@render crimes()}
					{:else if key === 'homes'}
						<MeasureButtons bind:measure />
						<ul class="legend" aria-label="Highlight one color">
							{#each MEASURES[measure].steps as { color, label } (color)}
								{@render swatch(color, label, 'step')}
							{/each}
						</ul>
					{:else if key === 'population'}
						{#if years}<p class="soft">Residents, average of {years}</p>{/if}
						<ul class="legend" aria-label="Highlight one color">
							{#each RESIDENTS as { color, label } (color)}
								{@render swatch(color, label, 'step')}
							{/each}
						</ul>
					{:else}
						<ul class="legend" aria-label="Highlight one sort">
							{#each BUILDS as { color, label } (color)}{@render swatch(color, label, 'ring')}{/each}
						</ul>
					{/if}
				{/if}
			</section>
		{/if}
	{/each}
	<section>
		<label><input type="checkbox" bind:checked={roads} />Roads</label>
	</section>
</details>

<style>
	.layers {
		position: absolute;
		top: var(--space-2);
		left: var(--space-2);
		z-index: 2; /* over the map, under its pop-up */
		width: 284px;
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

	section {
		padding: 6px 0;
		border-top: 1px solid var(--rule);
		font-size: var(--text-tiny);
	}

	summary + section {
		margin-top: 6px;
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 28px;
		font-size: var(--text-small);
		font-weight: 600;
		cursor: pointer;
	}

	input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}

	.ramp {
		display: flex;
		gap: 2px;
		margin: 0 -3px;
		padding: 2px 0 6px;
	}

	.ramp li {
		flex: 1;
	}

	.ramp button {
		width: 100%;
		padding: 3px;
		border: 0;
		border-radius: 5px;
		background: none;
		cursor: pointer;
	}

	.ramp button::before {
		content: '';
		display: block;
		height: 14px;
		margin-bottom: 1px;
		border: 1px solid var(--color);
		border-radius: 3px;
		background: color-mix(in srgb, var(--color) calc(var(--opacity) * 100%), transparent);
	}

	.ramp li:first-child button::before {
		border-color: color-mix(in srgb, var(--ink-soft) 40%, transparent);
	}

	.ramp button:hover,
	.ramp button[aria-pressed='true'] {
		background: var(--accent-wash);
	}

	.ramp button[aria-pressed='true'] {
		font-weight: 600;
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.none {
		display: flex;
		gap: 6px;
		padding: 6px 0 2px;
		line-height: 1.35;
	}

	.none span {
		flex: none;
		width: 22px;
		height: 14px;
		margin-top: 1px;
		border: 1px solid var(--rule);
		border-radius: 3px;
		background: repeating-linear-gradient(
			-45deg,
			color-mix(in srgb, var(--ink-soft) 50%, transparent) 0 1px,
			transparent 1px 5px
		);
	}

	.legend {
		display: grid;
		grid-template-columns: max-content 1fr;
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
