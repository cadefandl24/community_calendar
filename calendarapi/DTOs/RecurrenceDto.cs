using Auth0.ManagementApi;

public class RecurrenceDto
{
    public string Freq { get; set; } = "";
    public int? Interval { get; set; }
    public int? Count { get; set; }
    public DateTime? Until { get; set; }
    // Weekly only: the days of the week, as two-letter codes: "SU", "MO", "TU", "WE", "TH", "FR", "SA"
    public string[]? ByDay { get; set; }
}