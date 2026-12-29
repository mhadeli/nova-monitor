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
		source: { name: 'Test source', url: 'https://example.com/', license: 'Public domain' },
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

const school = {
	geometry: { type: 'Point', coordinates: [-77.4, 38.9] },
	properties: {
		id: 'schools:1',
		name: 'Example High',
		division: 'Loudoun County Public Schools',
		address: '1 Main St, Leesburg 20175',
		grades: '9 to 12',
		students: 1500,
		year: 2026,
		reading: 90,
		reading_target: 83,
		math: 70,
		math_target: 79,
		absent: 12,
		absent_target: 10,
		targets_met: 1,
		source_url: 'https://example.com/school'
	}
};

const crime = {
	geometry: { type: 'Point', coordinates: [-77.3, 38.8] },
	properties: {
		id: 'crime:22152',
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
		const name = route.request().url().match(/live\/(\w+)\.geojson/)?.[1] ?? '';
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
		schools: layer(3, [school]),
		crime: layer(3, [crime])
	});
	await expect(page.getByText('1 in effect')).toBeVisible();
	await expect(page.getByText('1 public schools, 2025–26 results')).toBeVisible();
	await expect(page.getByText('3 reports in Fairfax County, Dec 21 to Dec 27')).toBeVisible();

	if (page.viewportSize()!.width <= 900) await page.getByText('Layers', { exact: true }).click();
	await expect(checkbox(page, 'Crime reports')).not.toBeChecked();
	await choose(page, /22152 Springfield/);
	await expect(popup(page)).toContainText('Vandalism');
	await expect(checkbox(page, 'Crime reports')).toBeChecked();

	await checkbox(page, 'Crime reports').uncheck();
	await expect(popup(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: /22152 Springfield/ })).toBeVisible();
});

test('a pop-up shows details and the source, fully on screen', async ({ page }) => {
	await open(page, { weather: layer(3, [alert]), schools: layer(3, [school]) });
	await choose(page, /Example High.*Meets one/);
	await expect(popup(page).getByRole('row', { name: 'Pass math 70% 79%' })).toBeVisible();
	await expect(popup(page).getByRole('link', { name: 'State school profile' })).toHaveAttribute(
		'href',
		school.properties.source_url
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
	await open(page, { weather: layer(3, [alert]), schools: layer(3, [school]) });
	await choose(page, /Example High/); // brings the school, inside the alert, into view
	await expect(popup(page)).toBeVisible();
	await page.waitForTimeout(800); // the map slides to fit the pop-up
	// the pop-up points at the school, so just under its tip is a known place to click
	const box = (await popup(page).boundingBox())!;
	await popup(page).getByRole('button', { name: 'Close popup' }).click();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height);

	await expect(popup(page)).toContainText('1 of 2 here');
	await expect(popup(page)).toContainText('Example High');
	await popup(page).getByRole('button', { name: 'Next' }).click();
	await expect(popup(page)).toContainText("Turn around, don't drown.");
	await expect(popup(page).getByRole('link', { name: 'Test source record' })).toHaveAttribute(
		'href',
		alert.properties.source_url
	);
});

test('says so when data is old, and hides alerts that have ended', async ({ page }) => {
	const ended = { ...alert, properties: { ...alert.properties, expires_at: minutesAgo(5) } };
	await open(page, { weather: layer(45, [ended]), schools: layer(3, [school]) });
	await expect(page.getByText(/Not updated since/)).toBeVisible();
	await expect(page.getByText('4 of 5 sources out of date')).toBeVisible(); // three have no file
	await expect(page.getByText('None were in effect at the last update')).toBeVisible();
});

test('one source failing does not hide the other', async ({ page }) => {
	await open(page, { schools: layer(3, [school]) });
	const weather = page.getByRole('region', { name: 'Weather and flood alerts' });
	await expect(weather).toContainText("Couldn't load this. Trying again every minute.");
	await expect(page.getByText('1 public schools, 2025–26 results')).toBeVisible();
});
