import { Verbalizer } from "verbalis/core";
import { language as english } from "verbalis/en";
import { language as polish } from "verbalis/pl";

const readers = { en: new Verbalizer(english()), pl: new Verbalizer(polish()) };

export function normalizeReverbText(text: string, language: "en" | "pl") {
  // Read reference numbers like AB-1234/26 digit by digit, including separators.
  const expanded = text.replace(/\b[A-Z]{2,}[-/]\d+(?:[-/]\d+)*\b/g, (code) =>
    [...code]
      .map((character) => {
        if (character === "-") return language === "pl" ? "myślnik" : "dash";
        if (character === "/") return language === "pl" ? "ukośnik" : "slash";
        return character;
      })
      .join(" "),
  );
  return readers[language].process(expanded);
}
