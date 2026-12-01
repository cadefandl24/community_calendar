using Microsoft.EntityFrameworkCore.Storage.ValueConversion.Internal;
using System.ComponentModel.DataAnnotations;

public class Event
{
    public Guid EventId { get; set; } = Guid.NewGuid();
    public Guid CalendarId { get; set; }
    public string CreatedByUserId { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Description { get; set; }
    [MaxLength(200)]
    public string? Location { get; set; }   // a place ("Lawrence Public Library") or a meeting link; null = none
    public DateTime StartTime { get; set; }
    public DateTime EndTime { get; set; }
    public bool AllDay { get; set; }
    public string? GoogleId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    [MaxLength(10)]
    public string? RecurrenceFreq { get; set; }      // DAILY, WEEKLY, MONTHLY or YEARLY; null = doesn't repeat
    public int? RecurrenceInterval { get; set; }     // every N days/weeks/...; null = every 1
    public int? RecurrenceCount { get; set; }        // stop after N times; null = no limit
    public DateTime? RecurrenceUntil { get; set; }   // last day it can happen; null = no end date
    [MaxLength(20)]
    public string? RecurrenceByDay { get; set; }     // weekly only: days it happens on, like "MO,WE,FR"; null = the start's weekday
    [MaxLength(7)]
    public string? Color { get; set; }   // like "#2563eb"; null = the calendar's default color
}