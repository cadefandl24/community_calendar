import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth0 } from '@auth0/auth0-react';
import { Scheduler } from 'calendarkit-pro';
import type { CalendarEvent, ViewType } from 'calendarkit-pro';
import EventDialog from './EventDialog';
import EventChat from './EventChat';
import EventAttendees from './EventAttendees';
import UpcomingEvents from './UpcomingEvents';
import { useCalendarHub } from '../hooks/useCalendarHub';
import { API_URL } from '../lib/api';
import { expandRecurringEvents } from '../lib/recurrence';
import type { Recurrence } from '../lib/recurrence';

// Shape of an event as the C# API sends it (see EventResponseDto.cs)
type EventDto = {
  id: string; calendarId: string; title: string; start: string; end: string;
  allDay: boolean; description?: string | null; createdBy: string; attendeeIds: string[];
  color?: string | null;
  location?: string | null;
  recurrence?: {
    freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    interval?: number | null; count?: number | null; until?: string | null;
    byDay?: string[] | null;   // weekly only: e.g. ["MO", "WE", "FR"]
  } | null;
};

const fromDto = (e: EventDto): CalendarEvent => ({
  id: e.id, title: e.title, start: new Date(e.start), end: new Date(e.end),
  allDay: e.allDay, description: e.description ?? undefined,
  createdBy: e.createdBy, attendeeIds: e.attendeeIds,
  color: e.color ?? undefined,
  location: e.location ?? undefined,
  recurrence: e.recurrence ? {
    freq: e.recurrence.freq,
    interval: e.recurrence.interval ?? undefined,
    count: e.recurrence.count ?? undefined,
    until: e.recurrence.until ? new Date(e.recurrence.until) : undefined,
    byDay: e.recurrence.byDay ?? undefined,
  } : undefined,
} as CalendarEvent);

// The calendar draws each repeat of a recurring event as a copy labeled
// "<event id>-<timestamp>". Event ids are 36 characters long, so the first
// 36 characters of any id are the id of the event saved in the database.
const seriesIdOf = (id: string | number | undefined) => String(id ?? '').slice(0, 36);

const localTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

