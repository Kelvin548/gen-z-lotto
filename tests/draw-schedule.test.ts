import {
  DEFAULT_WEEKLY_DRAWS,
  findNextActiveDraw,
  normalizeScheduledDraws,
  sortDrawsByUpcoming,
} from "@/lib/lottery/draw-schedule";

describe("5/90 Draw Schedule Auto-Selection", () => {
  test("parses admin draw format without losing day or closing time", () => {
    const adminDraws = [
      { id: "#DRW-1", gameType: "NLA VAG Monday", status: "Active", closingTime: "Monday, 9:30 AM" },
      { id: "#DRW-2", gameType: "Moon Rush Tuesday", status: "Active", closingTime: "Tuesday, 1:00 PM" },
      { id: "#DRW-3", gameType: "Lucky Tuesday", status: "Active", closingTime: "Tuesday, 7:30 PM" },
    ];

    const normalized = normalizeScheduledDraws(adminDraws, new Date("2026-12-08T09:01:00"));
    expect(normalized[0]).toMatchObject({
      name: "NLA VAG Monday",
      day: "Monday",
      timeString: "09:30",
      closingTime: "9:30 AM",
    });
    expect(normalized[1]).toMatchObject({
      name: "Moon Rush Tuesday",
      day: "Tuesday",
      timeString: "13:00",
      closingTime: "1:00 PM",
    });
  });

  test("selects the active due draw based on current weekday and time", () => {
    // Tuesday 09:01 AM -> NLA VAG Tuesday (closes 9:30 AM)
    const tueMorning = new Date("2026-12-08T09:01:00");
    expect(findNextActiveDraw(DEFAULT_WEEKLY_DRAWS, tueMorning).name).toBe("NLA VAG Tuesday");

    // Tuesday 09:35 AM -> Moon Rush Tuesday (closes 1:00 PM)
    const tueMidday = new Date("2026-12-08T09:35:00");
    expect(findNextActiveDraw(DEFAULT_WEEKLY_DRAWS, tueMidday).name).toBe("Moon Rush Tuesday");

    // Tuesday 1:05 PM -> Lucky Tuesday (closes 7:30 PM)
    const tueAfternoon = new Date("2026-12-08T13:05:00");
    expect(findNextActiveDraw(DEFAULT_WEEKLY_DRAWS, tueAfternoon).name).toBe("Lucky Tuesday");

    // Tuesday 8:00 PM -> NLA VAG Wednesday (closes Wed 9:30 AM)
    const tueNight = new Date("2026-12-08T20:00:00");
    expect(findNextActiveDraw(DEFAULT_WEEKLY_DRAWS, tueNight).name).toBe("NLA VAG Wednesday");

    // Monday 10:00 AM -> Moon Rush Monday
    const monMorning = new Date("2026-12-07T10:00:00");
    expect(findNextActiveDraw(DEFAULT_WEEKLY_DRAWS, monMorning).name).toBe("Moon Rush Monday");
  });

  test("skips Closed draws and sorts active upcoming draws first", () => {
    const tuesdayMorning = new Date("2026-12-08T09:01:00");
    const draws = DEFAULT_WEEKLY_DRAWS.map((d) =>
      d.name === "NLA VAG Tuesday" ? { ...d, status: "Closed" } : d
    );

    const sorted = sortDrawsByUpcoming(draws, tuesdayMorning);
    expect(sorted[0].name).toBe("Moon Rush Tuesday");
    expect(sorted[sorted.length - 1].name).toBe("NLA VAG Tuesday");
  });
});
