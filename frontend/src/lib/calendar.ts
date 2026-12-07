import { extractActionSteps, isMissingLetterValue } from "@/lib/explanation";

export type CalendarDate = {
  year: number;
  month: number;
  day: number;
};

export type DeadlineCalendarLabels = {
  deadline: string;
  amount: string;
  actions: string;
  summary: string;
};

export type DeadlineCalendarDetails = {
  deadline: string;
  amount?: string | null;
  actions?: string[] | null;
  summary?: string | null;
  labels?: Partial<DeadlineCalendarLabels>;
};

export type DeadlineCalendarInput = string | DeadlineCalendarDetails;

export type DeadlineReminderPreview = {
  date: CalendarDate;
  formattedDate: string;
  deadline: string;
  title: string;
  description: string;
  amount: string | null;
  actions: string[];
  summary: string | null;
};

const DEFAULT_LABELS: DeadlineCalendarLabels = {
  deadline: "Termin",
  amount: "Kwota",
  actions: "Co zrobić",
  summary: "Podsumowanie",
};

const MAX_SUMMARY_LENGTH = 96;

const MONTH_NUMBERS = new Map<string, number>([
  ["stycznia", 1],
  ["styczeń", 1],
  ["styczen", 1],
  ["january", 1],
  ["jan", 1],
  ["січня", 1],
  ["lutego", 2],
  ["luty", 2],
  ["february", 2],
  ["feb", 2],
  ["лютого", 2],
  ["marca", 3],
  ["marzec", 3],
  ["march", 3],
  ["mar", 3],
  ["березня", 3],
  ["kwietnia", 4],
  ["kwiecień", 4],
  ["kwiecien", 4],
  ["april", 4],
  ["apr", 4],
  ["квітня", 4],
  ["maja", 5],
  ["maj", 5],
  ["may", 5],
  ["травня", 5],
  ["czerwca", 6],
  ["czerwiec", 6],
  ["june", 6],
  ["jun", 6],
  ["червня", 6],
  ["lipca", 7],
  ["lipiec", 7],
  ["july", 7],
  ["jul", 7],
  ["липня", 7],
  ["sierpnia", 8],
  ["sierpień", 8],
  ["sierpien", 8],
  ["august", 8],
  ["aug", 8],
  ["серпня", 8],
  ["września", 9],
  ["wrzesnia", 9],
  ["wrzesień", 9],
  ["wrzesien", 9],
  ["september", 9],
  ["sep", 9],
  ["вересня", 9],
  ["października", 10],
  ["pazdziernika", 10],
  ["październik", 10],
  ["pazdziernik", 10],
  ["october", 10],
  ["oct", 10],
  ["жовтня", 10],
  ["listopada", 11],
  ["listopad", 11],
  ["november", 11],
  ["nov", 11],
  ["листопада", 11],
  ["grudnia", 12],
  ["grudzień", 12],
  ["grudzien", 12],
  ["december", 12],
  ["dec", 12],
  ["грудня", 12],
]);

const MONTH_PATTERN = [...MONTH_NUMBERS.keys()]
  .sort((left, right) => right.length - left.length)
  .join("|");

const ISO_DATE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu;
const NUMERIC_DATE = /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)/gu;
const DAY_MONTH_DATE = new RegExp(
  `(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)\\s+(${MONTH_PATTERN})(?![\\p{L}])\\s+(\\d{4})(?!\\d)`,
  "giu",
);
const MONTH_DAY_DATE = new RegExp(
  `(?<![\\p{L}])(${MONTH_PATTERN})(?![\\p{L}])\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d),?\\s+(\\d{4})(?!\\d)`,
  "giu",
);

type DateHit = {
  index: number;
  date: CalendarDate;
};

