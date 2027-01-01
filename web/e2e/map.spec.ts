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
	await page.route(/\/data\/|protomaps/, (route) => {
		const name = route.request().url().match(/(\w+)\.geojson/)?.[1] ?? '';
		return files[name] ? route.fulfill({ json: files[name] }) : route.fulfill({ status: 404 });
	});
	await page.goto('/');
}

const checkbox = (page: Page, name: string) => page.getByRole('checkbox', { name });
const popup = (page: Page) => page.locator('.maplibregl-popup');

const choose = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();

test('every source has a panel, and choosing a line shows it on the map', async ({ page }) => {
	await open(page, { crime: layer(3, [crime]), homes: layer(3, [home]) });
	await expect(page.getByRole('region', { name: 'Home values and rents' })).toBeVisible();
	// the map is dark even when the page is light, so their text colors differ
	const ink = (selector: string) =>
		page.locator(selector).evaluate((element) => getComputedStyle(element).color);
	expect(await ink('.layers')).not.toBe(await ink('h1'));
	await expect(page.getByText(/^3 reports in 7 days/)).toBeVisible();

	if (page.viewportSize()!.width <= 900) await page.getByText('Layers', { exact: true }).click();
	await checkbox(page, 'Crime reports').uncheck();
	await choose(page, /22152 Springfield/);
	await expect(popup(page)).toContainText('3 reports');
	await expect(checkbox(page, 'Crime reports')).toBeChecked();

	await checkbox(page, 'Crime reports').uncheck();
	await expect(popup(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: /22152 Springfield/ })).toBeVisible();
});

test('a pop-up shows details and the source, fully on screen', async ({ page }) => {
	await open(page, { crime: layer(3, [crime]) });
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
	const inside = { ...crime, geometry: { type: 'Point', coordinates: [-77.4, 38.9] } };
	await open(page, { crime: layer(3, [inside]), homes: layer(3, [home]) });
	await choose(page, /22152 Springfield/); // brings the dots, inside the home area, into view
	await expect(popup(page)).toBeVisible();
	await page.waitForTimeout(800); // the map slides to fit the pop-up
	// the pop-up points at the dots, so just under its tip is a known place to click
	const box = (await popup(page).boundingBox())!;
	await popup(page).getByRole('button', { name: 'Close popup' }).click();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height);

	await expect(popup(page)).toContainText('1 of 2 here');
	await expect(popup(page)).toContainText('22152 Springfield');
	await popup(page).getByRole('button', { name: 'Next' }).click();
	await expect(popup(page)).toContainText('Typical home value');
});

test('says so when data is old', async ({ page }) => {
	await open(page, { news: layer(45, [story]), homes: layer(3, [home]) });
	await expect(page.getByText(/Not updated since/)).toBeVisible();
	await expect(page.getByText('3 of 4 sources out of date')).toBeVisible(); // two have no file
});

test('one source failing does not hide the other', async ({ page }) => {
	await open(page, { news: layer(3, [story]) });
	const homes = page.getByRole('region', { name: 'Home values and rents' });
	await expect(homes).toContainText("Couldn't load this. Trying again every 5 minutes.");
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

test('the theme button wins over the system setting and is remembered', async ({ page }) => {
	await open(page, {});
	const background = () =>
		page.locator('header').first().evaluate((element) => getComputedStyle(element).backgroundColor);
	const light = await background();
	await page.getByRole('button', { name: 'Dark mode' }).click();
	const dark = await background();
	expect(dark).not.toBe(light);

	await page.reload();
	await expect(page.getByRole('button', { name: 'Light mode' })).toBeVisible();
	expect(await background()).toBe(dark);

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.getByRole('button', { name: 'Light mode' }).click();
	expect(await background()).toBe(light);
});

test('the sidebar can be resized up to half the window, closed and opened again', async ({ page }) => {
	await open(page, {});
	const { width, height } = page.viewportSize()!;
	const sidebar = page.locator('#sidebar');
	const divider = page.getByRole('separator', { name: 'Resize the sidebar' });
	if (width <= 900) {
		await expect(divider).toBeHidden(); // there the panels are under the map, not beside it
		return;
	}
	const size = async () => (await sidebar.boundingBox())!.width;
	const drag = async (x: number) => {
		const box = (await divider.boundingBox())!;
		await page.mouse.move(box.x + box.width / 2, height / 2);
		await page.mouse.down();
		await page.mouse.move(x, height / 2, { steps: 5 });
		await page.mouse.up();
	};

	await drag(100);
	expect(await size()).toBe(width / 2);
	await drag(width - 400);
	expect(Math.round(await size())).toBe(400);
	await divider.press('ArrowLeft');
	expect(await size()).toBeGreaterThan(400);

	const before = await size();
	await page.getByRole('button', { name: 'Hide sidebar' }).click();
	await expect(sidebar).toBeHidden();
	await page.getByRole('button', { name: 'Show sidebar' }).click();
	expect(await size()).toBe(before);

	await drag(width - 20);
	await expect(sidebar).toBeHidden();
	await drag(width - 500);
	await expect(sidebar).toBeVisible();
});
