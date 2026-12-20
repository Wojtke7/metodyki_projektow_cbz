"""Presidio recognizers and anonymization for Polish document identifiers."""

from collections.abc import Callable
from dataclasses import dataclass
import re

try:
    from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer, RecognizerRegistry
    from presidio_analyzer.context_aware_enhancers.context_aware_enhancer import ContextAwareEnhancer
    from presidio_analyzer.entity_recognizer import EntityRecognizer
    from presidio_analyzer.nlp_engine import NlpArtifacts, NoOpNlpEngine
    from presidio_analyzer.recognizer_result import RecognizerResult
    from presidio_analyzer.predefined_recognizers.generic import (
        CreditCardRecognizer,
        CryptoRecognizer,
        IpRecognizer,
        MacAddressRecognizer,
    )
    from presidio_anonymizer import AnonymizerEngine
    from presidio_anonymizer.entities import OperatorConfig
    _PRESIDIO_AVAILABLE = True
except ImportError:
    _PRESIDIO_AVAILABLE = False

_PESEL_PATTERN = r"(?<![A-Za-z0-9+])[0-9](?:[ -]?[0-9]){10}(?![A-Za-z0-9])"
_PESEL_LABEL_PATTERN = re.compile(r"\bPESEL\b\s*[:#-]?\s*$", re.IGNORECASE)
_PHONE_CONTEXT_PATTERN = re.compile(
    r"(?:\btel\.?|\btelefon|\bkom\.?|\bfax|\binfolinia|\+\s*)\s*[:#-]?\s*$",
    re.IGNORECASE,
)
_NIP_PATTERN = r"(?<![A-Za-z0-9])[0-9](?:[ -]?[0-9]){9}(?![A-Za-z0-9])"
_NIP_LABEL_PATTERN = re.compile(r"\bNIP\b\s*[:#-]?\s*$", re.IGNORECASE)
_REGON_PATTERN = r"(?<![A-Za-z0-9])(?:[0-9](?:[ -]?[0-9]){13}|[0-9](?:[ -]?[0-9]){8})(?![A-Za-z0-9])"
_REGON_LABEL_PATTERN = re.compile(r"\bREGON\b\s*[:#-]?\s*$", re.IGNORECASE)
_ID_CARD_PATTERN = r"(?<![A-Za-z0-9])[A-Z]{3}[ -]?[0-9]{6}(?![A-Za-z0-9])"
_PASSPORT_PATTERN = r"(?<![A-Za-z0-9])[A-Z]{2}[ -]?[0-9]{7}(?![A-Za-z0-9])"
_ID_CARD_EXCLUDED_PREFIXES = {"PLN", "EUR", "USD", "GBP", "CHF", "KRS", "NIP", "VAT"}
_BANK_ACCOUNT_SPAN_REGEX = re.compile(
    r"(?<![A-Za-z0-9])(?:[A-Z]{2}[ \t]?)?[0-9]{2}(?:[ \t]?[0-9]{4}){6}(?![A-Za-z0-9])"
)

_PL_UPPER = "A-ZĄĆĘŁŃÓŚŹŻ"
_PL_LOWER = "a-ząćęłńóśźż"
_NAME_PART = rf"[{_PL_UPPER}][{_PL_LOWER}]{{1,}}(?:-[{_PL_UPPER}][{_PL_LOWER}]{{1,}})?"
_FULL_NAME = rf"({_NAME_PART}(?:[ \t]+{_NAME_PART}){{1,2}})"

