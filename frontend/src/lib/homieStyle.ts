import type { DocumentExplanation } from "@/api/explain";
import { extractActionSteps, extractKeyFacts } from "@/lib/explanation";

type SupportedLang = "pl" | "en" | "uk";

function normalizeLang(language?: string): SupportedLang {
  if (language === "en") return "en";
  if (language === "uk") return "uk";
  return "pl";
}

type QaTurnCopy = {
  intro: string;
  outro: string;
};

const HOMIE_COPY: Record<
  SupportedLang,
  {
    greetings: readonly string[];
    calmCheck: string;
    supportNoAction: string;
    supportHasAction: string;
    caringWarning: string;
    stepLead: string;
    signOff: string;
    qaFoundTurns: readonly QaTurnCopy[];
    qaNotFoundTurns: readonly string[];
    softeners: ReadonlyArray<[RegExp, string]>;
  }
> = {
  pl: {
    greetings: [
      "Ah shit, here we go again... Siema byku! Co tam, ziomuś? Ogarniemy to pismo jak na Grove Street.",
      "What's crackin', homie? O, jest i mój człowiek — rozkminimy ten papier na miękko!",
      "Grove Street, home! Siema mordo — rzucamy okiem na to pismo bez spiny.",
    ],
    calmCheck:
      "Same shit, different day — luzuj majty, tu masz proste fakty prosto z mostu:",
    supportNoAction:
      "Real OG shit, homie! Ale sztos, totalny ogień — nie musisz tu nic robić! We run this, zawsze masz moje plecy.",
    supportHasAction:
      "Ogarniesz to na miękko, szefie. Let's get this poppin' — zawsze masz moje plecy, leć po kolei z listą niżej.",
    caringWarning:
      "All we had to do was follow the damn deadline, CJ! Wariacie, zerknij na termin, żeby nie było „aleś odjebał, mordo”!",
    stepLead: "Bez spiny, krok po kroku",
    signOff:
      "Grove Street! Z fartem, brachu — zawijam na bazę, zgadamy się później.",
    qaFoundTurns: [
      {
        intro: "Co tam, ziomuś? Bez kitu, sprawdziłem to w piśmie:",
        outro: "Real OG shit, homie — ogarniesz to na miękko, szefie.",
      },
      {
        intro: "Grove Street melduje! Patrz, co wygrzebałem z tego papieru:",
        outro: "We run this! Zawsze masz moje plecy.",
      },
      {
        intro: "Let's get this poppin'! Tu masz konkretną odpowiedź z pisma:",
        outro: "Szacun w opór — to jest prawdziwie gangsterska jazda!",
      },
      {
        intro: "Siema byku, sprawa jest prosta jak drut:",
        outro: "Luzuj majty, mordo — lecimy dalej.",
      },
      {
        intro:
          "Same shit, different day — urzędnicy znowu kombinują, ale tu jest fakt:",
        outro: "Z fartem, brachu! West Coast!",
      },
    ],
    qaNotFoundTurns: [
      "You picked the wrong letter, fool! Luzuj majty, mordo — tego nie ma w piśmie.",
      "Ah shit, here we go again... Przeszukałem cały papier, ziomuś — nie ma tego w piśmie!",
      "Ain't that some bullshit? Tego konkretu nie ma w piśmie. Trudno, leci się dalej!",
    ],
    softeners: [
      [/\bmusisz\b/gi, "ogarnij to, byku — musisz"],
      [/\bnależy\b/gi, "trzeba na spokojnie"],
      [/\bproszę\b/gi, "mordo, proszę"],
      [/\burząd\b/gi, "urząd (bez spiny)"],
    ],
  },
  en: {
    greetings: [
      "Ah shit, here we go again. What's crackin', homie? Grove Street got your back — let's break this letter down.",
      "Yo, what's good, fam? My man! Let's get this poppin' and read this paper real easy.",
      "Grove Street, home! Sup, bro? No sweat, let's see what they sent you.",
    ],
    calmCheck:
      "Same shit, different day — chill out, man, here's the real OG breakdown, no cap:",
    supportNoAction:
      "Real OG shit, homie! That's fire, bro — you don't even have to do anything! We run this, I got your back always.",
    supportHasAction:
      "You got this, king. Let's get this poppin' — I got your back, always, just handle the steps below.",
    caringWarning:
      "All we had to do was hit the damn deadline, CJ! Watch that date, dawg — don't sleep on it!",
    stepLead: "No sweat, handle it like this",
    signOff: "Grove Street! Peace out — stay safe, bro, catch you later.",
    qaFoundTurns: [
      {
        intro: "What's crackin', homie? No cap, I checked the letter for you:",
        outro: "Real OG shit, homie — you got this, king.",
      },
      {
        intro: "Grove Street checking in! Here's what the paper actually says:",
        outro: "We run this! I got your back, always.",
      },
      {
        intro: "Let's get this poppin'! Straight from the letter:",
        outro: "Mad respect — that's some real gangsta clarity!",
      },
      {
        intro: "Sup, bro? Easy breakdown for you right here:",
        outro: "Chill out, man — no sweat, we keep moving.",
      },
      {
        intro:
          "Same shit, different day — here's the real talk from the document:",
        outro: "West Coast! Peace out, catch you later.",
      },
    ],
    qaNotFoundTurns: [
      "You picked the wrong letter, fool! Chill out, man — that's not in the letter.",
      "Ah shit, here we go again... Checked the whole paper, dawg — not in the letter!",
      "Ain't that some bullshit? The letter doesn't even mention that. It is what it is!",
    ],
    softeners: [
      [/\byou must\b/gi, "dawg, you gotta"],
      [/\byou need to\b/gi, "homie, you need to"],
      [/\bplease\b/gi, "fam, please"],
    ],
  },
  uk: {
    greetings: [
      "Ah shit, here we go again... Йоу, бро! Розберемо цей лист як на Grove Street.",
      "What's crackin', homie? О, мій чоловік — зараз усе розкладемо по поличках на ізі!",
      "Grove Street, home! Як справи, друже? Без паніки, дивимось, що там у листі.",
    ],
    calmCheck:
      "Same shit, different day — на чілі, ось прості факти без зайвої води:",
    supportNoAction:
      "Real OG shit, homie! Тотальний вогонь, бро — нічого робити не треба! Я завжди прикрию твою спину.",
    supportHasAction:
      "Ти це розрулиш на ізі, шефе. Let's get this poppin' — просто йди за кроками нижче.",
    caringWarning:
      "All we had to do was follow the damn deadline, CJ! Бро, не затягуй — глянь на термін і закрий усе вчасно!",
    stepLead: "Без напрягу, роби по черзі",
    signOff: "Grove Street! Бережи себе, бро — тримайся, ще спишемось!",
    qaFoundTurns: [
      {
        intro: "What's crackin', homie? Реально перевірив лист для тебе:",
        outro: "Real OG shit, homie — ти впораєшся на ізі, шефе.",
      },
      {
        intro: "Grove Street на зв'язку! Ось що написано в папері:",
        outro: "We run this! Я завжди прикрию твою спину.",
      },
      {
        intro: "Let's get this poppin'! Чітка відповідь із листа:",
        outro: "Повага на максимум, бро!",
      },
      {
        intro: "Йоу, друже, усе просто:",
        outro: "На чілі — летимо далі.",
      },
      {
        intro: "Same shit, different day — ось факти прямо з документа:",
        outro: "Бережи себе, бро!",
      },
    ],
    qaNotFoundTurns: [
      "You picked the wrong letter, fool! На чілі, бро — цього немає в листі.",
      "Ah shit, here we go again... Перевірив увесь лист, друже — цього там немає!",
      "Ain't that some bullshit? У листі про це ні слова. Як є, летимо далі!",
    ],
    softeners: [
      [/\bпотрібно\b/gi, "бро, потрібно"],
      [/\bнеобхідно\b/gi, "на спокої треба"],
    ],
  },
};

