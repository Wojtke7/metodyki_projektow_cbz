import { describe, expect, test } from "bun:test";

import {
  buildDeadlineCalendar,
  buildDeadlineReminderPreview,
  parseDeadlineDate,
} from "../src/lib/calendar";

const now = new Date(Date.UTC(2026, 10, 24, 10, 0, 0));

describe("deadline date parsing", () => {
  test("reads the first real date in numeric, ISO, and named forms", () => {
    expect(parseDeadlineDate("30.11.2026")).toEqual({
      year: 2026,
      month: 11,
      day: 30,
    });
    expect(parseDeadlineDate("Do 30 listopada 2026 r.")).toEqual({
      year: 2026,
      month: 11,
      day: 30,
    });
    expect(parseDeadlineDate("November 30, 2026")).toEqual({
      year: 2026,
      month: 11,
      day: 30,
    });
    expect(parseDeadlineDate("30 листопада 2026")).toEqual({
      year: 2026,
      month: 11,
      day: 30,
    });
    expect(parseDeadlineDate("2026-11-30")).toEqual({
      year: 2026,
      month: 11,
      day: 30,
    });
    expect(
      parseDeadlineDate("Brak wpłaty do 20.11.2026 oznacza odsetki"),
    ).toEqual({
      year: 2026,
      month: 11,
      day: 20,
    });
  });

  test("ignores text with no calendar date and impossible dates", () => {
    expect(parseDeadlineDate("7 dni od doręczenia")).toBeNull();
    expect(parseDeadlineDate("Brak terminu w piśmie")).toBeNull();
    expect(parseDeadlineDate("31.02.2026")).toBeNull();
    expect(parseDeadlineDate("29.02.2025")).toBeNull();
    expect(parseDeadlineDate("29.02.2024")).toEqual({
      year: 2024,
      month: 2,
      day: 29,
    });
  });
});

describe("deadline calendar file", () => {
  test("puts the parsed deadline on that all-day date", () => {
    const file = buildDeadlineCalendar("Do 30 listopada 2026 r.", now);

    expect(file?.filename).toBe("deadline-2026-11-30.ics");
    expect(file?.contents).toContain("DTSTART;VALUE=DATE:20261130");
    expect(file?.contents).toContain("DTEND;VALUE=DATE:20261201");
    expect(file?.contents).toContain("DTSTAMP:20261124T100000Z");
    expect(file?.contents).toContain("SUMMARY:Do 30 listopada 2026 r.");
    expect(file?.contents.endsWith("\r\n")).toBe(true);
  });

  test("ends a 31 December reminder on 1 January", () => {
    const file = buildDeadlineCalendar("31.12.2026", now);

    expect(file?.contents).toContain("DTSTART;VALUE=DATE:20261231");
    expect(file?.contents).toContain("DTEND;VALUE=DATE:20270101");
  });

  test("escapes calendar punctuation in the deadline text", () => {
    const file = buildDeadlineCalendar("Pay by November 30, 2026", now);

    expect(file?.contents).toContain("SUMMARY:Pay by November 30\\, 2026");
  });

  test("returns no file when the deadline has no date", () => {
    expect(buildDeadlineCalendar("7 dni od doręczenia", now)).toBeNull();
  });

  test("includes action, amount, structured description, and VALARM when facts are present", () => {
    const file = buildDeadlineCalendar(
      {
        deadline: "Do 30 listopada 2026 r.",
        amount: "430,50 zł",
        actions: [
          "Zapłać niedopłatę do ZUS.",
          "Zachowaj potwierdzenie przelewu.",
        ],
      },
      now,
    );

    const unfolded = file?.contents.replaceAll("\r\n ", "") ?? "";
    expect(unfolded).toContain(
      "SUMMARY:Zapłać niedopłatę do ZUS — 430\\,50 zł",
    );
    expect(unfolded).toContain(
      "DESCRIPTION:Termin: Do 30 listopada 2026 r.\\nKwota: 430\\,50 zł\\n\\nCo zrobić:\\n• Zapłać niedopłatę do ZUS.\\n• Zachowaj potwierdzenie przelewu.",
    );
    expect(unfolded).toContain("BEGIN:VALARM");
    expect(unfolded).toContain("ACTION:DISPLAY");
    expect(unfolded).toContain("TRIGGER:-P1D");
    expect(unfolded).toContain("END:VALARM");
  });

  test("does not duplicate amount in SUMMARY when the first action already includes it", () => {
    const preview = buildDeadlineReminderPreview({
      deadline: "15 grudnia 2026 r.",
      amount: "187,44 zł",
      actions: ["Zapłać 187,44 zł za fakturę za prąd."],
    });

    expect(preview?.title).toBe("Zapłać 187,44 zł za fakturę za prąd");
    expect(preview?.formattedDate).toBe("15.12.2026");
  });

  test("omits missing or sentinel facts instead of guessing or printing placeholders", () => {
    const file = buildDeadlineCalendar(
      {
        deadline: "20.12.2026",
        amount: "Brak kwoty w piśmie",
        actions: ["Brak wymaganych działań"],
        summary: "Urząd prosi o dostarczenie podpisanego formularza.",
      },
      now,
    );

    const unfolded = file?.contents.replaceAll("\r\n ", "") ?? "";
    expect(unfolded).toContain(
      "SUMMARY:Urząd prosi o dostarczenie podpisanego formularza",
    );
    expect(unfolded).not.toContain("Kwota:");
    expect(unfolded).not.toContain("Co zrobić:");
    expect(unfolded).not.toContain("Brak kwoty");
    expect(unfolded).not.toContain("Brak wymaganych działań");
    expect(unfolded).toContain(
      "Podsumowanie: Urząd prosi o dostarczenie podpisanego formularza.",
    );
  });

  test("uses localized field labels when provided", () => {
    const file = buildDeadlineCalendar(
      {
        deadline: "November 30, 2026",
        amount: "430.50 PLN",
        actions: ["Pay the overdue contribution."],
        labels: {
          deadline: "Deadline",
          amount: "Amount",
          actions: "What to do",
          summary: "Summary",
        },
      },
      now,
    );

    const unfolded = file?.contents.replaceAll("\r\n ", "") ?? "";
    expect(unfolded).toContain(
      "DESCRIPTION:Deadline: November 30\\, 2026\\nAmount: 430.50 PLN\\n\\nWhat to do:\\n• Pay the overdue contribution.",
    );
  });
});
