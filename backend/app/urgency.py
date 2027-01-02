"""Deterministic urgency calculation from facts extracted from a letter (US-81).

The urgency level is decided in backend code — never solely by AI opinion — so
that every part of the application (urgency badge, calendar reminder, read-aloud
text) receives the same verified assessment.

Rules (see README.md / backend/README.md for the full specification):
1. No actionable deadline in the letter -> ``unknown`` (nothing is guessed).
2. Overdue deadline (< 0 days), deadline within 7 days (<= 7 days), or explicit
   enforcement / fine mentioned in the letter or consequences -> ``high``.
3. Deadline in 8–30 days -> ``medium``.
4. Deadline more than 30 days away -> ``low``.
5. Deadline text that cannot be parsed into a date or day count (and no
   enforcement / fine) -> ``unknown`` (nothing is guessed).
"""

from collections.abc import Sequence
from datetime import date
import re
from typing import Literal

from app.schemas import UrgencyInfo

HIGH_URGENCY_MAX_DAYS = 7
MEDIUM_URGENCY_MAX_DAYS = 30

_SevereReason = Literal["enforcement", "fine"]

_MISSING_SENTINELS = {
    "",
    "brak",
    "brak terminu",
    "brak terminu w piśmie",
    "brak terminu w pismie",
    "brak w piśmie",
    "brak w pismie",
    "brak informacji",
    "brak informacji w piśmie",
    "brak informacji w pismie",
    "nie ma w piśmie",
    "nie ma w pismie",
    "nie podano w piśmie",
    "nie dotyczy",
    "none",
    "n/a",
    "no deadline",
    "no deadline in the letter",
    "missing in the letter",
    "not in the letter",
    "not specified in the letter",
    "немає терміну в листі",
    "немає в листі",
    "немає інформації в листі",
    "термін відсутній",
}

_MONTH_NUMBERS: dict[str, int] = {
    "stycznia": 1,
    "styczeń": 1,
    "styczen": 1,
    "january": 1,
    "jan": 1,
    "січня": 1,
    "lutego": 2,
    "luty": 2,
    "february": 2,
    "feb": 2,
    "лютого": 2,
    "marca": 3,
    "marzec": 3,
    "march": 3,
    "mar": 3,
    "березня": 3,
    "kwietnia": 4,
    "kwiecień": 4,
    "kwiecien": 4,
    "april": 4,
    "apr": 4,
    "квітня": 4,
    "maja": 5,
    "maj": 5,
    "may": 5,
    "травня": 5,
    "czerwca": 6,
    "czerwiec": 6,
    "june": 6,
    "jun": 6,
    "червня": 6,
    "lipca": 7,
    "lipiec": 7,
    "july": 7,
    "jul": 7,
    "липня": 7,
    "sierpnia": 8,
    "sierpień": 8,
    "sierpien": 8,
    "august": 8,
    "aug": 8,
    "серпня": 8,
    "września": 9,
    "wrzesnia": 9,
    "wrzesień": 9,
    "wrzesien": 9,
    "september": 9,
    "sep": 9,
    "вересня": 9,
    "października": 10,
    "pazdziernika": 10,
    "październik": 10,
    "pazdziernik": 10,
    "october": 10,
    "oct": 10,
    "жовтня": 10,
    "listopada": 11,
    "listopad": 11,
    "november": 11,
    "nov": 11,
    "листопада": 11,
    "grudnia": 12,
    "grudzień": 12,
    "grudzien": 12,
    "december": 12,
    "dec": 12,
    "грудня": 12,
}

_MONTH_PATTERN = "|".join(
    sorted((re.escape(name) for name in _MONTH_NUMBERS), key=len, reverse=True)
)

_ISO_DATE_RE = re.compile(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)")
_NUMERIC_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)")
_DAY_MONTH_YEAR_RE = re.compile(
    rf"(?<!\d)(\d{{1,2}})(?:st|nd|rd|th)?(?!\d)\s+({_MONTH_PATTERN})(?![^\W\d_])\s+(\d{{4}})(?!\d)",
    re.IGNORECASE,
)
_MONTH_DAY_YEAR_RE = re.compile(
    rf"(?<![^\W\d_])({_MONTH_PATTERN})(?![^\W\d_])\s+(\d{{1,2}})(?:st|nd|rd|th)?(?!\d),?\s+(\d{{4}})(?!\d)",
    re.IGNORECASE,
)

