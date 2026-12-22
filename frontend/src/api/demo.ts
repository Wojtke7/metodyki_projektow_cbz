import type { Language } from "@/translations";
import type { DocumentExplanation, DocumentQuestionAnswer } from "./explain";

const source_passages = [
  "Opłata dodatkowa wynosi 120,00 zł.",
  "Należy ją wnieść w terminie 7 dni od doręczenia tego wezwania.",
];

export const notice = new File(
  [
    "Zarząd Fikcyjnej Strefy Parkowania\nWezwanie do wniesienia opłaty\n\n",
    "Podczas kontroli nie stwierdzono ważnego biletu parkingowego.\n",
    source_passages.join("\n"),
  ],
  "demo-parking.txt",
  { type: "text/plain" },
);

export const explanations: Record<Language, DocumentExplanation> = {
  pl: {
    summary: "Masz do zapłaty 120 zł za parkowanie bez ważnego biletu.",
    explanation: "Masz 7 dni na zapłatę od dnia odbioru pisma.",
    action_checklist: [
      "Sprawdź datę odbioru pisma.",
      "Zapłać i zachowaj potwierdzenie.",
    ],
    deadlines: ["7 dni od odbioru pisma"],
    amount: "120 zł",
    source_passages,
    disclaimer: "To fikcyjne wezwanie.",
  },
  en: {
    summary: "You owe 120 Polish zlotys for parking without a valid ticket.",
    explanation: "You have 7 days to pay after receiving the notice.",
    action_checklist: [
      "Check when you received the notice.",
      "Pay and keep the receipt.",
    ],
    deadlines: ["7 days from receipt"],
    amount: "120 PLN",
    source_passages,
    disclaimer: "This notice is fictional.",
  },
  uk: {
    summary: "За паркування без дійсного квитка потрібно сплатити 120 злотих.",
    explanation: "У вас є 7 днів для оплати з дня отримання листа.",
    action_checklist: [
      "Перевірте дату отримання листа.",
      "Сплатіть і збережіть квитанцію.",
    ],
    deadlines: ["7 днів з дня отримання листа"],
    amount: "120 PLN",
    source_passages,
    disclaimer: "Це вигадане повідомлення.",
  },
};

export function answer(language: Language): DocumentQuestionAnswer {
  const { summary, explanation } = explanations[language];
  return {
    answer: `${summary} ${explanation}`,
    found_in_letter: true,
    source_passages,
  };
}
