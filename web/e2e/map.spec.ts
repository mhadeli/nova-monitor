import { expect, test, type Page } from '@playwright/test';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const square = (size: number) => [
	[
		[-77.4 - size, 38.9 - size],
		[-77.4 + size, 38.9 - size],
		[-77.4 + size, 38.9 + size],
		[-77.4 - size, 38.9 + size],
		[-77.4 - size, 38.9 - size]
	]
];

type Item = { geometry: object; properties: object };

function layer(age: number, features: Item[]) {
	return {
		type: 'FeatureCollection',
		sources: { test: { name: 'Test source', url: 'https://example.com/', license: 'Public domain' } },
		updated_at: minutesAgo(age),
		stale_after_minutes: 20,
		features: features.map((f) => ({ type: 'Feature', ...f }))
	};
}

const alert = {
	geometry: { type: 'Polygon', coordinates: square(0.1) },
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

const creek = {
	geometry: { type: 'Point', coordinates: [-77.4, 38.9] },
	properties: {
		id: 'usgs:1',
		name: 'Example Creek',
		area_name: 'Loudoun County',
		value: 5.5,
		unit: 'ft',
		observed_at: minutesAgo(10),
		trend: [4, 5.5],
		trend_from: minutesAgo(120),
		source_url: 'https://example.com/creek'
	}
};

const home = {
	geometry: { type: 'Polygon', coordinates: square(0.05) },
	properties: {
		id: 'homes:20175',
		name: '20175 Leesburg',
		month: '2026-11-30',
		home_value: 700000,
		home_value_change: 2,
		trend: [690000, 700000],
		rent: 2500,
		rent_change: 3,
		rent_trend: [2400, 2500]
	}
};

const story = {
	geometry: { type: 'Polygon', coordinates: square(0.05) },
	properties: {
		id: 'gdelt:1',
		title: 'Bridge reopens in Leesburg',
		outlet: 'Example News',
		source_url: 'https://example.com/story',
		observed_at: minutesAgo(120),
		place: 'Leesburg'
	}
};

const crime = {
	geometry: { type: 'Point', coordinates: [-77.3, 38.8] },
	properties: {
		id: 'crime:test:22152',
		source: 'test',
		name: '22152 Springfield',
		first_day: '2026-12-21',
		last_day: '2026-12-27',
		reports: 3,
		by_type: [
			['Theft', 2],
			['Vandalism', 1]
		]
	}
};

/** Serve this data and nothing else: no base map, no outside requests. */
async function open(page: Page, files: Record<string, object>) {
	await page.route(/\/data\/|protomaps|noaa\.gov|weather\.gov/, (route) => {
		const name = route.request().url().match(/(\w+)(?:\.geojson|\?)/)?.[1] ?? '';
		return files[name] ? route.fulfill({ json: files[name] }) : route.fulfill({ status: 404 });
	});
	await page.goto('/');
}

const checkbox = (page: Page, name: string) => page.getByRole('checkbox', { name });
const popup = (page: Page) => page.locator('.maplibregl-popup');

const choose = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();

test('every source has a panel, and choosing a line shows it on the map', async ({ page }) => {
	await open(page, {
		weather: layer(3, [alert]),
		streams: layer(3, [creek]),
		crime: layer(3, [crime])
	});
	await expect(page.getByText('1 in effect')).toBeVisible();
	// the map is dark even when the page is light, so their text colors differ
	const ink = (selector: string) =>
		page.locator(selector).evaluate((element) => getComputedStyle(element).color);
	expect(await ink('.layers')).not.toBe(await ink('h1'));
	await expect(page.getByText(/^3 reports in 7 days/)).toBeVisible();

	if (page.viewportSize()!.width <= 900) await page.getByText('Layers', { exact: true }).click();
	await expect(checkbox(page, 'Creek and river levels')).not.toBeChecked();
	await choose(page, /Example Creek/);
	await expect(popup(page)).toContainText('Up 1.50 ft');
	await expect(checkbox(page, 'Creek and river levels')).toBeChecked();

	await checkbox(page, 'Creek and river levels').uncheck();
	await expect(popup(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: /Example Creek/ })).toBeVisible();
});

