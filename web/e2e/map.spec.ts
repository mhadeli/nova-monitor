import { expect, test, type Page } from '@playwright/test';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const square = [
	[
		[-77.5, 38.8],
		[-77.3, 38.8],
		[-77.3, 39],
		[-77.5, 39],
		[-77.5, 38.8]
	]
];

function layer(age: number, features: { geometry: object; properties: object }[]) {
	return {
		type: 'FeatureCollection',
		source: { name: 'Test source', url: 'https://example.com/', license: 'Public domain' },
		updated_at: minutesAgo(age),
		stale_after_minutes: 20,
		features: features.map((f) => ({ type: 'Feature', ...f }))
	};
}

const alert = {
	geometry: { type: 'Polygon', coordinates: square },
	properties: {
		id: 'nws:1',
		title: 'Flood Warning',
		severity: 'severe',
		description: 'Streams continue\nto rise.',
		instruction: "Turn around, don't drown.",
		source_url: 'https://example.com/alert',
		observed_at: minutesAgo(30),
		expires_at: minutesAgo(-60),
		area_names: ['Loudoun County']
	}
};

const stream = {
	geometry: { type: 'Point', coordinates: [-77.4, 38.9] },
	properties: {
		id: 'usgs:1',
		name: 'Goose Creek near Leesburg, VA',
		area_name: 'Loudoun County',
		value: 12.3,
		unit: 'ft',
		observed_at: minutesAgo(10),
		source_url: 'https://example.com/gauge'
	}
};

/** Serve this data and nothing else: no basemap, no outside requests. */
async function open(page: Page, weather: object | null, streams: object | null) {
	await page.route(/\/data\/|protomaps/, (route) => {
		const url = route.request().url();
		const body = url.includes('weather.geojson')
			? weather
			: url.includes('streams.geojson')
				? streams
				: null;
		return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404 });
	});
	await page.goto('/');
}

test('shows alerts and streams, with details and sources', async ({ page }) => {
	await open(page, layer(3, [alert]), layer(3, [stream]));
	await expect(page.getByText('Updated 3 min ago')).toHaveCount(2);

	const row = page.getByRole('button', { name: /Flood Warning.*severe.*Loudoun County · until/i });
	await row.click();
	await expect(row).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByText("Turn around, don't drown.")).toBeVisible();
	await expect(page.getByText('Streams continue to rise.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Source record' })).toHaveAttribute(
		'href',
		alert.properties.source_url
	);

	await page.getByRole('button', { name: /Goose Creek/ }).click();
	await expect(page.getByText('Nearest area: Loudoun County')).toBeVisible();
	await expect(row).toHaveAttribute('aria-expanded', 'false');
});

test('clicking the map opens the matching row', async ({ page }) => {
	await open(page, layer(3, [alert]), layer(3, []));
	const row = page.getByRole('button', { name: /Flood Warning/ });
	await expect(page.locator('canvas')).toBeVisible();
	// choosing the row centers the map on the alert, so its middle is a known place to click
	await row.click();
	await page.waitForTimeout(2500);
	await row.click();
	await expect(row).toHaveAttribute('aria-expanded', 'false');
	await page.evaluate(() => scrollTo(0, 0));
	const phone = page.viewportSize()!.width < 760;
	const box = (await page.locator('canvas').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height * (phone ? 0.3 : 0.5));
	await expect(row).toHaveAttribute('aria-expanded', 'true');
});

test('says so when data is old, and hides alerts that have ended', async ({ page }) => {
	const ended = { ...alert, properties: { ...alert.properties, expires_at: minutesAgo(5) } };
	await open(page, layer(45, [ended]), layer(3, [stream]));
	await expect(page.getByText(/Not updated since/)).toBeVisible();
	await expect(page.getByText('No alerts were in effect at the last update.')).toBeVisible();
	await expect(page.getByText('Flood Warning')).toHaveCount(0);
});

test('one source failing does not hide the other', async ({ page }) => {
	await open(page, null, layer(3, [stream]));
	await expect(page.getByText("Couldn't load this. Trying again every minute.")).toBeVisible();
	await expect(page.getByRole('button', { name: /Goose Creek/ })).toBeVisible();
});