_PERSON_PREFIX_PATTERNS = (
    # Salutations / honorifics (same line or immediate next line, e.g. "Szanowny Pan\nPiotr Wiśniewski")
    re.compile(
        rf"(?<!\w)(?:(?:Szanown[ya]\s+)?(?:Pan[aiu]?|Państwo)(?:[ \t]+|[ \t]*\r?\n[ \t]*)){_FULL_NAME}\b"
    ),
    # Academic / professional titles before names (e.g. "mgr Adam Przykładowy", "mgr inż. Anna Kowalska")
    re.compile(
        rf"(?<!\w)(?:(?:prof\.|dr\s+hab\.|dr|mgr\s+inż\.|mgr|inż\.|lic\.|adw\.|r\.\s*pr\.|lek\.)[ \t]+){_FULL_NAME}\b"
    ),
    # Explicit recipient/party labels (same line or immediate next line)
    re.compile(
        rf"(?<!\w)(?i:Imię\s+i\s+nazwisko|Adresat|Odbiorca|Płatnik(?:\s+składek)?|Podatnik|Dłużnik|Wnioskodawca|Ubezpieczony|Wierzyciel|Strona|Klient)[ \t]*:[ \t]*(?:\r?\n[ \t]*)?{_FULL_NAME}\b"
    ),
    # Signature name following a closing salutation (e.g. "Z poważaniem,\n\nAnna Nowak")
    re.compile(
        rf"(?<!\w)(?i:Z\s+poważaniem|Z\s+wyrazami\s+szacunku)[ \t]*,?[ \t]*(?:\r?\n[ \t]*){{1,2}}{_FULL_NAME}(?=[ \t]*(?:\r?\n|$))"
    ),
    # Standalone full-name line immediately followed by an address or PESEL (e.g. two-column PDF table)
    re.compile(
        rf"(?:^|\r?\n)[ \t]*{_FULL_NAME}[ \t]*\r?\n[ \t]*(?=(?i:ul\.|al\.|os\.|pl\.|PESEL\b)|\d{{2}}-\d{{3}}[ \t]+)"
    ),
)

_PERSON_STOPWORDS = {
    "administracja",
    "bank",
    "biuro",
    "centrum",
    "departament",
    "drugi",
    "dyrektor",
    "dziękujemy",
    "fikcyjna",
    "fikcyjne",
    "fikcyjny",
    "firma",
    "informacja",
    "informujemy",
    "kancelaria",
    "kliencie",
    "klient",
    "ministerstwo",
    "naczelnik",
    "oddział",
    "pan",
    "pana",
    "pani",
    "panie",
    "panu",
    "państwo",
    "pierwszy",
    "polska",
    "polski",
    "prezes",
    "prosimy",
    "rzeczpospolita",
    "spółka",
    "szanowna",
    "szanowny",
    "sąd",
    "towarzystwo",
    "urząd",
    "wydział",
    "wzywamy",
    "zakład",
    "zarząd",
    "zespół",
    "zgodnie",
}

_STREET_WORD = rf"(?:[{_PL_UPPER}{_PL_LOWER}0-9]+(?:\.|-[{_PL_UPPER}{_PL_LOWER}0-9]+)?)"
_STREET_LINE = (
    rf"(?<!\w)(?:ul\.|al\.|os\.|pl\.)[ \t]+"
    rf"{_STREET_WORD}(?:[ \t]+{_STREET_WORD}){{0,4}}[ \t]+"
    rf"\d+[A-Za-z]?(?:/\d+[A-Za-z]?)?"
    rf"(?:[ \t]+(?:m\.|lok\.|mieszk\.)[ \t]*\d+[A-Za-z]?)?"
)
_POSTAL_CITY = (
    rf"(?<![A-Za-z0-9-])\d{{2}}-\d{{3}}[ \t]+"
    rf"[{_PL_UPPER}][{_PL_LOWER}]+(?:[ -][{_PL_UPPER}][{_PL_LOWER}]+){{0,2}}\b"
)
_ADDRESS_PATTERN = (
    rf"(?:{_STREET_LINE}(?:[ \t]*,[ \t]*|[ \t]*\r?\n[ \t]*){_POSTAL_CITY}"
    rf"|{_STREET_LINE}"
    rf"|{_POSTAL_CITY})"
)
_ADDRESS_REGEX = re.compile(_ADDRESS_PATTERN)