_IMMEDIATE_RE = re.compile(
    r"\b(?:niezwłocznie|niezwlocznie|natychmiast|bezzwłocznie|bezzwlocznie|od zaraz|immediately|негайно)\b",
    re.IGNORECASE,
)
_HOURS_RE = re.compile(
    r"(?<!\d)(\d{1,3})\s*(?:godzin\w*|hours?|годин\w*)\b",
    re.IGNORECASE,
)
_DAYS_RE = re.compile(
    r"(?<!\d)(\d{1,4})\s*(?:dni(?:ach|ami)?|dzień|dzien|dob[aęy]|dób|days?|дн(?:і|ів)?|день)\b",
    re.IGNORECASE,
)
_WEEKS_RE = re.compile(
    r"(?<!\d)(\d{1,3})\s*(?:tydzień|tydzien|tygodn\w*|weeks?|тиж\w*)\b",
    re.IGNORECASE,
)
_MONTHS_RE = re.compile(
    r"(?<!\d)(\d{1,3})\s*(?:miesiąc\w*|miesiac\w*|miesięc\w*|miesiec\w*|months?|місяц\w*)\b",
    re.IGNORECASE,
)
_YEARS_RE = re.compile(
    r"(?<!\d)(\d{1,2})\s*(?:rok\w*|lat\w*|years?|рік|рок\w*)\b",
    re.IGNORECASE,
)
_SINGLE_WEEK_RE = re.compile(
    r"\b(?:w\s+(?:ciągu|ciagu|terminie)\s+tygodnia|within\s+a\s+week)\b",
    re.IGNORECASE,
)
_SINGLE_MONTH_RE = re.compile(
    r"\b(?:w\s+(?:ciągu|ciagu|terminie)\s+(?:miesiąca|miesiaca)|within\s+a\s+month)\b",
    re.IGNORECASE,
)

_NEGATION_RE = re.compile(
    r"\b(?:brak|nie\s+ma|bez|nie\s+grozi|nie\s+grożą|nie\s+groza|nie\s+nakłada|nie\s+naklada|"
    r"nie\s+przewiduje|nie\s+dotyczy|nie\s+obejmuje|no|without|немає|без)\b",
    re.IGNORECASE,
)

_ENFORCEMENT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"egzekuc\w*", re.IGNORECASE),
    re.compile(r"\bkomornik\w*|\bkomornicz\w*", re.IGNORECASE),
    re.compile(
        r"\bzaj[ęe]ci\w*\s+(?:kont\w*|rachunk\w*|wynagrodz\w*|pensj\w*|maj[ąa]tk\w*|[śs]rodk\w*)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bprzymusow\w*\s+(?:[śs]ci[ąa]g\w*|dochodz\w*|wykon\w*)",
        re.IGNORECASE,
    ),
    re.compile(r"\bpost[ęe]powani\w*\s+s[ąa]dow\w*", re.IGNORECASE),
    re.compile(r"\bdrog[ęeaą]\s+s[ąa]dow\w*", re.IGNORECASE),
    re.compile(r"\bskierowani\w*\s+(?:sprawy\s+)?do\s+s[ąa]du\b", re.IGNORECASE),
    re.compile(r"\bwindykac\w*", re.IGNORECASE),
    re.compile(r"\btytu[łl]\w*\s+wykonawcz\w*", re.IGNORECASE),
    re.compile(r"\beksmisj\w*", re.IGNORECASE),
    re.compile(
        r"\b(?:enforcement|bailiff|garnishment|seizure|court\s+proceedings|debt\s+collection|lawsuit|eviction)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:виконавч\w*\s+провадж\w*|примусов\w*\s+стягнен\w*|арешт\w*\s+рахунк\w*|судов\w*\s+стягнен\w*)",
        re.IGNORECASE,
    ),
)

