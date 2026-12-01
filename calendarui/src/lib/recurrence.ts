import { RRule, Weekday } from 'rrule';
import type { CalendarEvent } from 'calendarkit-pro';

// Days of the week as the API stores them (the iCalendar codes), Sunday first
export const WEEK_DAYS = [
    { code: 'SU', short: 'S', name: 'Sunday', label: 'Sun' },
    { code: 'MO', short: 'M', name: 'Monday', label: 'Mon' },
    { code: 'TU', short: 'T', name: 'Tuesday', label: 'Tue' },
    { code: 'WE', short: 'W', name: 'Wednesday', label: 'Wed' },
    { code: 'TH', short: 'T', name: 'Thursday', label: 'Thu' },
    { code: 'FR', short: 'F', name: 'Friday', label: 'Fri' },
    { code: 'SA', short: 'S', name: 'Saturday', label: 'Sat' },
] as const;

export type DayCode = typeof WEEK_DAYS[number]['code'];

// The repeat settings we keep on an event (CalendarKit's own shape, plus byDay)
export type Recurrence = NonNullable<CalendarEvent['recurrence']> & { byDay?: string[] };

// The two-letter code for a date's weekday, e.g. a Monday -> "MO"
export const dayCodeOf = (date: Date): DayCode => WEEK_DAYS[date.getDay()].code;

const rruleDays: Record<string, Weekday> = {
    SU: RRule.SU, MO: RRule.MO, TU: RRule.TU, WE: RRule.WE, TH: RRule.TH, FR: RRule.FR, SA: RRule.SA,
};

// rrule does its date maths in UTC. To get the right weekday for someone in, say, New York,
// we hand it the local clock time written as if it were UTC, then turn each result back.
const toFloating = (d: Date) =>
    new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()));
const fromFloating = (d: Date) =>
    new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());

// Turns repeating events into one copy per date, for about a year either side of `around`.
// Each copy's id is "<event id>-<timestamp>", the same pattern CalendarKit uses,
// and copies have no `recurrence`, so CalendarKit draws them as they are.
export function expandRecurringEvents(events: CalendarEvent[], around: Date): CalendarEvent[] {
    const yearMs = 365 * 24 * 60 * 60 * 1000;
    const from = toFloating(new Date(around.getTime() - yearMs));
    const to = toFloating(new Date(around.getTime() + yearMs));

    return events.flatMap(event => {
        const recurrence = event.recurrence as Recurrence | undefined;
        if (!recurrence) return [event];

        const { recurrence: _series, ...rest } = event;
        void _series;
        const start = new Date(event.start);
        const length = new Date(event.end).getTime() - start.getTime();
        const byDay = recurrence.freq === 'WEEKLY' && recurrence.byDay?.length
            ? recurrence.byDay.map(code => rruleDays[code]).filter(Boolean)
            : undefined;

        try {
            const rule = new RRule({
                freq: RRule[recurrence.freq],
                interval: recurrence.interval || 1,
                count: recurrence.count,
                byweekday: byDay,
                dtstart: toFloating(start),
                until: recurrence.until ? toFloating(new Date(recurrence.until)) : undefined,
            });
            return rule.between(from, to, true).map(floating => {
                const copyStart = fromFloating(floating);
                return {
                    ...rest,
                    id: `${event.id}-${copyStart.getTime()}`,
                    start: copyStart,
                    end: new Date(copyStart.getTime() + length),
                } as CalendarEvent;
            });
        } catch (error) {
            console.error('Could not work out the dates for a repeating event', error);
            return [rest as CalendarEvent];
        }
    });
}

// "Weekly on Mon, Wed, Fri · until Dec 20, 2026"
export function describeRecurrence(recurrence: Recurrence) {
    const base: Record<string, string> = { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Yearly' };
    let text = base[recurrence.freq] ?? recurrence.freq;
    if (recurrence.freq === 'WEEKLY' && recurrence.byDay?.length) {
        const labels = WEEK_DAYS.filter(day => recurrence.byDay?.includes(day.code)).map(day => day.label);
        text += ` on ${labels.join(', ')}`;
    }
    if (recurrence.until) {
        const until = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
            .format(new Date(recurrence.until));
        text += ` · until ${until}`;
    }
    return text;
}