test('a pop-up shows details and the source, fully on screen', async ({ page }) => {
	await open(page, { weather: layer(3, [alert]), crime: layer(3, [crime]) });
	await choose(page, /22152 Springfield.*3 reports/);
	await expect(popup(page).getByRole('row', { name: 'Vandalism 1' })).toBeVisible();
	await expect(popup(page).getByRole('link', { name: 'Test source' })).toHaveAttribute(
		'href',
		'https://example.com/'
	);

	await page.waitForTimeout(800); // the map slides to fit the pop-up
	const box = (await popup(page).boundingBox())!;
	const map = (await page.getByRole('region', { name: 'Map of Northern Virginia' }).boundingBox())!;
	expect(box.x).toBeGreaterThanOrEqual(map.x);
	expect(box.y).toBeGreaterThanOrEqual(map.y);
	expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width);
	expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height);
	await popup(page).getByRole('button', { name: 'Close popup' }).click(); // fails if covered
	await expect(popup(page)).toHaveCount(0);
});

test('clicking the map lists everything at that spot', async ({ page }) => {
	await open(page, { weather: layer(3, [alert]), streams: layer(3, [creek]) });
	await choose(page, /Example Creek/); // brings the creek, inside the alert, into view
	await expect(popup(page)).toBeVisible();
	await page.waitForTimeout(800); // the map slides to fit the pop-up
	// the pop-up points at the creek, so just under its tip is a known place to click
	const box = (await popup(page).boundingBox())!;
	await popup(page).getByRole('button', { name: 'Close popup' }).click();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height);

	await expect(popup(page)).toContainText('1 of 2 here');
	await expect(popup(page)).toContainText('Example Creek');
	await popup(page).getByRole('button', { name: 'Next' }).click();
	await expect(popup(page)).toContainText("Turn around, don't drown.");
	await expect(popup(page).getByRole('link', { name: 'Test source record' })).toHaveAttribute(
		'href',
		alert.properties.source_url
	);
});

test('says so when data is old, and hides alerts that have ended', async ({ page }) => {
	const ended = { ...alert, properties: { ...alert.properties, expires_at: minutesAgo(5) } };
	await open(page, { weather: layer(45, [ended]), news: layer(3, [story]) });
	await expect(page.getByText(/Not updated since/)).toBeVisible();
	await expect(page.getByText('5 of 6 sources out of date')).toBeVisible(); // four have no file
	await expect(page.getByText('None were in effect at the last update')).toBeVisible();
});

test('alerts come straight from the weather service when it answers', async ({ page }) => {
	const { geometry, properties: p } = alert;
	const live = {
		id: '2',
		'@id': p.source_url,
		event: 'Flash Flood Warning',
		severity: 'Severe',
		messageType: 'Alert',
		sent: p.observed_at,
		ends: p.expires_at,
		geocode: { SAME: ['051107'] }
	};
	await open(page, {
		active: { features: [{ geometry, properties: live }] },
		areas: { features: [{ geometry, properties: { GEOID: '51107', NAME: 'Loudoun County' } }] },
		weather: layer(45, [alert])
	});
	const weather = page.getByRole('region', { name: 'Weather and floods' });
	await expect(weather).toContainText('Flash Flood Warning');
	await expect(weather).toContainText('Just now');
	await expect(weather).toContainText('1 in effect'); // not the hourly copy too
});

test('one source failing does not hide the other', async ({ page }) => {
	await open(page, { news: layer(3, [story]) });
	const weather = page.getByRole('region', { name: 'Weather and floods' });
	await expect(weather).toContainText("Couldn't load this. Trying again every 5 minutes.");
	await expect(page.getByText('1 headline from the last 7 days')).toBeVisible();
});

test('choosing a headline shows its place on the map, and a small link opens the source', async ({
	page
}) => {
	await open(page, { news: layer(3, [story]) });
	const link = page.getByRole('link', { name: 'Source: Example News, Bridge reopens in Leesburg' });
	await expect(link).toHaveAttribute('href', story.properties.source_url);

	await choose(page, /Bridge reopens in Leesburg.*Example News · 2 hours ago/);
	await expect(popup(page)).toContainText('Outlined: Leesburg');
	await expect(popup(page).getByRole('link', { name: 'Read it at Example News' })).toHaveAttribute(
		'href',
		story.properties.source_url
	);
});

test('home values switch to rents', async ({ page }) => {
	await open(page, { homes: layer(3, [home]) });
	const homes = page.getByRole('region', { name: 'Home values and rents' });
	await expect(homes).toContainText('$700,000');
	await homes.getByRole('button', { name: 'Rents' }).click();
	await expect(homes).toContainText('$2,500');
	await expect(homes).toContainText('Rents, November 2026');
});
