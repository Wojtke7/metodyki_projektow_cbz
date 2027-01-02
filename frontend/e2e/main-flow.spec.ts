import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const payloadLog = path.resolve(
  import.meta.dirname,
  "..",
  "test-results",
  "ai-payloads.jsonl",
);
const fictionalLetter =
  "Imię i nazwisko: Jan Kowalski. PESEL: 85041200019. " +
  "Termin płatności upływa 30 listopada 2026 roku. Kwota: 430,50 zł.";

function clearPayloadLog() {
  fs.rmSync(payloadLog, { force: true });
}

function readAiPayloads(): string[] {
  expect(fs.existsSync(payloadLog), "payload log from the E2E backend").toBe(true);
  return fs
    .readFileSync(payloadLog, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line).contents as string);
}

function assertPersonalDataWasMasked(payloads: string[]) {
  expect(payloads.length).toBeGreaterThanOrEqual(2);
  for (const payload of payloads) {
    expect(payload).not.toContain("Jan Kowalski");
    expect(payload).not.toContain("85041200019");
  }
  expect(payloads.join("\n")).toContain("[PERSON]");
  expect(payloads.join("\n")).toContain("[PESEL]");
}

async function assertExplanation(page: Page) {
  await expect(page.getByText("Przedawnia się zobowiązanie podatkowe.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("430,50 zł").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("30 listopada 2026 roku").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText("Urząd informuje o płatności i wskazuje termin wykonania działania."),
  ).toBeVisible();
}

test("main file path explains a fictional letter and answers a follow-up", async ({
  page,
}) => {
  clearPayloadLog();
  await page.goto("/");

  await page.locator('input[type="file"]').setInputFiles({
    name: "pisma-testowe.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(fictionalLetter),
  });
  await page
    .getByRole("button", { name: "Wyjaśnij dokumenty" })
    .first()
    .click();

  await assertExplanation(page);

  await page
    .getByRole("textbox", { name: "Zapytaj o dokumenty" })
    .fill("Jaki PESEL ma Imię i nazwisko: Jan Kowalski?");
  await page
    .getByRole("button", { name: "Wyślij pytanie" })
    .click();

  await expect(
    page.getByText("Termin płatności to 30 listopada 2026 roku."),
  ).toBeVisible();
  assertPersonalDataWasMasked(readAiPayloads());
});

test("pasted text follows the same explanation and question flow", async ({
  page,
}) => {
  clearPayloadLog();
  await page.goto("/");

  await page.getByRole("button", { name: "Wklej tekst" }).click();
  await page
    .getByLabel("Tekst pisma")
    .fill(fictionalLetter);
  await page
    .getByRole("button", { name: "Wyjaśnij tekst" })
    .click();

  await assertExplanation(page);

  await page
    .getByRole("textbox", { name: "Zapytaj o dokumenty" })
    .fill("Jaki PESEL ma Imię i nazwisko: Jan Kowalski?");
  await page
    .getByRole("button", { name: "Wyślij pytanie" })
    .click();

  await expect(
    page.getByText("Termin płatności to 30 listopada 2026 roku."),
  ).toBeVisible();
  assertPersonalDataWasMasked(readAiPayloads());
});