function calendarDate(
  year: number,
  month: number,
  day: number,
): CalendarDate | null {
  if (year < 1900 || year > 2100) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function addDateHit(
  hits: DateHit[],
  index: number,
  year: number,
  month: number,
  day: number,
) {
  const date = calendarDate(year, month, day);
  if (date) hits.push({ index, date });
}

export function parseDeadlineDate(deadline: string): CalendarDate | null {
  const hits: DateHit[] = [];

  for (const match of deadline.matchAll(ISO_DATE)) {
    addDateHit(hits, match.index, +match[1], +match[2], +match[3]);
  }
  for (const match of deadline.matchAll(NUMERIC_DATE)) {
    addDateHit(hits, match.index, +match[3], +match[2], +match[1]);
  }
  for (const match of deadline.matchAll(DAY_MONTH_DATE)) {
    const month = MONTH_NUMBERS.get(match[2].toLowerCase());
    if (month) addDateHit(hits, match.index, +match[3], month, +match[1]);
  }
  for (const match of deadline.matchAll(MONTH_DAY_DATE)) {
    const month = MONTH_NUMBERS.get(match[1].toLowerCase());
    if (month) addDateHit(hits, match.index, +match[3], month, +match[2]);
  }

  hits.sort((left, right) => left.index - right.index);
  return hits[0]?.date ?? null;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatIcsDate(date: CalendarDate) {
  return `${date.year}${pad(date.month)}${pad(date.day)}`;
}

function nextDay(date: CalendarDate): CalendarDate {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day));
  utc.setUTCDate(utc.getUTCDate() + 1);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function formatUtcStamp(date: Date) {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\n")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function foldIcsLine(line: string) {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  let limit = 75;

  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit && current) {
      parts.push(current);
      current = char;
      bytes = size;
      limit = 74;
    } else {
      current += char;
      bytes += size;
    }
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

function textHash(value: string) {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function formatDisplayDate(date: CalendarDate) {
  return `${pad(date.day)}.${pad(date.month)}.${date.year}`;
}

function collapseWhitespace(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function stripTrailingSentencePunctuation(value: string) {
  return value.replace(/[.!?]+$/u, "").trim();
}

function firstSentence(value: string) {
  const collapsed = collapseWhitespace(value);
  const match = collapsed.match(/^.+?[.!?](?=\s|$)/u);
  return stripTrailingSentencePunctuation(match ? match[0] : collapsed);
}

function truncateText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  const slice = value.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut =
    lastSpace >= Math.floor(maxLength * 0.5)
      ? slice.slice(0, lastSpace)
      : slice;
  return `${cut.trimEnd()}…`;
}

function containsNormalized(haystack: string, needle: string) {
  return collapseWhitespace(haystack)
    .toLowerCase()
    .includes(collapseWhitespace(needle).toLowerCase());
}

function buildReminderTitle(
  deadline: string,
  amount: string | null,
  actions: string[],
  summary: string | null,
) {
  const base =
    actions.length > 0
      ? stripTrailingSentencePunctuation(collapseWhitespace(actions[0]))
      : summary
        ? firstSentence(summary)
        : collapseWhitespace(deadline);

  if (!amount || containsNormalized(base, amount)) {
    return truncateText(base, MAX_SUMMARY_LENGTH);
  }

  const suffix = ` — ${amount}`;
  const available = MAX_SUMMARY_LENGTH - suffix.length;
  if (available < 12) {
    return truncateText(`${base}${suffix}`, MAX_SUMMARY_LENGTH);
  }

  return `${truncateText(base, available)}${suffix}`;
}

function buildReminderDescription(
  deadline: string,
  amount: string | null,
  actions: string[],
  summary: string | null,
  labels: DeadlineCalendarLabels,
) {
  const lines: string[] = [`${labels.deadline}: ${deadline}`];

  if (amount) {
    lines.push(`${labels.amount}: ${amount}`);
  }

  if (actions.length > 0) {
    lines.push("");
    lines.push(`${labels.actions}:`);
    for (const action of actions) {
      lines.push(`• ${action}`);
    }
  } else if (summary) {
    lines.push("");
    lines.push(`${labels.summary}: ${summary}`);
  }

  return lines.join("\n");
}

export function buildDeadlineReminderPreview(
  input: DeadlineCalendarInput,
): DeadlineReminderPreview | null {
  const details: DeadlineCalendarDetails =
    typeof input === "string" ? { deadline: input } : input;
  const deadline = details.deadline.trim();
  const date = parseDeadlineDate(deadline);
  if (!date) return null;

  const amount = isMissingLetterValue(details.amount)
    ? null
    : details.amount!.trim();
  const actions = extractActionSteps(details.actions);
  const summary = isMissingLetterValue(details.summary)
    ? null
    : details.summary!.trim();
  const labels: DeadlineCalendarLabels = {
    deadline: details.labels?.deadline ?? DEFAULT_LABELS.deadline,
    amount: details.labels?.amount ?? DEFAULT_LABELS.amount,
    actions: details.labels?.actions ?? DEFAULT_LABELS.actions,
    summary: details.labels?.summary ?? DEFAULT_LABELS.summary,
  };

  const title = buildReminderTitle(deadline, amount, actions, summary);
  const description = buildReminderDescription(
    deadline,
    amount,
    actions,
    summary,
    labels,
  );

  return {
    date,
    formattedDate: formatDisplayDate(date),
    deadline,
    title,
    description,
    amount,
    actions,
    summary,
  };
}

export function buildDeadlineCalendar(
  input: DeadlineCalendarInput,
  now = new Date(),
) {
  const preview = buildDeadlineReminderPreview(input);
  if (!preview) return null;

  const { date, title, description } = preview;
  const uidSource = [
    preview.deadline,
    preview.amount ?? "",
    ...preview.actions,
  ].join("|");
  const uid = `deadline-${formatIcsDate(date)}-${textHash(uidSource)}@prostefakty`;
  const contents = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ProsteFakty//Deadline reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatUtcStamp(now)}`,
    `DTSTART;VALUE=DATE:${formatIcsDate(date)}`,
    `DTEND;VALUE=DATE:${formatIcsDate(nextDay(date))}`,
    foldIcsLine(`SUMMARY:${escapeIcsText(title)}`),
    foldIcsLine(`DESCRIPTION:${escapeIcsText(description)}`),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-P1D",
    foldIcsLine(`DESCRIPTION:${escapeIcsText(title)}`),
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  return {
    filename: `deadline-${date.year}-${pad(date.month)}-${pad(date.day)}.ics`,
    contents: `${contents}\r\n`,
  };
}

export function downloadDeadlineCalendar(input: DeadlineCalendarInput) {
  const file = buildDeadlineCalendar(input);
  if (!file || typeof document === "undefined") return false;

  const url = URL.createObjectURL(
    new Blob([file.contents], { type: "text/calendar;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}