_PLACEHOLDERS = {
    "PESEL": "[PESEL]",
    "NIP": "[NIP]",
    "REGON": "[REGON]",
    "PERSON": "[PERSON]",
    "ADDRESS": "[ADDRESS]",
    "ID_CARD": "[ID CARD]",
    "PASSPORT": "[PASSPORT]",
    "CREDIT_CARD": "[CREDIT CARD]",
    "IP_ADDRESS": "[IP ADDRESS]",
    "MAC_ADDRESS": "[MAC ADDRESS]",
    "CRYPTO": "[CRYPTO]",
}


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def _is_pesel(value: str) -> bool:
    digits = _digits(value)
    if len(digits) != 11:
        return False
    month = int(digits[2:4]) % 20
    day = int(digits[4:6])
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return False
    weights = (1, 3, 7, 9, 1, 3, 7, 9, 1, 3)
    checksum = sum(int(digit) * weight for digit, weight in zip(digits[:10], weights))
    return (10 - checksum % 10) % 10 == int(digits[10])


def _is_valid_or_labeled_pesel(text: str, start: int, end: int) -> bool:
    value = text[start:end]
    context = text[max(0, start - 24) : start]
    if _PESEL_LABEL_PATTERN.search(context) is not None:
        return True
    if _PHONE_CONTEXT_PATTERN.search(context) is not None:
        return False
    return _is_pesel(value)


def _is_valid_id_card(value: str) -> bool:
    prefix = value[:3].upper()
    if prefix in _ID_CARD_EXCLUDED_PREFIXES and (" " in value or "-" in value):
        return False
    return True


def _is_nip(value: str) -> bool:
    digits = _digits(value)
    if len(digits) != 10:
        return False
    weights = (6, 5, 7, 2, 3, 4, 5, 6, 7)
    checksum = sum(int(digit) * weight for digit, weight in zip(digits[:9], weights)) % 11
    return checksum != 10 and checksum == int(digits[9])


def _is_valid_or_labeled_nip(text: str, start: int, end: int) -> bool:
    value = text[start:end]
    context = text[max(0, start - 24) : start]
    return _is_nip(value) or _NIP_LABEL_PATTERN.search(context) is not None


def _is_regon9(digits: str) -> bool:
    if len(digits) != 9:
        return False
    weights = (8, 9, 2, 3, 4, 5, 6, 7)
    checksum = sum(int(digit) * weight for digit, weight in zip(digits[:8], weights)) % 11
    return (0 if checksum == 10 else checksum) == int(digits[8])


def _is_regon14(digits: str) -> bool:
    if len(digits) != 14 or not _is_regon9(digits[:9]):
        return False
    weights = (2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8)
    checksum = sum(int(digit) * weight for digit, weight in zip(digits[:13], weights)) % 11
    return (0 if checksum == 10 else checksum) == int(digits[13])


def _is_valid_or_labeled_regon(text: str, start: int, end: int) -> bool:
    value = text[start:end]
    digits = _digits(value)
    context = text[max(0, start - 24) : start]
    if _REGON_LABEL_PATTERN.search(context) is not None:
        return len(digits) in (9, 14)
    # Require explicit label for 9-digit numbers so phone numbers/amounts are never masked.
    return len(digits) == 14 and digits == value and _is_regon14(digits)


def _is_likely_person_name(name: str) -> bool:
    words = name.split()
    if len(words) < 2 or len(words) > 3:
        return False
    lowered = [word.lower() for word in words]
    if lowered[0] in _PERSON_STOPWORDS:
        return False
    return not any(word in _PERSON_STOPWORDS for word in lowered)


def _find_person_spans(text: str) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    for pattern in _PERSON_PREFIX_PATTERNS:
        for match in pattern.finditer(text):
            name = match.group(1)
            if _is_likely_person_name(name):
                spans.append((match.start(1), match.end(1)))

    # Deduplicate overlapping person spans, preferring longer matches
    spans.sort(key=lambda item: (item[0], -(item[1] - item[0])))
    merged: list[tuple[int, int]] = []
    for start, end in spans:
        if merged and start < merged[-1][1]:
            continue
        merged.append((start, end))
    return merged


