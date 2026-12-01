import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { CalendarEvent, CalendarProps } from 'calendarkit-pro';
import { WEEK_DAYS, dayCodeOf, describeRecurrence } from '../lib/recurrence';
import type { Recurrence } from '../lib/recurrence';
import './EventDialog.css';

type Props = Omit<Parameters<NonNullable<CalendarProps['renderEventForm']>>[0], 'isOpen'> & {
    attendance?: {
        going: boolean;
        pending: boolean;
        onChange: (going: boolean) => Promise<void>;
    };
    // The event's chat; only given for events that are already saved
    chat?: ReactNode;
    // The "Who's going" list; only given for events that are already saved
    attendees?: ReactNode;
    // Owners and Editors can edit events; everyone else only sees the chat tab
    canEdit?: boolean;
};

// Colors people can pick for an event. Each is dark enough to read as text
// on the light tint the calendar draws behind it.
const EVENT_COLORS = [
    { name: 'Blue', value: '#2563eb' },
    { name: 'Teal', value: '#0f766e' },
    { name: 'Green', value: '#15803d' },
    { name: 'Orange', value: '#c2410c' },
    { name: 'Red', value: '#dc2626' },
    { name: 'Pink', value: '#be185d' },
    { name: 'Purple', value: '#7c3aed' },
    { name: 'Gray', value: '#4b5563' },
];

const whenFormat = new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// "Sat, Nov 14, 3:00 PM – 5:00 PM", or just the day for all-day events
function describeWhen(event: CalendarEvent) {
    const start = new Date(event.start);
    const end = new Date(event.end);
    if (event.allDay) return dayFormat.format(start);
    return whenFormat.formatRange(start, end);
}

