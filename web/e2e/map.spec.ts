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
		rent_trend: [2400, 2500],
		listed_month: '2026-11-01',
		for_sale: 115,
		asking_price: 499720,
		days_on_market: 38
	}
};

const residents = {
	geometry: { type: 'Polygon', coordinates: square(0.05) },
	properties: {
		id: 'population:20175',
		name: '20175 Leesburg',
		years: '2020–2024',
		population: 34733,
		margin: 1500
	}
};

const project = {
	geometry: { type: 'Point', coordinates: [-77.4, 38.9] },
	properties: {
		id: 'fairfax_zoning:1',
		title: 'Fifty townhouses on Example Lane',
		kind: 'Rezoning',
		status: 'In review',
		place: '20171 Herndon',
		as_of: '2026-12-18',
		planned: null,
		built: null,
		source_url: 'https://example.com/case'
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
	geometry: { type: 'Polygon', coordinates: square(0.05) },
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
		],
		center: [-77.4, 38.9]
	}
};

/** Serve this data and nothing else: no base map, no outside requests. Federal offices are `current`. */
async function open(page: Page, files: Record<string, object>) {
	await page.route(/\/data\/|protomaps|opm\.gov/, (route) => {
		const name = route.request().url().match(/(\w+)\.(geo)?json/)?.[1] ?? '';
		return files[name] ? route.fulfill({ json: files[name] }) : route.fulfill({ status: 404 });
	});
	await page.goto('/');
}

const layerBox = (page: Page, name: string) => page.getByRole('checkbox', { name });
/** On phones the layer list starts closed, because it covers the map. */
const toggleLayers = async (page: Page) => {
	if (page.viewportSize()!.width <= 900) await page.getByText('Layers', { exact: true }).click();
};
const popup = (page: Page) => page.locator('.maplibregl-popup');

const choose = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();

test('every source has a panel, and choosing a line shows it on the map', async ({ page }) => {
	await open(page, { crime: layer(3, [crime]), homes: layer(3, [home]) });
	await expect(page.getByRole('region', { name: 'Homes' })).toBeVisible();
	await expect(page.getByText(/^3 reports in 7 days/)).toBeVisible();

	await toggleLayers(page);
	await expect(layerBox(page, 'Crime reports')).toBeChecked();
	await expect(layerBox(page, 'Homes')).not.toBeChecked();
	await expect(layerBox(page, 'Roads')).toBeChecked();
	await choose(page, /20175 Leesburg/);
	await expect(popup(page)).toContainText('Typical home value');
	await expect(layerBox(page, 'Homes')).toBeChecked();
	await expect(layerBox(page, 'Crime reports')).toBeChecked(); // both can be on

	await layerBox(page, 'Homes').focus(); // by keyboard, because on phones the pop-up is over it
	await page.keyboard.press('Space');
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
	await open(page, { development: layer(3, [project]), homes: layer(3, [home]) });
	await toggleLayers(page);
	await layerBox(page, 'Homes').check();
	await toggleLayers(page);
	await choose(page, /Fifty townhouses/); // brings the ring, inside the home area, into view
	await expect(popup(page).getByRole('link', { name: 'Open the case' })).toBeVisible();
	await page.waitForTimeout(800); // the map slides to fit the pop-up
	// the pop-up points at the ring, so just under its tip is a known place to click
	const box = (await popup(page).boundingBox())!;
	await popup(page).getByRole('button', { name: 'Close popup' }).click();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height);

	await expect(popup(page)).toContainText('1 of 2 here');
	await expect(popup(page)).toContainText('In review');
	await popup(page).getByRole('button', { name: 'Next' }).click();
	await expect(popup(page)).toContainText('Typical home value');
});

test('says so when data is old', async ({ page }) => {
	await open(page, { news: layer(45, [story]), homes: layer(3, [home]) });
	await expect(page.getByText(/Not updated since/)).toBeVisible();
	await expect(page.getByText('5 of 6 sources out of date')).toBeVisible(); // four have no file
});

