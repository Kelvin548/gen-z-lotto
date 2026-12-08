export interface ScheduledDrawItem {
  name: string;
  closingTime: string;
  timeString: string;
  day: string;
  status?: string;
}

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const DAY_NAME_TO_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

export const DEFAULT_WEEKLY_DRAWS: ScheduledDrawItem[] = [
  { name: "NLA VAG Monday", closingTime: "9:30 AM", timeString: "09:30", day: "Monday" },
  { name: "Moon Rush Monday", closingTime: "1:00 PM", timeString: "13:00", day: "Monday" },
  { name: "Monday Special", closingTime: "7:30 PM", timeString: "19:30", day: "Monday" },
  { name: "NLA VAG Tuesday", closingTime: "9:30 AM", timeString: "09:30", day: "Tuesday" },
  { name: "Moon Rush Tuesday", closingTime: "1:00 PM", timeString: "13:00", day: "Tuesday" },
  { name: "Lucky Tuesday", closingTime: "7:30 PM", timeString: "19:30", day: "Tuesday" },
  { name: "NLA VAG Wednesday", closingTime: "9:30 AM", timeString: "09:30", day: "Wednesday" },
  { name: "Moon Rush Wednesday", closingTime: "1:00 PM", timeString: "13:00", day: "Wednesday" },
  { name: "Midweek", closingTime: "7:30 PM", timeString: "19:30", day: "Wednesday" },
  { name: "NLA VAG Thursday", closingTime: "9:30 AM", timeString: "09:30", day: "Thursday" },
  { name: "Moon Rush Thursday", closingTime: "1:00 PM", timeString: "13:00", day: "Thursday" },
  { name: "Fortune Thursday", closingTime: "7:30 PM", timeString: "19:30", day: "Thursday" },
  { name: "NLA VAG Friday", closingTime: "9:30 AM", timeString: "09:30", day: "Friday" },
  { name: "Moon Rush Friday", closingTime: "1:00 PM", timeString: "13:00", day: "Friday" },
  { name: "Friday Bonanza", closingTime: "7:30 PM", timeString: "19:30", day: "Friday" },
  { name: "NLA VAG Saturday", closingTime: "9:30 AM", timeString: "09:30", day: "Saturday" },
  { name: "Moon Rush Saturday", closingTime: "1:00 PM", timeString: "13:00", day: "Saturday" },
  { name: "National", closingTime: "7:30 PM", timeString: "19:30", day: "Saturday" },
  { name: "Aseda Sunday", closingTime: "5:30 PM", timeString: "17:30", day: "Sunday" },
];

export function parseTimeTo24Hour(rawText: string): string | null {
  const amPmMatch = rawText.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (amPmMatch) {
    let hours = parseInt(amPmMatch[1], 10);
    const mins = parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3].toUpperCase();
    if (period === "PM" && hours < 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }

  const h24Match = rawText.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (h24Match) {
    return `${h24Match[1].padStart(2, "0")}:${h24Match[2]}`;
  }

  return null;
}

function inferWeekdayFromText(text: string, now: Date): string | null {
  const lower = text.toLowerCase();
  for (const day of WEEKDAYS) {
    if (lower.includes(day.toLowerCase())) {
      return day;
    }
  }
  if (lower.includes("midweek")) return "Wednesday";
  if (lower.includes("national")) return "Saturday";
  if (lower.includes("today")) return WEEKDAYS[now.getDay()];
  return null;
}

export function normalizeScheduledDraws(
  rawDraws: any[],
  now: Date = new Date()
): ScheduledDrawItem[] {
  return rawDraws.map((raw) => {
    const name = String(raw.name || raw.gameType || "5/90 Draw").trim();
    const rawClosing = String(raw.closingTime || "").trim();
    const fallbackMatch = DEFAULT_WEEKLY_DRAWS.find(
      (d) => d.name.toLowerCase() === name.toLowerCase()
    );

    const explicitDay =
      typeof raw.day === "string" &&
      DAY_NAME_TO_INDEX[raw.day.trim().toLowerCase()] !== undefined
        ? WEEKDAYS[DAY_NAME_TO_INDEX[raw.day.trim().toLowerCase()]]
        : null;

    const resolvedDay =
      explicitDay ||
      inferWeekdayFromText(rawClosing, now) ||
      inferWeekdayFromText(name, now) ||
      fallbackMatch?.day ||
      WEEKDAYS[now.getDay()];

    const parsedTime =
      (typeof raw.timeString === "string" && /^\d{2}:\d{2}$/.test(raw.timeString)
        ? raw.timeString
        : null) ||
      parseTimeTo24Hour(rawClosing) ||
      fallbackMatch?.timeString ||
      "19:30";

    const cleanClosing =
      rawClosing
        .replace(
          new RegExp(`^(${WEEKDAYS.join("|")}|Today),?\\s*`, "i"),
          ""
        )
        .trim() ||
      fallbackMatch?.closingTime ||
      "7:30 PM";

    return {
      name,
      closingTime: cleanClosing,
      timeString: parsedTime,
      day: resolvedDay,
      status: raw.status || "Active",
    };
  });
}

export function getMinutesUntilDrawClose(
  draw: ScheduledDrawItem,
  now: Date = new Date()
): number {
  const currentDayIndex = now.getDay();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const drawDayIndex =
    DAY_NAME_TO_INDEX[draw.day.toLowerCase()] ?? currentDayIndex;
  const [hours, minutes] = draw.timeString.split(":").map(Number);
  const drawMinutes = (hours || 0) * 60 + (minutes || 0);

  let dayDiff = drawDayIndex - currentDayIndex;
  if (dayDiff < 0) {
    dayDiff += 7;
  }

  let score = dayDiff * 24 * 60 + (drawMinutes - currentMinutes);

  // If today's draw closing time has passed, its next run is next week
  if (dayDiff === 0 && drawMinutes <= currentMinutes) {
    score += 7 * 24 * 60;
  }

  return score;
}

export function sortDrawsByUpcoming(
  draws: ScheduledDrawItem[],
  now: Date = new Date()
): ScheduledDrawItem[] {
  return [...draws].sort((a, b) => {
    const aClosed = String(a.status || "Active").toLowerCase() === "closed";
    const bClosed = String(b.status || "Active").toLowerCase() === "closed";
    if (aClosed !== bClosed) return aClosed ? 1 : -1;
    return (
      getMinutesUntilDrawClose(a, now) - getMinutesUntilDrawClose(b, now)
    );
  });
}

export function findNextActiveDraw(
  draws: ScheduledDrawItem[],
  now: Date = new Date()
): ScheduledDrawItem {
  const sorted = sortDrawsByUpcoming(draws, now);
  return sorted[0];
}

export function isDrawOpenToday(
  draw: ScheduledDrawItem,
  now: Date = new Date()
): boolean {
  const todayName = WEEKDAYS[now.getDay()];
  if (draw.day.toLowerCase() !== todayName.toLowerCase()) return false;
  if (String(draw.status || "Active").toLowerCase() === "closed") return false;
  const [hours, minutes] = draw.timeString.split(":").map(Number);
  const drawMinutes = (hours || 0) * 60 + (minutes || 0);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return drawMinutes > currentMinutes;
}
