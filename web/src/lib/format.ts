/** Numbers, dates and text, the way the site writes them. */

export const MINUTE = 60_000; // in milliseconds
const DAY = 24 * 60; // in minutes

/** "1 report", "2 reports" */
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const yearly = (percent: number | null) =>
	percent === null ? '' : `${percent > 0 ? '+' : ''}${percent.toFixed(1)}% in a year`;

export function ago(iso: string, now: Date): string {
	const minutes = Math.floor((now.getTime() - Date.parse(iso)) / MINUTE);
	if (minutes < 1) return 'Just now';
	if (minutes < 60) return `${minutes} min ago`;
	if (minutes < DAY) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
	return `${plural(Math.floor(minutes / DAY), 'day')} ago`;
}

export const dollars = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;

// Plain dates, such as 2026-12-21, have no time zone. Read and write them both in UTC.
export const day = (date: string) =>
	new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const month = (date: string) =>
	new Date(date).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2:10 PM", or "Mon 2:10 PM" on another day. Always Northern Virginia time. */
export function clock(iso: string, now: Date): string {
	const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
		date.toLocaleString('en-US', { timeZone: 'America/New_York', ...options });
	const date = new Date(iso);
	const time = format(date, { hour: 'numeric', minute: '2-digit' });
	if (format(date, { dateStyle: 'short' }) === format(now, { dateStyle: 'short' })) return time;
	const withinWeek = Math.abs(date.getTime() - now.getTime()) < 6 * DAY * MINUTE;
	const weekday = withinWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
	return `${format(date, weekday as Intl.DateTimeFormatOptions)} ${time}`;
}

/** The weather service wraps its text at 69 characters. Keep only paragraphs and bullets. */
export function unwrap(text: string): string {
	return text.replace(/([^\n])\n(?!\n|\s*[-*] )/g, '$1 ').trim();
}