_FINE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bgrzywn\w*", re.IGNORECASE),
    re.compile(r"\bmandat\w*", re.IGNORECASE),
    re.compile(
        r"\bkar[aąey]\s+(?:pieni[ęe][żz]n\w*|finansow\w*|administracyjn\w*|porz[ąa]dkow\w*|umown\w*|grzywny)",
        re.IGNORECASE,
    ),
    re.compile(r"\bkar[aąey]\s+(?:do|w\s+wysoko[śs]ci)\b", re.IGNORECASE),
    re.compile(
        r"\bsankcj\w*\s+(?:finansow\w*|pieni[ęe][żz]n\w*|administracyjn\w*)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:fine|fines|monetary\s+penalty|financial\s+penalty|administrative\s+penalty)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bштраф\w*", re.IGNORECASE),
)

_REASON_TEMPLATES: dict[str, dict[str, str]] = {
    "pl": {
        "no_deadline": "W piśmie nie podano terminu, więc nie można określić pilności sprawy.",
        "unparseable_deadline": (
            "Termin w piśmie ({deadline}) nie podaje dokładnej daty ani liczby dni, "
            "więc pilność pozostaje nieokreślona."
        ),
        "overdue": "Termin wskazany w piśmie ({deadline}) już minął, dlatego sprawa jest pilna.",
        "short_and_enforcement": (
            "Termin jest krótki ({deadline}), a pismo wspomina o egzekucji lub działaniach przymusowych."
        ),
        "short_and_fine": (
            "Termin jest krótki ({deadline}), a pismo wspomina o karze lub grzywnie."
        ),
        "short_deadline": "Na działanie jest 7 dni lub mniej ({deadline}), dlatego sprawa jest pilna.",
        "enforcement": (
            "Pismo wspomina o egzekucji lub zajęciu w razie braku działania (termin: {deadline})."
        ),
        "fine": (
            "Pismo wspomina o karze lub grzywnie w razie braku działania (termin: {deadline})."
        ),
        "medium": (
            "Termin wynosi od 8 do 30 dni ({deadline}), więc warto zająć się sprawą w najbliższych tygodniach."
        ),
        "low": (
            "Termin jest odległy, powyżej 30 dni ({deadline}), więc sprawa ma niski priorytet."
        ),
    },
    "en": {
        "no_deadline": "The letter does not state a deadline, so the urgency cannot be determined.",
        "unparseable_deadline": (
            "The deadline in the letter ({deadline}) does not specify an exact date or number of days, "
            "so the urgency is unknown."
        ),
        "overdue": "The deadline stated in the letter ({deadline}) has already passed, so this matter is urgent.",
        "short_and_enforcement": (
            "The deadline is short ({deadline}) and the letter mentions enforcement action."
        ),
        "short_and_fine": (
            "The deadline is short ({deadline}) and the letter mentions a fine or penalty."
        ),
        "short_deadline": "There are 7 days or fewer to act ({deadline}), so this matter is urgent.",
        "enforcement": (
            "The letter mentions enforcement action if you do not act (deadline: {deadline})."
        ),
        "fine": (
            "The letter mentions a fine or penalty if you do not act (deadline: {deadline})."
        ),
        "medium": (
            "The deadline is between 8 and 30 days ({deadline}), so you should handle this within the next few weeks."
        ),
        "low": "The deadline is more than 30 days away ({deadline}), so the urgency is low.",
    },
    "uk": {
        "no_deadline": "У листі не вказано терміну, тому неможливо визначити терміновість справи.",
        "unparseable_deadline": (
            "Термін у листі ({deadline}) не містить точної дати або кількості днів, "
            "тому терміновість залишається невідомою."
        ),
        "overdue": "Термін, указаний у листі ({deadline}), уже минув, тому справа є терміновою.",
        "short_and_enforcement": (
            "Термін короткий ({deadline}), а в листі згадується примусове стягнення."
        ),
        "short_and_fine": (
            "Термін короткий ({deadline}), а в листі згадується штраф."
        ),
        "short_deadline": "На дії є 7 днів або менше ({deadline}), тому справа є терміновою.",
        "enforcement": (
            "У листі згадується примусове стягнення в разі бездіяльності (термін: {deadline})."
        ),
        "fine": (
            "У листі згадується штраф у разі бездіяльності (термін: {deadline})."
        ),
        "medium": (
            "Термін становить від 8 до 30 днів ({deadline}), тому варто вирішити справу найближчими тижнями."
        ),
        "low": "Термін настає більш ніж через 30 днів ({deadline}), тому терміновість низька.",
    },
}