// A location becomes a link: web addresses (like a Zoom link) open as they are,
// anything else (a place or address) opens as a Google Maps search.
function locationLink(location: string) {
    if (/^https?:\/\//i.test(location)) return { href: location, label: 'Open link' };
    return {
        href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`,
        label: 'Open in Google Maps',
    };
}

// <input type="date"> uses "2026-12-20" in local time
function localDate(date: Date) {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// datetime-local expects local wall time rather than a UTC ISO string.
function localDateTime(date: Date) {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function EventDialog({ event, initialDate, onSave, onDelete, onClose, attendance, chat, attendees, canEdit = true }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const headingId = useId();
    const [title, setTitle] = useState(event?.title ?? '');
    const [start, setStart] = useState(() => localDateTime(event?.start ?? initialDate ?? new Date()));
    const [end, setEnd] = useState(() => localDateTime(event?.end ?? new Date((initialDate ?? new Date()).getTime() + 3600000)));
    const [description, setDescription] = useState(event?.description ?? '');
    const [location, setLocation] = useState<string>(typeof event?.location === 'string' ? event.location : '');
    const existingRepeat = event?.recurrence as Recurrence | undefined;
    const [recurrence, setRecurrence] = useState(existingRepeat?.freq ?? '');
    // Weekly: which days. Starts on the event's own weekday.
    const [byDay, setByDay] = useState<string[]>(() =>
        existingRepeat?.byDay?.length ? existingRepeat.byDay : [dayCodeOf(new Date(event?.start ?? initialDate ?? new Date()))]);
    // When it stops repeating: "never", or on the date in repeatUntil
    const [ends, setEnds] = useState<'never' | 'on'>(existingRepeat?.until ? 'on' : 'never');
    const [repeatUntil, setRepeatUntil] = useState(() => existingRepeat?.until ? localDate(new Date(existingRepeat.until)) : '');
    const [color, setColor] = useState(event?.color ?? '');
    const [error, setError] = useState('');
    const [attendanceError, setAttendanceError] = useState('');

    // Saved events open on the chat tab; people who can edit also get an "Edit event" tab.
    // New events only have the edit form.
    const hasChatTab = Boolean(event && chat);
    const hasEditTab = !event || canEdit;
    const [tab, setTab] = useState<'chat' | 'edit'>(hasChatTab ? 'chat' : 'edit');
    const activeTab = hasChatTab && (tab === 'chat' || !hasEditTab) ? 'chat' : 'edit';
    const showTabs = hasChatTab && hasEditTab;
    const chatTabRef = useRef<HTMLButtonElement>(null);
    const editTabRef = useRef<HTMLButtonElement>(null);

    // Left/Right arrow keys move between the two tabs
    function onTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = activeTab === 'chat' ? 'edit' : 'chat';
        setTab(next);
        (next === 'chat' ? chatTabRef : editTabRef).current?.focus();
    }

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    async function toggleAttendance() {
        if (!attendance || attendance.pending) return;
        setAttendanceError('');
        try {
            await attendance.onChange(!attendance.going);
        } catch {
            setAttendanceError(attendance.going
                ? 'Could not leave the event. Try again.'
                : 'Could not join the event. Try again.');
        }
    }

    // The repeat settings from the form, or undefined for "Does not repeat"
    function repeatSettings(): Recurrence | undefined {
        if (!recurrence) return undefined;
        return {
            ...existingRepeat,   // keeps settings the form doesn't show, like "every 2 weeks"
            freq: recurrence as Recurrence['freq'],
            byDay: recurrence === 'WEEKLY' ? WEEK_DAYS.map(day => day.code).filter(code => byDay.includes(code)) : undefined,
            // The end date counts as a whole day, so an event that evening still happens
            until: ends === 'on' && repeatUntil ? new Date(`${repeatUntil}T23:59:59`) : undefined,
        };
    }

    function toggleDay(code: string) {
        setByDay(current => current.includes(code) ? current.filter(day => day !== code) : [...current, code]);
    }

    function changeRepeat(freq: string) {
        setRecurrence(freq);
        // Switching to weekly with no days picked: start with the event's own weekday
        if (freq === 'WEEKLY' && byDay.length === 0) setByDay([dayCodeOf(new Date(start))]);
    }

    function chooseEnds(value: 'never' | 'on') {
        setEnds(value);
        // Suggest a month after the start the first time "On" is picked
        if (value === 'on' && !repeatUntil) {
            const suggestion = new Date(start);
            suggestion.setMonth(suggestion.getMonth() + 1);
            setRepeatUntil(localDate(suggestion));
        }
    }

    function save(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!title.trim()) return setError('Give your event a title.');
        const startDate = new Date(start);
        const endDate = new Date(end);
        if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) {
            return setError('Choose an end date and time after the start.');
        }
        if (recurrence === 'WEEKLY' && byDay.length === 0) return setError('Pick at least one day for it to repeat on.');
        if (recurrence && ends === 'on') {
            if (!repeatUntil) return setError('Choose the date it stops repeating, or pick “Never”.');
            if (repeatUntil < localDate(startDate)) return setError('The repeat end date must be on or after the start date.');
        }
        const next: Partial<CalendarEvent> = {
            ...event, title: title.trim(), start: startDate, end: endDate,
            description, location,
            recurrence: repeatSettings(),
            color: color || undefined,
        };
        onSave(next);
        onClose();
    }

    const attendanceBox = attendance && (
        <div className="event-dialog-attendance">
            <div className="event-dialog-attendance-row">
                <p role="status">{attendance.going ? 'You’re going' : 'You haven’t joined'}</p>
                <button
                    type="button"
                    className="event-dialog-attendance-button"
                    disabled={attendance.pending}
                    onClick={() => { void toggleAttendance(); }}
                >
                    {attendance.pending ? 'Updating…' : attendance.going ? 'Leave event' : 'Join event'}
                </button>
            </div>
            {attendanceError && <p className="event-dialog-error" role="alert">{attendanceError}</p>}
        </div>
    );

    const eventLocation = typeof event?.location === 'string' ? event.location : '';

    return (
        <dialog ref={dialog} className="event-dialog" aria-labelledby={headingId} onCancel={onClose}>
            <div className="event-dialog-form">
                <header className="event-dialog-header">
                    <div>
                        <p className="event-dialog-eyebrow">COMMUNITY CALENDAR</p>
                        <h2 id={headingId}>{event ? event.title : 'Create your event'}</h2>
                        <p>{event ? describeWhen(event) : 'Enter details below.'}</p>
                    </div>
                    <button className="event-dialog-close" type="button" aria-label="Close" onClick={onClose}>×</button>
                </header>

                {showTabs && (
                    <div className="event-dialog-tabs" role="tablist" aria-label="Event" onKeyDown={onTabKeyDown}>
                        <button
                            ref={chatTabRef}
                            type="button"
                            role="tab"
                            id={`${headingId}-chat-tab`}
                            aria-selected={activeTab === 'chat'}
                            aria-controls={`${headingId}-chat-panel`}
                            tabIndex={activeTab === 'chat' ? 0 : -1}
                            onClick={() => setTab('chat')}
                        >
                            Chat
                        </button>
                        <button
                            ref={editTabRef}
                            type="button"
                            role="tab"
                            id={`${headingId}-edit-tab`}
                            aria-selected={activeTab === 'edit'}
                            aria-controls={`${headingId}-edit-panel`}
                            tabIndex={activeTab === 'edit' ? 0 : -1}
                            onClick={() => setTab('edit')}
                        >
                            Edit event
                        </button>
                    </div>
                )}

                {/* Chat tab: what the event is, Join/Leave, and the chat. Kept mounted so the chat stays live. */}
                {hasChatTab && event && (
                    <div
                        className="event-dialog-body"
                        id={`${headingId}-chat-panel`}
                        role={showTabs ? 'tabpanel' : undefined}
                        aria-labelledby={showTabs ? `${headingId}-chat-tab` : undefined}
                        hidden={activeTab !== 'chat'}
                    >
                        {(eventLocation || event.description || event.recurrence) && (
                            <dl className="event-dialog-summary">
                                {event.recurrence && (<><dt>Repeats</dt><dd>{describeRecurrence(event.recurrence as Recurrence)}</dd></>)}
                                {eventLocation && (
                                    <>
                                        <dt>Where</dt>
                                        <dd>
                                            {eventLocation}{' '}
                                            <a
                                                className="event-dialog-location-link"
                                                href={locationLink(eventLocation).href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                {locationLink(eventLocation).label}
                                                <span className="event-visually-hidden"> (opens in a new tab)</span>
                                            </a>
                                        </dd>
                                    </>
                                )}
                                {event.description && (<><dt>Details</dt><dd>{event.description}</dd></>)}
                            </dl>
                        )}
                        {attendanceBox}
                        {attendees}
                        {chat}
                    </div>
                )}

                {/* Edit tab: the event form */}
                {hasEditTab && (
                    <form
                        className="event-dialog-edit"
                        onSubmit={save}
                        id={`${headingId}-edit-panel`}
                        role={showTabs ? 'tabpanel' : undefined}
                        aria-labelledby={showTabs ? `${headingId}-edit-tab` : undefined}
                        hidden={activeTab !== 'edit'}
                    >
                        <div className="event-dialog-body">
                            {!hasChatTab && attendanceBox}
                            <label className="event-field">Event title <input autoFocus={!event} required value={title} onChange={e => setTitle(e.target.value)} placeholder="What’s happening?" /></label>
                            <fieldset className="event-colors">
                                <legend>Color</legend>
                                <div className="event-colors-options">
                                    {[{ name: 'Default', value: '' }, ...EVENT_COLORS].map(option => (
                                        <label key={option.name} className="event-color" title={option.name}>
                                            <input
                                                type="radio"
                                                name={`${headingId}-color`}
                                                value={option.value}
                                                checked={color === option.value}
                                                onChange={() => setColor(option.value)}
                                            />
                                            <span
                                                className={option.value ? 'event-color-swatch' : 'event-color-swatch event-color-default'}
                                                style={option.value ? { background: option.value } : undefined}
                                                aria-hidden="true"
                                            />
                                            <span className="event-visually-hidden">{option.name}</span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                            <div className="event-time-row">
                                <label className="event-field">Starts <input type="datetime-local" required value={start} onChange={e => setStart(e.target.value)} /></label>
                                <label className="event-field">Ends <input type="datetime-local" required value={end} onChange={e => setEnd(e.target.value)} /></label>
                            </div>
                            <label className="event-field">Location <span className="event-field-optional">Optional</span><input value={location} maxLength={200} onChange={e => setLocation(e.target.value)} placeholder="Add a place or meeting link" /></label>
                            <label className="event-field">Details <span className="event-field-optional">Optional</span><textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="Anything people should know?" /></label>
                            <details className="event-dialog-options" open={Boolean(existingRepeat)}>
                                <summary>Repeat <span>{recurrence ? describeRecurrence(repeatSettings() as Recurrence) : 'Does not repeat'}</span></summary>
                                <div className="event-dialog-extra">
                                    <label className="event-field">Repeats
                                        <select value={recurrence} onChange={e => changeRepeat(e.target.value)}>
                                            <option value="">Does not repeat</option>
                                            <option value="DAILY">Daily</option>
                                            <option value="WEEKLY">Weekly, on the days below</option>
                                            <option value="MONTHLY">Monthly</option>
                                            <option value="YEARLY">Yearly</option>
                                        </select>
                                    </label>
                                    {recurrence === 'WEEKLY' && (
                                        <fieldset className="event-weekdays">
                                            <legend>Repeat on</legend>
                                            <div className="event-weekdays-options">
                                                {WEEK_DAYS.map(day => (
                                                    <label key={day.code} className="event-weekday" title={day.name}>
                                                        <input type="checkbox" checked={byDay.includes(day.code)} onChange={() => toggleDay(day.code)} />
                                                        <span aria-hidden="true">{day.short}</span>
                                                        <span className="event-visually-hidden">{day.name}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </fieldset>
                                    )}
                                    {recurrence && (
                                        <fieldset className="event-ends">
                                            <legend>Ends</legend>
                                            <label className="event-ends-option">
                                                <input type="radio" name={`${headingId}-ends`} checked={ends === 'never'} onChange={() => chooseEnds('never')} />
                                                Never
                                            </label>
                                            <label className="event-ends-option">
                                                <input type="radio" name={`${headingId}-ends`} checked={ends === 'on'} onChange={() => chooseEnds('on')} />
                                                On
                                            </label>
                                            <input
                                                type="date"
                                                className="event-ends-date"
                                                aria-label="Last day it repeats"
                                                value={repeatUntil}
                                                min={start.slice(0, 10)}
                                                disabled={ends !== 'on'}
                                                onChange={e => setRepeatUntil(e.target.value)}
                                            />
                                        </fieldset>
                                    )}
                                </div>
                            </details>
                            {error && <p className="event-dialog-error" role="alert">{error}</p>}
                        </div>
                        <footer className="event-dialog-footer">
                            {event && onDelete && <button className="event-dialog-delete" type="button" onClick={() => { onDelete(event.id); onClose(); }}>Delete event</button>}
                            <div className="event-dialog-actions"><button className="event-dialog-cancel" type="button" onClick={onClose}>Cancel</button><button className="event-dialog-save" type="submit">{event ? 'Save changes' : 'Create event'} <span aria-hidden="true">↗</span></button></div>
                        </footer>
                    </form>
                )}
            </div>
        </dialog>
    );
}