if _PRESIDIO_AVAILABLE:
    class _PolishPatternRecognizer(PatternRecognizer):
        def __init__(
            self,
            entity: str,
            pattern: str,
            validator: Callable[[str], bool] | None = None,
            span_validator: Callable[[str, int, int], bool] | None = None,
        ) -> None:
            self._validator = validator
            self._span_validator = span_validator
            super().__init__(
                supported_entity=entity,
                supported_language="pl",
                patterns=[Pattern(name=f"{entity.lower()}_pattern", regex=pattern, score=1.0)],
            )

        def validate_result(self, pattern_text: str) -> bool | None:
            if self._validator is None:
                return None
            return self._validator(pattern_text)

        def analyze(
            self,
            text: str,
            entities: list[str],
            nlp_artifacts: NlpArtifacts | None = None,
            regex_flags: int | None = None,
        ) -> list[RecognizerResult]:
            results = super().analyze(text, entities, nlp_artifacts, regex_flags)
            if self._span_validator is None:
                return results
            return [
                result
                for result in results
                if self._span_validator(text, result.start, result.end)
            ]


    class _PolishPersonRecognizer(EntityRecognizer):
        def __init__(self) -> None:
            super().__init__(
                supported_entities=["PERSON"],
                supported_language="pl",
                name="PolishPersonRecognizer",
            )

        def load(self) -> None:
            return None

        def analyze(
            self,
            text: str,
            entities: list[str],
            nlp_artifacts: NlpArtifacts | None = None,
        ) -> list[RecognizerResult]:
            if "PERSON" not in entities:
                return []
            return [
                RecognizerResult(
                    entity_type="PERSON",
                    start=start,
                    end=end,
                    score=1.0,
                )
                for start, end in _find_person_spans(text)
            ]


    def _create_analyzer() -> AnalyzerEngine:
        recognizers = [
            _PolishPatternRecognizer(
                "PESEL",
                _PESEL_PATTERN,
                span_validator=_is_valid_or_labeled_pesel,
            ),
            _PolishPatternRecognizer(
                "NIP",
                _NIP_PATTERN,
                span_validator=_is_valid_or_labeled_nip,
            ),
            _PolishPatternRecognizer(
                "REGON",
                _REGON_PATTERN,
                span_validator=_is_valid_or_labeled_regon,
            ),
            _PolishPersonRecognizer(),
            _PolishPatternRecognizer("ADDRESS", _ADDRESS_PATTERN),
            _PolishPatternRecognizer("ID_CARD", _ID_CARD_PATTERN, validator=_is_valid_id_card),
            _PolishPatternRecognizer("PASSPORT", _PASSPORT_PATTERN),
            CreditCardRecognizer(supported_language="pl"),
            IpRecognizer(supported_language="pl"),
            MacAddressRecognizer(supported_language="pl"),
            CryptoRecognizer(supported_language="pl"),
        ]
        registry = RecognizerRegistry(recognizers=recognizers, supported_languages=["pl"])
        nlp_engine = NoOpNlpEngine(models=[{"lang_code": "pl", "model_name": "no_op"}])
        return AnalyzerEngine(
            registry=registry,
            nlp_engine=nlp_engine,
            supported_languages=["pl"],
            context_aware_enhancer=_NoContextEnhancer(),
        )


    class _NoContextEnhancer(ContextAwareEnhancer):
        def __init__(self) -> None:
            super().__init__(
                context_similarity_factor=0,
                min_score_with_context_similarity=0,
                context_prefix_count=0,
                context_suffix_count=0,
            )

        def enhance_using_context(
            self,
            text: str,
            raw_results: list[RecognizerResult],
            nlp_artifacts: NlpArtifacts,
            recognizers: list[EntityRecognizer],
            context: list[str] | None = None,
        ) -> list[RecognizerResult]:
            return raw_results


    _ANALYZER = _create_analyzer()
    _ANONYMIZER = AnonymizerEngine()
    _OPERATORS = {
        entity: OperatorConfig("replace", {"new_value": placeholder})
        for entity, placeholder in _PLACEHOLDERS.items()
    }


@dataclass(frozen=True)
class RedactionResult:
    """Result of masking personal identifiers in a document."""

    text: str
    masked_entities: list[str]
    placeholders: list[str]
    masked_count: int

    @property
    def hidden(self) -> bool:
        return self.masked_count > 0 and len(self.masked_entities) > 0


def _order_entities(entity_types: set[str]) -> list[str]:
    canonical_order = list(_PLACEHOLDERS)
    ordered = [entity for entity in canonical_order if entity in entity_types]
    extras = sorted(entity_types - set(canonical_order))
    return ordered + extras