def _normalize_marker(value: str | None) -> str:
    if not value:
        return ""
    return " ".join(value.strip().casefold().rstrip(".!?;:").split())


def is_missing_value(value: str | None) -> bool:
    """Return True if *value* is empty or a known 'missing in letter' placeholder."""
    return _normalize_marker(value) in _MISSING_SENTINELS


def _safe_date(year: int, month: int, day: int) -> date | None:
    if year < 1900 or year > 2100:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_calendar_date(text: str) -> date | None:
    """Extract a concrete calendar date from *text*, or return None if none is found."""
    hits: list[tuple[int, date]] = []

    for match in _ISO_DATE_RE.finditer(text):
        parsed = _safe_date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        if parsed is not None:
            hits.append((match.start(), parsed))

    for match in _NUMERIC_DATE_RE.finditer(text):
        parsed = _safe_date(int(match.group(3)), int(match.group(2)), int(match.group(1)))
        if parsed is not None:
            hits.append((match.start(), parsed))

    for match in _DAY_MONTH_YEAR_RE.finditer(text):
        month = _MONTH_NUMBERS.get(match.group(2).casefold())
        if month is not None:
            parsed = _safe_date(int(match.group(3)), month, int(match.group(1)))
            if parsed is not None:
                hits.append((match.start(), parsed))

    for match in _MONTH_DAY_YEAR_RE.finditer(text):
        month = _MONTH_NUMBERS.get(match.group(1).casefold())
        if month is not None:
            parsed = _safe_date(int(match.group(3)), month, int(match.group(2)))
            if parsed is not None:
                hits.append((match.start(), parsed))

    if not hits:
        return None

    hits.sort(key=lambda item: item[0])
    # Deduplicate overlapping matches at identical start positions.
    unique_dates: list[date] = []
    for _, parsed in hits:
        if not unique_dates or unique_dates[-1] != parsed:
            unique_dates.append(parsed)

    if len(unique_dates) == 1:
        return unique_dates[0]

    # When a single entry describes a range ("od X do Y" / "from X to Y"), use the end date.
    if re.search(r"\b(?:od|from)\b.+\b(?:do|to)\b", text, re.IGNORECASE):
        return unique_dates[-1]
    return min(unique_dates)


