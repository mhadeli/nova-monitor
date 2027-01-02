/** What the panels say about a layer and the items in it. */

import { ALL_CRIME, count, CRIMES, crimeShown, NO_CRIME_DATA, totals } from './crime.ts';
import { ago, clock, day, dollars, MINUTE, month, number, plural, yearly } from './format.ts';
import { MEASURES, type Home, type Item, type Key, type Layer, type Measure, type Residents } from './layers.ts';

/** How old a layer is, and whether that is too old. */
export function age(layer: Layer, now: Date): { stale: boolean; label: string } {
	const minutes = Math.floor((now.getTime() - Date.parse(layer.updated_at)) / MINUTE);
	return minutes >= layer.stale_after_minutes
		? { stale: true, label: `Not updated since ${clock(layer.updated_at, now)}` }
		: { stale: false, label: ago(layer.updated_at, now) };
}

/** What a layer holds, in one line. */
export function summary(key: Key, layer: Layer, measure: Measure): string {
	const items = layer.features.length;
	const first = layer.features[0]?.properties;
	if (!first) return 'Nothing reported';
	if (key === 'crime') {
		const reports = totals(layer as Layer<'crime'>).reduce((sum, [, n]) => sum + n, 0);
		return `${plural(reports, 'report')} in 7 days. Each county counts in its own way, so don't compare them. ${NO_CRIME_DATA}`;
	}
	if (key === 'news') return `${plural(items, 'headline')} from the last 7 days`;
	if (key === 'official') return `${plural(items, 'announcement')} from the last 14 days`;
	if (key === 'development') {
		return `${plural(items, 'project')}: larger zoning cases in Fairfax County from the last year, and data centers planned in Loudoun County`;
	}
	if (key === 'population') {
		return `Residents by ZIP code, average of ${(first as Residents).years}. The Census Bureau updates this once a year.`;
	}
	return `${MEASURES[measure].label}, ${month((first as Home)[MEASURES[measure].month]!)}`;
}

/** One item as a line in its panel. */
export interface Row {
	name: string;
	note: string;
	value: string;
	trend?: number[] | null;
	/** the page this comes from, for lines that quote someone */
	source?: { name: string; url: string };
}

export function row(item: Item, now: Date, measure: Measure): Row {
	switch (item.key) {
		case 'crime': {
			const { name, reports, first_day, last_day } = item.properties;
			const note = `${day(first_day)} to ${day(last_day)}`;
			return { name, note, value: plural(reports, 'report') };
		}
		case 'homes': {
			const p = item.properties;
			if (measure === 'for_sale') {
				const note = `Asking ${dollars(p.asking_price ?? 0)} · ${p.days_on_market} days on the market`;
				return { name: p.name, note, value: plural(p.for_sale ?? 0, 'home') };
			}
			return measure === 'rent'
				? { name: p.name, note: yearly(p.rent_change), value: dollars(p.rent ?? 0), trend: p.rent_trend }
				: { name: p.name, note: yearly(p.home_value_change), value: dollars(p.home_value), trend: p.trend };
		}
		case 'population': {
			const { name, years, population } = item.properties;
			return { name, note: `Average of ${years}`, value: `${number(population)} people` };
		}
		case 'development': {
			const { title, kind, place, status, planned } = item.properties;
			const value = planned ? plural(planned, 'building') : '';
			return { name: title, note: `${kind} · ${place} · ${status}`, value };
		}
		case 'news':
		case 'official': {
			const { title, outlet, source_url, observed_at } = item.properties;
			const source = { name: outlet, url: source_url };
			return { name: title, note: `${outlet} · ${ago(observed_at, now)}`, value: '', source };
		}
	}
}

/** The name and number at the mouse. When the map shows one type of crime, so does this. */
export function hint(item: Item, now: Date, measure: Measure, highlight: string | null): string[] {
	const { name, value } = row(item, now, measure);
	const color = crimeShown(highlight);
	if (item.key !== 'crime' || color === ALL_CRIME) return [name, value];
	const { types } = CRIMES.find((crime) => crime.color === color)!;
	return [name, `${types.join(', ')}: ${count(item.properties, color)} of ${value}`];
}

/** The newest stories and zoning cases come first. Everything else is by name, so no place is ranked. */
export function sorted(layer: Layer, key: Key): Item[] {
	const order = ({ key, properties }: Item) => {
		if (key === 'news' || key === 'official') return -Date.parse(properties.observed_at);
		// data centers have no filing date, so they follow the cases
		if (key === 'development' && !properties.planned) return -Date.parse(properties.as_of);
		return 0;
	};
	return layer.features
		.map(({ properties }) => ({ key, properties }) as Item)
		.sort((a, b) => order(a) - order(b) || label(a).localeCompare(label(b)));
}

const label = ({ properties }: Item) => ('title' in properties ? properties.title : properties.name);

/** Points for an SVG line. A change under 2% is drawn nearly flat, so noise doesn't look like news. */
export function points(values: number[], width: number, height: number): string {
	const low = Math.min(...values);
	const high = Math.max(...values);
	const span = Math.max(high - low, Math.abs(high) * 0.02, 0.01);
	const middle = (high + low) / 2;
	return values
		.map((value, i) => {
			const x = (i / (values.length - 1)) * width;
			const y = height / 2 - ((value - middle) / span) * height;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(' ');
}
