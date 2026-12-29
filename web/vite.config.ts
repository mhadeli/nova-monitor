import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	build: {
		// These browsers know light-dark(). For older ones the build rewrites it in a way that ignores
		// the map's own dark color scheme.
		cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5']
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			adapter: adapter(),

			// GitHub Pages serves the site under /nova-monitor until it has its own domain
			paths: { base: (process.env.BASE_PATH ?? '') as '' | `/${string}` }
		})
	]
});