test('one source failing does not hide the other', async ({ page }) => {
	await open(page, { news: layer(3, [story]) });
	const homes = page.getByRole('region', { name: 'Homes' });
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

test('home values switch to rents, then to homes for sale', async ({ page }) => {
	await open(page, { homes: layer(3, [home]) });
	const homes = page.getByRole('region', { name: 'Homes' });
	await expect(homes).toContainText('$700,000');
	await homes.getByRole('button', { name: 'Rents' }).click();
	await expect(homes).toContainText('$2,500');
	await expect(homes).toContainText('Rents, November 2026');
	await homes.getByRole('button', { name: 'For sale' }).click();
	await expect(homes).toContainText('115 homes');
	await expect(homes).toContainText('Asking $499,720');
});

test('population says its years, and takes turns with homes', async ({ page }) => {
	await open(page, {
		crime: layer(3, [crime]),
		homes: layer(3, [home]),
		population: layer(3, [residents])
	});
	await toggleLayers(page);
	await layerBox(page, 'Homes').check();
	await layerBox(page, 'Population').check();
	await expect(layerBox(page, 'Homes')).not.toBeChecked();
	await expect(layerBox(page, 'Crime reports')).toBeChecked(); // as numbers on top
	const list = page.locator('.layers');
	await expect(list).toContainText('Residents, average of 2020–2024');
	const color = list.getByRole('button', { name: '30,000–39,999' });
	await color.click();
	await expect(color).toHaveAttribute('aria-pressed', 'true');

	await choose(page, /20175 Leesburg.*\$700,000/); // in the panel, which turns its layer on
	await expect(layerBox(page, 'Homes')).toBeChecked();
	await expect(layerBox(page, 'Population')).not.toBeChecked();
	await expect(list.locator('.faint')).toHaveCount(0); // nothing of the hidden layer stays highlighted

	await choose(page, /20175 Leesburg.*34,733 people/);
	await expect(popup(page)).toContainText('Average of 2020–2024');
	await expect(popup(page)).toContainText('give or take 1,500');
	await expect(layerBox(page, 'Homes')).not.toBeChecked();
});

test('choosing a type of crime shows only that, and choosing it again undoes it', async ({ page }) => {
	await open(page, { crime: layer(3, [crime]) });
	const map = page.getByRole('region', { name: 'Map of Northern Virginia' });
	const look = async () => {
		await page.waitForTimeout(800); // colors fade in
		return (await map.screenshot()).toString('base64');
	};
	const normal = await look();
	const theft = page.getByRole('region', { name: 'Crime reports' }).getByRole('button', { name: 'Theft' });
	await theft.click();
	await expect(theft).toHaveAttribute('aria-pressed', 'true');
	const theftOnly = await look();
	expect(theftOnly).not.toBe(normal);

	await toggleLayers(page);
	const legend = (name: string) => page.locator('.layers').getByRole('button', { name, exact: true });
	await expect(legend('Theft')).toHaveAttribute('aria-pressed', 'true'); // the two go together
	// one type has smaller steps, and each can be highlighted
	const step = (name: string) => page.getByRole('button', { name: `${name} reports`, exact: true });
	await step('0').click();
	await expect(step('0')).toHaveAttribute('aria-pressed', 'true');
	await step('10+').click();
	await expect(step('0')).toHaveAttribute('aria-pressed', 'false');
	await legend('Theft').click();
	await expect(theft).toHaveAttribute('aria-pressed', 'false');
	await expect(legend('All types')).toHaveAttribute('aria-pressed', 'true');
	await expect(step('20+')).toHaveAttribute('aria-pressed', 'false'); // the steps changed, so none is chosen

	const all = await look();
	await step('1–4').click();
	expect(await look()).not.toBe(all);
});

test('the mouse shows the name and number of an area', async ({ page, hasTouch }) => {
	test.skip(hasTouch, 'needs a mouse');
	await open(page, { crime: layer(3, [crime]) });
	await choose(page, /22152 Springfield/); // the pop-up points at the middle of the area
	await page.waitForTimeout(800); // the map slides to fit the pop-up
	const box = (await popup(page).boundingBox())!;
	await popup(page).getByRole('button', { name: 'Close popup' }).click();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height + 10);
	await expect(page.locator('main .map .hint')).toHaveText('22152 Springfield 3 reports');
	await page.mouse.move(5, 5);
	await expect(page.locator('main .map .hint')).toHaveCount(0);
});

test('the page says if federal offices are open, and nothing when it cannot know', async ({ page }) => {
	await open(page, { operatingstatus: { StatusSummary: 'Closed', AppliesTo: 'January 4, 2027' } });
	await expect(page.getByText('Federal offices: Closed, January 4')).toBeVisible();
	await page.unrouteAll();
	await open(page, {});
	await expect(page.getByText(/sources out of date/)).toBeVisible();
	await expect(page.getByText('Federal offices')).toHaveCount(0);
});

test('the theme switch wins over the system setting, is remembered, and includes the map', async ({
	page
}) => {
	await open(page, {});
	const theme = page.getByRole('switch', { name: 'Dark mode' });
	const background = (selector: string) =>
		page.locator(selector).first().evaluate((element) => getComputedStyle(element).backgroundColor);
	const light = await background('header');
	await theme.click();
	await expect(theme).toBeChecked();
	const dark = await background('header');
	expect(dark).not.toBe(light);
	expect(await background('main .map')).toBe(dark);

	await page.reload();
	await expect(theme).toBeChecked();
	expect(await background('header')).toBe(dark);

	await page.emulateMedia({ colorScheme: 'dark' });
	await theme.click();
	expect(await background('header')).toBe(light);
});

test('the theme switch can be swiped on a phone', async ({ page, hasTouch }) => {
	test.skip(!hasTouch, 'needs a touch screen');
	await open(page, {});
	const theme = page.getByRole('switch', { name: 'Dark mode' });
	const box = (await theme.boundingBox())!;
	const cdp = await page.context().newCDPSession(page);
	const swipe = async (from: number, to: number) => {
		const point = (x: number) => [{ x: box.x + x, y: box.y + box.height / 2 }];
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from) });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(to) });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	};
	await swipe(12, 48);
	await expect(theme).toBeChecked();
	await swipe(12, 48); // it is already on that side
	await expect(theme).toBeChecked();
	await swipe(48, 12);
	await expect(theme).not.toBeChecked();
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
	await page.getByRole('button', { name: 'Hide news and data' }).click();
	await expect(sidebar).toBeHidden();
	const tab = page.getByRole('button', { name: 'Show News & data' });
	await expect(tab).toContainText('News & data'); // a visible sign that there is more
	await tab.click();
	expect(await size()).toBe(before);

	await drag(width - 20);
	await expect(sidebar).toBeHidden();
	await drag(width - 500);
	await expect(sidebar).toBeVisible();
});