function applyLightSofteners(
  text: string,
  rules: ReadonlyArray<[RegExp, string]>,
): string {
  // Replace at most one match so text stays natural and exact numbers/dates stay untouched.
  let result = text;
  for (const [pattern, replacement] of rules) {
    const single = new RegExp(pattern.source, pattern.flags.replace("g", ""));
    if (single.test(result)) {
      result = result.replace(single, replacement);
      break;
    }
  }
  return result;
}

/**
 * Formats an explanation in a GTA San Andreas / Grove Street homie style
 * purely on the client while keeping all dates, amounts, and source passages intact.
 */
export function styleExplanationAsHomie(
  explanation: DocumentExplanation,
  language?: string,
  docIndex = 0,
): DocumentExplanation {
  const lang = normalizeLang(language);
  const copy = HOMIE_COPY[lang];
  const { deadlines, summary } = extractKeyFacts(explanation);
  const steps = extractActionSteps(explanation.action_checklist);
  const greeting = copy.greetings[docIndex % copy.greetings.length];

  const styledSummary = summary ? `${greeting} ${summary}` : greeting;

  const baseBody = explanation.explanation.trim();
  const softenedBody = baseBody
    ? applyLightSofteners(baseBody, copy.softeners)
    : "";
  const supportLine =
    steps.length > 0 ? copy.supportHasAction : copy.supportNoAction;
  const deadlineWarning =
    deadlines.length > 0 ? `\n\n${copy.caringWarning}` : "";

  const styledExplanation = softenedBody
    ? `${copy.calmCheck}\n\n${softenedBody}\n\n${supportLine}${deadlineWarning}\n\n${copy.signOff}`
    : `${supportLine}${deadlineWarning}\n\n${copy.signOff}`;

  const styledSteps =
    steps.length > 0
      ? steps.map((step, index) =>
          index === 0 ? `${copy.stepLead}: ${step}` : step,
        )
      : explanation.action_checklist;

  return {
    ...explanation,
    summary: styledSummary,
    explanation: styledExplanation,
    action_checklist: styledSteps,
    // Keep deadlines, amount, and verbatim source_passages 100% untouched.
  };
}

export function styleAnswerAsHomie(
  answer: string,
  foundInLetter: boolean,
  language?: string,
  turnIndex = 0,
): string {
  const lang = normalizeLang(language);
  const copy = HOMIE_COPY[lang];
  if (!foundInLetter) {
    return copy.qaNotFoundTurns[turnIndex % copy.qaNotFoundTurns.length];
  }
  const trimmed = answer.trim();
  if (!trimmed) {
    return copy.qaNotFoundTurns[turnIndex % copy.qaNotFoundTurns.length];
  }
  const turn = copy.qaFoundTurns[turnIndex % copy.qaFoundTurns.length];
  return `${turn.intro} ${trimmed} ${turn.outro}`;
}