def parse_relative_days(text: str) -> int | None:
    """Extract a relative deadline in days (e.g. '7 dni od doręczenia' -> 7)."""
    if _IMMEDIATE_RE.search(text):
        return 0

    candidates: list[int] = []
    for match in _HOURS_RE.finditer(text):
        candidates.append(max(0, int(match.group(1)) // 24))
    for match in _DAYS_RE.finditer(text):
        candidates.append(int(match.group(1)))
    for match in _WEEKS_RE.finditer(text):
        candidates.append(int(match.group(1)) * 7)
    for match in _MONTHS_RE.finditer(text):
        candidates.append(int(match.group(1)) * 30)
    for match in _YEARS_RE.finditer(text):
        candidates.append(int(match.group(1)) * 365)

    if _SINGLE_WEEK_RE.search(text):
        candidates.append(7)
    if _SINGLE_MONTH_RE.search(text):
        candidates.append(30)

    if not candidates:
        return None
    return min(candidates)


def parse_deadline_days(deadline_text: str, reference_date: date) -> int | None:
    """Resolve *deadline_text* into days until deadline relative to *reference_date*.

    Prefers an explicit calendar date when present; otherwise parses a relative
    duration (days, weeks, months, or immediate phrasing). Returns ``None`` if
    neither is present so callers never guess.
    """
    parsed_date = parse_calendar_date(deadline_text)
    if parsed_date is not None:
        return (parsed_date - reference_date).days
    return parse_relative_days(deadline_text)


def _has_non_negated_match(text: str, patterns: tuple[re.Pattern[str], ...]) -> bool:
    for clause in re.split(r"[.!?;,\n]+", text):
        for pattern in patterns:
            for match in pattern.finditer(clause):
                prefix = clause[max(0, match.start() - 40) : match.start()]
                if not _NEGATION_RE.search(prefix):
                    return True
    return False


def detect_severe_consequence(
    consequences: str | None,
    letter_text: str = "",
) -> _SevereReason | None:
    """Detect whether the letter's consequences (or letter text) mention enforcement or a fine."""
    sources: list[str] = []
    if consequences and not is_missing_value(consequences):
        sources.append(consequences)
    if letter_text and letter_text.strip():
        sources.append(letter_text)

    for source in sources:
        if _has_non_negated_match(source, _ENFORCEMENT_PATTERNS):
            return "enforcement"
    for source in sources:
        if _has_non_negated_match(source, _FINE_PATTERNS):
            return "fine"
    return None


def _format_reason(language: str, key: str, deadline: str | None = None) -> str:
    lang = language if language in _REASON_TEMPLATES else "pl"
    template = _REASON_TEMPLATES[lang][key]
    return template.format(deadline=deadline or "")


def determine_urgency(
    deadlines: Sequence[str] | None,
    consequences: str | None = None,
    *,
    letter_text: str = "",
    language: str | None = "pl",
    reference_date: date | None = None,
) -> UrgencyInfo:
    """Deterministically calculate letter urgency from extracted deadlines and consequences.

    Args:
        deadlines: Deadline strings extracted from the letter.
        consequences: Consequence-of-inaction text extracted from the letter (US-21).
        letter_text: Optional original letter text used as fallback for enforcement/fine facts.
        language: Target language for the one-sentence reason (``pl``, ``en``, or ``uk``).
        reference_date: Date used to measure days until calendar dates (defaults to today).
    """
    lang = (language or "pl").strip().lower()
    if lang not in _REASON_TEMPLATES:
        lang = "pl"

    today = reference_date or date.today()
    actionable_deadlines = [
        item.strip()
        for item in (deadlines or [])
        if isinstance(item, str) and item.strip() and not is_missing_value(item)
    ]

    # Rule 1: No deadline in the letter -> always "unknown", nothing is guessed.
    if not actionable_deadlines:
        return UrgencyInfo(
            level="unknown",
            reason=_format_reason(lang, "no_deadline"),
            deadline=None,
        )

    # Parse all actionable deadlines and pick the most urgent (smallest day count).
    parsed_entries: list[tuple[int, str]] = []
    for entry in actionable_deadlines:
        days = parse_deadline_days(entry, today)
        if days is not None:
            parsed_entries.append((days, entry))

    severe_reason = detect_severe_consequence(consequences, letter_text=letter_text)

    if not parsed_entries:
        chosen_deadline = actionable_deadlines[0]
        if severe_reason is not None:
            return UrgencyInfo(
                level="high",
                reason=_format_reason(lang, severe_reason, deadline=chosen_deadline),
                deadline=chosen_deadline,
            )
        return UrgencyInfo(
            level="unknown",
            reason=_format_reason(lang, "unparseable_deadline", deadline=chosen_deadline),
            deadline=chosen_deadline,
        )

    min_days, chosen_deadline = min(parsed_entries, key=lambda item: item[0])

    # Rule 2: Overdue, within 7 days, or enforcement/fine -> "high".
    if min_days < 0:
        return UrgencyInfo(
            level="high",
            reason=_format_reason(lang, "overdue", deadline=chosen_deadline),
            deadline=chosen_deadline,
        )

    if min_days <= HIGH_URGENCY_MAX_DAYS:
        if severe_reason == "enforcement":
            reason_key = "short_and_enforcement"
        elif severe_reason == "fine":
            reason_key = "short_and_fine"
        else:
            reason_key = "short_deadline"
        return UrgencyInfo(
            level="high",
            reason=_format_reason(lang, reason_key, deadline=chosen_deadline),
            deadline=chosen_deadline,
        )

    if severe_reason is not None:
        return UrgencyInfo(
            level="high",
            reason=_format_reason(lang, severe_reason, deadline=chosen_deadline),
            deadline=chosen_deadline,
        )

    # Rule 3: 8 to 30 days -> "medium".
    if min_days <= MEDIUM_URGENCY_MAX_DAYS:
        return UrgencyInfo(
            level="medium",
            reason=_format_reason(lang, "medium", deadline=chosen_deadline),
            deadline=chosen_deadline,
        )

    # Rule 4: More than 30 days -> "low".
    return UrgencyInfo(
        level="low",
        reason=_format_reason(lang, "low", deadline=chosen_deadline),
        deadline=chosen_deadline,
    )
