<script lang="ts">
	import { MEASURES, type Measure } from './layers.ts';

	let { measure = $bindable() }: { measure: Measure } = $props();
</script>

<div class="measures">
	{#each Object.entries(MEASURES) as [key, { label }] (key)}
		<button aria-pressed={measure === key} onclick={() => (measure = key as Measure)}>
			{label}
		</button>
	{/each}
</div>

<style>
	.measures {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		padding: var(--space-1) 0;
	}

	.measures button {
		padding: 2px var(--space-2);
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: none;
		font-size: var(--text-tiny);
		cursor: pointer;
	}

	.measures button[aria-pressed='true'] {
		border-color: var(--accent);
		background: var(--accent-wash);
		font-weight: 600;
	}
</style>
