<!-- Light on the left, dark on the right. Tap it, or swipe the knob across as on a phone. -->
<script lang="ts">
	let { dark, onswitch }: { dark: boolean; onswitch: () => void } = $props();

	let from = 0;

	function swipe(event: TouchEvent) {
		const moved = event.changedTouches[0].clientX - from;
		if (Math.abs(moved) < 8) return; // a tap, which arrives as a click
		event.preventDefault(); // no click after a swipe, or it would switch back
		if (moved > 0 !== dark) onswitch();
	}
</script>

<button
	role="switch"
	aria-checked={dark}
	aria-label="Dark mode"
	title={dark ? 'Switch to light' : 'Switch to dark'}
	onclick={onswitch}
	ontouchstart={(event) => (from = event.touches[0].clientX)}
	ontouchend={swipe}
>
	<span class="knob"></span>
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<circle cx="12" cy="12" r="4.5" />
		<path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" />
	</svg>
	<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></svg>
</button>

<style>
	button {
		position: relative;
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		width: 60px;
		height: 32px;
		padding: 0 8px;
		border: 1px solid light-dark(#8b979d, #5a84a0);
		border-radius: 16px;
		background: light-dark(#dfe3e4, #2c5268);
		cursor: pointer;
		touch-action: pan-y; /* sideways is ours */
		transition: background 0.25s;
	}

	.knob {
		position: absolute;
		left: 2px;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
		transition: translate 0.25s cubic-bezier(0.3, 1.3, 0.6, 1);
	}

	[aria-checked='true'] .knob {
		translate: 28px;
	}

	svg {
		position: relative; /* over the knob */
		width: 14px;
		height: 14px;
		fill: none;
		stroke: light-dark(#5a6266, #c9dbe6);
		stroke-width: 2.25;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* the one under the knob, which is white in both themes */
	[aria-checked='false'] svg:nth-of-type(1) {
		stroke: #b45f00;
	}

	[aria-checked='true'] svg:nth-of-type(2) {
		stroke: #23475b;
	}

	@media (prefers-reduced-motion: reduce) {
		button,
		.knob {
			transition: none;
		}
	}
</style>