function LocalTime() {
  const [time, setTime] = useState(() => localTimeFormat.format(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => setTime(localTimeFormat.format(new Date())), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <p className="community-scheduler-time">
      <span>Local time</span>
      <span>{time}</span>
    </p>
  );
}

// Closes the calendar's event form straight away (used when a Viewer clicks an empty time slot)
function CloseImmediately({ onClose }: { onClose: () => void }) {
  useEffect(() => { onClose(); }, [onClose]);
  return null;
}

// onRemoved = called if the Owner removes me from this calendar while I'm looking at it
export default function Calendar({ calendarId, role, onRemoved }: {
  calendarId: string; role: string | null; onRemoved?: () => void;
}) {
  const { getAccessTokenSilently, user } = useAuth0();
  const userId = user?.sub;
  const canCreate = role === 'Owner' || role === 'Editor';
  const canChange = (event: CalendarEvent | undefined) =>
    !!event && (role === 'Owner' ||
      (role === 'Editor' && (event as CalendarEvent & { createdBy?: string }).createdBy === userId));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [attendancePending, setAttendancePending] = useState(false);
  const [eventStatus, setEventStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sidebarContent, setSidebarContent] = useState<Element | null>(null);
  const [view, setView] = useState<ViewType>('month');
  const [date, setDate] = useState(new Date());

  const findSidebarContent = useCallback((element: HTMLDivElement | null) => {
    // CalendarKit has no sidebar content slot. Mount below its mini calendar.
    setSidebarContent(element?.querySelector('.space-y-5:has(> .rounded-2xl input[data-cal-id])') ?? null);
  }, []);

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const token = await getAccessTokenSilently();
    const res = await fetch(`${API_URL}/api/calendar${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  }, [getAccessTokenSilently]);

  useEffect(() => {
    const controller = new AbortController();
    api(`/events?calendarId=${encodeURIComponent(calendarId)}`, { signal: controller.signal })
      .then((data: EventDto[]) => {
        if (controller.signal.aborted) return;
        setEvents(data.map(fromDto));
        setEventStatus('ready');
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setEventStatus('error');
        console.error(error);
      });
    return () => controller.abort();
  }, [api, calendarId]);

  // Repeating events turned into one copy per date (CalendarKit can't do "every Mon, Wed and Fri" itself)
  const displayEvents = useMemo(() => expandRecurringEvents(events, date), [events, date]);

  const upsert = (e: CalendarEvent) =>
    setEvents(prev => prev.some(x => x.id === e.id)
      ? prev.map(x => (x.id === e.id ? e : x))
      : [...prev, e]);

  // Chat messages arriving over SignalR are passed on through this to whichever chat is open
  const [chatBus] = useState(() => new EventTarget());

  useCalendarHub(calendarId, () => getAccessTokenSilently(), {
    onEventCreated: e => upsert(fromDto(e as EventDto)),
    onEventUpdated: e => upsert(fromDto(e as EventDto)),
    onEventDeleted: id => setEvents(prev => prev.filter(x => x.id !== id)),
    onMessageCreated: m => chatBus.dispatchEvent(new CustomEvent('messageCreated', { detail: m })),
    onMessageDeleted: m => chatBus.dispatchEvent(new CustomEvent('messageDeleted', { detail: m })),
    onRemovedFromCalendar: id => { if (id === calendarId) onRemoved?.(); },
  });

  const body = (e: Partial<CalendarEvent>) => JSON.stringify({
    calendarId, title: e.title?.trim(), start: e.start, end: e.end,
    allDay: e.allDay ?? false, description: e.description ?? null,
    color: e.color ?? null,
    location: typeof e.location === 'string' && e.location.trim() ? e.location.trim() : null,
    recurrence: e.recurrence ? {
      freq: e.recurrence.freq,
      interval: e.recurrence.interval ?? null,
      count: e.recurrence.count ?? null,
      until: e.recurrence.until ?? null,
      byDay: (e.recurrence as Recurrence).byDay ?? null,
    } : null,
  });

  async function createEvent(e: Partial<CalendarEvent>) {
   if (!canCreate || !e.title?.trim() || !e.start || !e.end) return;
    try {
      const saved: EventDto = await api('/event', { method: 'POST', body: body(e) });
      upsert(fromDto(saved));
    } catch (err) { console.error(err); }
  }

  async function updateEvent(changed: CalendarEvent) {
    const id = seriesIdOf(changed.id);
    if (!canChange(events.find(x => x.id === id))) return;   // not allowed to move, resize or edit this event
    let e = changed;

    if (String(changed.id) !== id) {
      // A repeated copy was edited or moved: apply the same change to the whole series.
      const series = events.find(x => x.id === id);
      if (!series) return;
      const copyStart = Number(String(changed.id).slice(id.length + 1));
      const shift = new Date(changed.start).getTime() - copyStart;
      const length = new Date(changed.end).getTime() - new Date(changed.start).getTime();
      const start = new Date(new Date(series.start).getTime() + shift);
      // Copies carry no repeat settings, so keep the series' own unless the dialog changed them
      const recurrence = 'recurrence' in changed ? changed.recurrence : series.recurrence;
      e = { ...series, ...changed, id, start, end: new Date(start.getTime() + length), recurrence };
    }

    upsert(e); // optimistic
    try {
      const saved: EventDto = await api(`/event/${id}`, { method: 'PUT', body: body(e) });
      upsert(fromDto(saved));
    } catch (err) { console.error(err); }
  }

  async function deleteEvent(id: string) {
    const seriesId = seriesIdOf(id);   // deleting any repeat deletes the whole series
    if (!canChange(events.find(x => x.id === seriesId))) return;
    setEvents(prev => prev.filter(x => x.id !== seriesId));
    await api(`/event/${seriesId}`, { method: 'DELETE' }).catch(console.error);
  }

  async function changeAttendance(eventId: string, going: boolean) {
    if (attendancePending || !userId) return;

    setAttendancePending(true);
    try {
      const updated: EventDto = await api(`/event/${eventId}/attend`, {
        method: going ? 'POST' : 'DELETE',
      });
      setEvents(current => current.map(event => event.id === updated.id
        ? { ...event, attendeeIds: updated.attendeeIds }
        : event));
    } finally {
      setAttendancePending(false);
    }
  }

  const moveEvent = (e: CalendarEvent, start: Date, end: Date) =>
    updateEvent({ ...e, start, end });

  return (
    <div className="community-scheduler" style={{ textAlign: 'left' }}>
      <LocalTime />
      <div ref={findSidebarContent} style={{ height: 700 }}>
        <Scheduler
          events={displayEvents} view={view} onViewChange={setView}
          date={date} onDateChange={setDate}
          onEventCreate={createEvent} onEventUpdate={updateEvent}
          onEventDelete={deleteEvent} onEventDrop={moveEvent} onEventResize={moveEvent}
          renderEventForm={({ isOpen, ...props }) => {
            if (!isOpen) return null;
            const event = events.find(item => item.id === seriesIdOf(props.event?.id));
            // Viewers can't create events, so an empty-slot click closes the form again
            if (!event && !canCreate) return <CloseImmediately onClose={props.onClose} />;
            const attendeeIds: string[] = event?.attendeeIds ?? [];
            return (
              <EventDialog
                {...props}
                // The clicked copy's date and time, with the series' repeat settings
                event={props.event && event ? { ...props.event, recurrence: event.recurrence } : props.event}
                attendance={event && userId ? {
                  going: attendeeIds.includes(userId),
                  pending: attendancePending,
                  onChange: going => changeAttendance(event.id, going),
                } : undefined}
                canEdit={event ? canChange(event) : canCreate}
                attendees={event ? (
                  <EventAttendees
                    eventId={String(event.id)}
                    attendeeIds={attendeeIds}
                    userId={userId}
                    canRemove={canChange(event)}
                    api={api}
                    onUpdated={updated => upsert(fromDto(updated as EventDto))}
                  />
                ) : undefined}
                chat={event ? (
                  <EventChat key={event.id} eventId={String(event.id)} userId={userId} api={api} bus={chatBus} canModerate={role === 'Owner'} />
                ) : undefined}
              />
            );
          }}
        />
        {sidebarContent && createPortal(<UpcomingEvents events={displayEvents} status={eventStatus} />, sidebarContent)}
      </div>
    </div>
  );
}