def _regex_fallback_redact(text: str) -> RedactionResult:
    spans: list[tuple[int, int, str]] = []

    for match in re.finditer(_PESEL_PATTERN, text):
        if _is_valid_or_labeled_pesel(text, match.start(), match.end()):
            spans.append((match.start(), match.end(), "PESEL"))

    for match in re.finditer(_NIP_PATTERN, text):
        if _is_valid_or_labeled_nip(text, match.start(), match.end()):
            spans.append((match.start(), match.end(), "NIP"))

    for match in re.finditer(_REGON_PATTERN, text):
        if _is_valid_or_labeled_regon(text, match.start(), match.end()):
            spans.append((match.start(), match.end(), "REGON"))

    for start, end in _find_person_spans(text):
        spans.append((start, end, "PERSON"))

    for match in _ADDRESS_REGEX.finditer(text):
        spans.append((match.start(), match.end(), "ADDRESS"))

    for match in re.finditer(_ID_CARD_PATTERN, text):
        if _is_valid_id_card(match.group(0)):
            spans.append((match.start(), match.end(), "ID_CARD"))

    for match in re.finditer(_PASSPORT_PATTERN, text):
        spans.append((match.start(), match.end(), "PASSPORT"))

    if not spans:
        return RedactionResult(
            text=text,
            masked_entities=[],
            placeholders=[],
            masked_count=0,
        )

    # Resolve overlaps by preferring earlier start, then longer span
    spans.sort(key=lambda item: (item[0], -(item[1] - item[0])))
    non_overlapping: list[tuple[int, int, str]] = []
    for span in spans:
        if non_overlapping and span[0] < non_overlapping[-1][1]:
            continue
        non_overlapping.append(span)

    parts: list[str] = []
    cursor = 0
    entity_types: set[str] = set()
    for start, end, entity in non_overlapping:
        parts.append(text[cursor:start])
        parts.append(_PLACEHOLDERS[entity])
        entity_types.add(entity)
        cursor = end
    parts.append(text[cursor:])
    redacted = "".join(parts)

    if redacted == text:
        return RedactionResult(
            text=redacted,
            masked_entities=[],
            placeholders=[],
            masked_count=0,
        )

    ordered_entities = _order_entities(entity_types)
    placeholders = [_PLACEHOLDERS[entity] for entity in ordered_entities]
    return RedactionResult(
        text=redacted,
        masked_entities=ordered_entities,
        placeholders=placeholders,
        masked_count=len(non_overlapping),
    )


def _inside_bank_account(start: int, end: int, account_spans: list[tuple[int, int]]) -> bool:
    return any(acc_start <= start and end <= acc_end for acc_start, acc_end in account_spans)


def redact_pii_with_details(text: str) -> RedactionResult:
    """Detect supported identifiers and return redacted text with redaction metadata."""
    if _PRESIDIO_AVAILABLE:
        results = _ANALYZER.analyze(
            text=text,
            entities=list(_PLACEHOLDERS),
            language="pl",
        )
        account_spans = [
            (match.start(), match.end())
            for match in _BANK_ACCOUNT_SPAN_REGEX.finditer(text)
        ]
        if account_spans:
            results = [
                result
                for result in results
                if not _inside_bank_account(result.start, result.end, account_spans)
            ]
        anonymized = _ANONYMIZER.anonymize(
            text=text,
            analyzer_results=results,
            operators=_OPERATORS,
        )
        if not anonymized.items or anonymized.text == text:
            return RedactionResult(
                text=anonymized.text,
                masked_entities=[],
                placeholders=[],
                masked_count=0,
            )

        entity_types = {item.entity_type for item in anonymized.items if item.entity_type}
        ordered_entities = _order_entities(entity_types)
        placeholders = [
            _PLACEHOLDERS[entity]
            for entity in ordered_entities
            if entity in _PLACEHOLDERS
        ]
        return RedactionResult(
            text=anonymized.text,
            masked_entities=ordered_entities,
            placeholders=placeholders,
            masked_count=len(anonymized.items),
        )

    return _regex_fallback_redact(text)


def redact_pii(text: str) -> str:
    """Detect supported identifiers with Presidio and replace them with placeholders."""
    return redact_pii_with_details(text).text
