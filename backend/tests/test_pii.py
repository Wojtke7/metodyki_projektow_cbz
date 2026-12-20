"""Tests for masking personal identifiers before AI processing."""

from pathlib import Path

from app.pii import redact_pii, redact_pii_with_details


def test_masks_valid_pesel_and_labeled_invalid_checksum():
    assert redact_pii("PESEL: 44051400006") == "PESEL: [PESEL]"
    assert redact_pii("PESEL: 44051400007") == "PESEL: [PESEL]"
    assert redact_pii("44051400007") == "44051400007"
    assert redact_pii("Nr PESEL: 85041200019") == "Nr PESEL: [PESEL]"


def test_masks_nip_id_card_and_passport():
    text = "NIP 8567346215, dowód ABC123456, paszport AB1234567"

    assert redact_pii(text) == (
        "NIP [NIP], dowód [ID CARD], paszport [PASSPORT]"
    )


def test_does_not_mask_phone_account_numbers_iban_or_email():
    account = "04000000000000000000000000"
    grouped_account = "04 0000 0000 0000 0000 0000 0000"
    text = (
        f"tel. +48 501 234 567, konto {account}, "
        f"konto {grouped_account}, IBAN PL{account}, a@firma.pl"
    )

    assert redact_pii(text) == text


def test_does_not_mask_invalid_account_numbers_amounts_or_dates():
    text = "Kwota 1 308,00 zł, suma 123 456 789 zł, data 21.11.2026, konto 04000000000000000000000001."

    assert redact_pii(text) == text


def test_masks_additional_presidio_entities():
    text = (
        "Karta 4111111111111111, IP 192.168.1.10, "
        "MAC 00:1A:2B:3C:4D:5E, portfel 1BoatSLRHtKNngkdXEeobR76b53LETtpyT."
    )

    assert redact_pii(text) == (
        "Karta [CREDIT CARD], IP [IP ADDRESS], "
        "MAC [MAC ADDRESS], portfel [CRYPTO]."
    )


def test_does_not_mask_urls():
    text = "Więcej informacji na stronie https://example.com/info oraz www.gov.pl."
    assert redact_pii(text) == text


def test_redact_pii_with_details_reports_hidden_entities_and_placeholders():
    result = redact_pii_with_details(
        "PESEL: 44051400006, NIP 8567346215, dowód ABC123456, drugi PESEL: 85041200019."
    )

    assert result.hidden is True
    assert result.masked_entities == ["PESEL", "NIP", "ID_CARD"]
    assert result.placeholders == ["[PESEL]", "[NIP]", "[ID CARD]"]
    assert result.masked_count == 4
    assert result.text == (
        "PESEL: [PESEL], NIP [NIP], dowód [ID CARD], drugi PESEL: [PESEL]."
    )


def test_redact_pii_with_details_reports_nothing_hidden_for_clean_letter():
    text = "Prosimy o wpłatę 1 308,00 zł do 30.11.2026 na rachunek PL 00 1010 0055 2222 0000 8501 0100."
    result = redact_pii_with_details(text)

    assert result.hidden is False
    assert result.masked_entities == []
    assert result.placeholders == []
    assert result.masked_count == 0
    assert result.text == text


def test_redact_pii_with_details_on_sample_letter_with_pesel_and_bank_account():
    sample_path = (
        Path(__file__).resolve().parents[2]
        / "samples"
        / "01_urzad_skarbowy_upomnienie.txt"
    )
    sample_text = sample_path.read_text(encoding="utf-8")

    result = redact_pii_with_details(sample_text)

    assert result.hidden is True
    assert result.masked_entities == ["PESEL", "NIP", "PERSON", "ADDRESS"]
    assert result.placeholders == ["[PESEL]", "[NIP]", "[PERSON]", "[ADDRESS]"]
    assert "85010100000" not in result.text
    assert "123-456-78-90" not in result.text
    assert "Jan Kowalski" not in result.text
    assert "Fikcyjna 12" not in result.text
    assert "[PESEL]" in result.text
    assert "[NIP]" in result.text
    assert "[PERSON]" in result.text
    assert "[ADDRESS]" in result.text
    assert "PL 00 1010 0055 2222 0000 8501 0100" in result.text


def test_masks_regon_person_and_address_on_zus_sample_letter():
    sample_path = (
        Path(__file__).resolve().parents[2]
        / "samples"
        / "02_zus_zawiadomienie_o_niedoplacie.txt"
    )
    sample_text = sample_path.read_text(encoding="utf-8")

    result = redact_pii_with_details(sample_text)

    assert result.hidden is True
    assert result.masked_entities == ["NIP", "REGON", "PERSON", "ADDRESS"]
    assert result.placeholders == ["[NIP]", "[REGON]", "[PERSON]", "[ADDRESS]"]
    assert "987-654-32-10" not in result.text
    assert "123456789" not in result.text
    assert "Anna Nowakowska" not in result.text
    assert "Katarzyna Wzorcowa" not in result.text
    assert "ul. Testowa 20" not in result.text
    assert "02-600 Warszawa" not in result.text
    assert "Zakład Ubezpieczeń Społecznych" in result.text
    assert "PL 88 1010 0000 0000 9876 5432 1000" in result.text
    assert "430,50 zł" in result.text


def test_masks_labeled_regon_and_valid_14_digit_regon_without_affecting_phones():
    assert redact_pii("REGON: 123456789") == "REGON: [REGON]"
    assert redact_pii("REGON 12345678512347") == "REGON [REGON]"
    assert redact_pii("tel. +48 501 234 567") == "tel. +48 501 234 567"
    assert redact_pii("Infolinia: 800 000 000") == "Infolinia: 800 000 000"


def test_masks_person_names_and_addresses_without_false_positives():
    text = (
        "Szanowny Pan\nPiotr Wiśniewski\nul. Kwiatowa 8 m. 2\n30-001 Kraków\n"
        "Szanowny Kliencie, wzywamy Pana do zapłaty."
    )
    assert redact_pii(text) == (
        "Szanowny Pan\n[PERSON]\n[ADDRESS]\n"
        "Szanowny Kliencie, wzywamy Pana do zapłaty."
    )


def test_masks_id_card_with_space_and_does_not_misclassify_phone_as_pesel_or_iban_as_card():
    text = (
        "Jan Testowy-Kowalski\n"
        "ul. Fikcyjna 15 m. 8, 32-540 Trzebinia\n"
        "PESEL: 85041200019\n"
        "Dowód osobisty: AAA 000123\n"
        "Tel.: +48 22 000 00 00\n"
        "Rachunek: PL 61 1090 1014 0000 0712 1981 2874\n"
        "Z poważaniem,\n\nAnna Nowak"
    )
    result = redact_pii_with_details(text)

    assert result.masked_entities == ["PESEL", "PERSON", "ADDRESS", "ID_CARD"]
    assert result.text == (
        "[PERSON]\n"
        "[ADDRESS]\n"
        "PESEL: [PESEL]\n"
        "Dowód osobisty: [ID CARD]\n"
        "Tel.: +48 22 000 00 00\n"
        "Rachunek: PL 61 1090 1014 0000 0712 1981 2874\n"
        "Z poważaniem,\n\n[PERSON]"
    )
