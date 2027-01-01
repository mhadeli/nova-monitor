<!-- The list over the map: switch layers on and off, and read their legends. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { ALL_CRIME, CRIMES, crimeShown, NO_CRIME_DATA, shades } from './crime.ts';
	import { AREAS, BUILDS, MEASURES, type Key, type Measure } from './layers.ts';
	import MeasureButtons from './MeasureButtons.svelte';

	let {
		shown = $bindable(),
		measure = $bindable(),
		highlight,
		onhighlight,
		oncolorby
	}: {
		/** which layers are switched on */
		shown: { [K in Key]?: boolean };
		measure: Measure;
		/** the color that stands out on the map */
		highlight: string | null;
		onhighlight: (color: string) => void;
		oncolorby: (area: Key | null) => void;
	} = $props();

	const TABS: { key: Key | null; label: string }[] = [
		{ key: 'crime', label: 'Crime' },
		{ key: 'homes', label: 'Homes' },
		{ key: null, label: 'Nothing' }
	];
	const area = $derived(AREAS.find((key) => shown[key]) ?? null);
	const crime = $derived(crimeShown(highlight));

	let open = $state(false);
	onMount(() => {
		open = matchMedia('(min-width: 901px)').matches; // on phones it would cover the map
	});

	/** Its color can't stay highlighted once it is gone. */
	function uncheck() {
		if (highlight?.startsWith('build-')) onhighlight(highlight);
	}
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

<details class="layers" bind:open>
	<summary>Layers</summary>

	<fieldset>
		<legend class="soft">Color the map by</legend>
		<div class="tabs" style:--on={TABS.findIndex(({ key }) => key === area)}>
			{#each TABS as { key, label } (label)}
				<label>
					<input type="radio" name="area" checked={key === area} onchange={() => oncolorby(key)} />
					{label}
				</label>
			{/each}
		</div>
	</fieldset>

	{#if area === 'crime'}
		<p class="title">Reports in 7 days</p>
		<ul class="ramp" style:--color="var(--{crime})">
			<li>0</li>
			{#each shades(crime) as { label, opacity } (label)}
				<li style:--opacity={opacity}>{label}</li>
			{/each}
		</ul>
		<p class="soft none"><span></span>{NO_CRIME_DATA}</p>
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
	{:else if area === 'homes'}
		<MeasureButtons bind:measure />
		<ul class="legend" aria-label="Highlight one color">
			{#each MEASURES[measure].steps as { color, label } (color)}
				{@render swatch(color, label, 'step')}
			{/each}
		</ul>
	{/if}

	<label class="extra">
		<input type="checkbox" bind:checked={shown.development} onchange={uncheck} />New development
	</label>
	{#if shown.development}
		<ul class="legend" aria-label="Highlight one sort">
			{#each BUILDS as { color, label } (color)}{@render swatch(color, label, 'ring')}{/each}
		</ul>
	{/if}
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

	fieldset {
		margin: var(--space-2) 0 12px;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0 0 var(--space-1);
		font-size: var(--text-tiny);
	}

	/* One choice out of three: a knob slides under the chosen one, like the theme switch. */
	.tabs {
		position: relative;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		padding: 2px;
		border-radius: 9px;
		background: var(--ground);
	}

	.tabs::before {
		content: '';
		position: absolute;
		inset: 2px auto 2px 2px;
		width: calc((100% - 4px) / 3);
		border-radius: 7px;
		background: light-dark(#fff, #3a4449);
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
		translate: calc(100% * var(--on));
		transition: translate 0.25s cubic-bezier(0.3, 1.2, 0.6, 1);
	}

	.tabs label {
		position: relative; /* over the knob */
		display: grid;
		place-items: center;
		min-height: 28px;
		border-radius: 7px;
		cursor: pointer;
	}

	.tabs label:has(:checked) {
		font-weight: 600;
	}

	.tabs label:has(:focus-visible) {
		outline: 2px solid var(--accent);
	}

	/* the whole tab is the button */
	.tabs input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.title {
		font-weight: 600;
	}

	.ramp {
		display: flex;
		gap: 2px;
		padding: 6px 0 var(--space-2);
		font-size: var(--text-tiny);
	}

	.ramp li {
		flex: 1;
		text-align: center;
	}

	.ramp li::before {
		content: '';
		display: block;
		height: 14px;
		margin-bottom: 2px;
		border: 1px solid var(--color);
		border-radius: 3px;
		background: color-mix(in srgb, var(--color) calc(var(--opacity) * 100%), transparent);
	}

	.ramp li:first-child::before {
		border-color: var(--rule);
		background: none;
	}

	.none {
		display: flex;
		gap: 6px;
		padding-bottom: var(--space-2);
		font-size: var(--text-tiny);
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

	.extra {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 32px;
		margin-top: var(--space-2);
		border-top: 1px solid var(--rule);
		cursor: pointer;
	}

	.extra input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0 2px;
		margin: 0 -6px;
		font-size: var(--text-tiny);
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

	@media (prefers-reduced-motion: reduce) {
		.tabs::before {
			transition: none;
		}
	}
</style>
