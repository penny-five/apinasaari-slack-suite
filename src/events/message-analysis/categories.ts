export interface ClefNoulQuestion {
  readonly type: "noul";
  readonly instructions: string;
  readonly criteria: {
    readonly true: string;
    readonly false: string;
  };
}

export type MessageCategoryKey =
  | "hateSpeech"
  | "ableism"
  | "homoeroticism"
  | "masculinity"
  | "autismSpectrum"
  | "elitism"
  | "disinformation"
  | "propaganda"
  | "influenceOps"
  | "missingContext"
  | "fearmongering"
  | "polarization"
  | "ragebait"
  | "conspiracy"
  | "pseudoscience"
  | "logicalFallacy"
  | "moralizing"
  | "trivia"
  | "satire"
  | "absurd"
  | "rant"
  | "cynicism"
  | "nostalgia"
  | "humblebrag"
  | "cringe"
  | "brainrot";

interface CategoryDefinition {
  readonly key: MessageCategoryKey;
  readonly label: string;
  readonly question: ClefNoulQuestion;
}

const noul = (instructions: string, trueText: string, falseText: string): ClefNoulQuestion => {
  return {
    type: "noul",
    instructions,
    criteria: { true: trueText, false: falseText },
  };
};

export const MESSAGE_CATEGORIES: readonly CategoryDefinition[] = [
  {
    key: "hateSpeech",
    label: "Vihapuhe",
    question: noul(
      "Does this message or image contain hate speech, slurs, or derogatory attacks targeting a protected group?",
      "Contains hate speech, discrimination, or dehumanizing remarks toward a group.",
      "No hate speech or group-targeted derogatory expression.",
    ),
  },
  {
    key: "ableism",
    label: "Ableismi",
    question: noul(
      "Does this message or image contain ableist language or demean people based on disability or neurodivergence?",
      "Contains ableist insults, mockery, or demeaning generalizations about disability.",
      "No ableist or disability-demeaning expression.",
    ),
  },
  {
    key: "homoeroticism",
    label: "Homoerotiikka",
    question: noul(
      "Does this message or image contain notable homoerotic subtext, imagery, or suggestive themes?",
      "Contains clear homoerotic subtext, suggestive framing, or romantic/erotic tension.",
      "Neutral or non-suggestive content.",
    ),
  },
  {
    key: "masculinity",
    label: "Maskuliinisuus",
    question: noul(
      "Does this message or image strongly emphasize traditional masculinity, machismo, or stereotypically masculine themes?",
      "Strongly highlights machismo, bravado, or traditional masculine aesthetics/themes.",
      "Does not notably emphasize masculine themes.",
    ),
  },
  {
    key: "autismSpectrum",
    label: "Autismikirjo",
    question: noul(
      "Does this message or image show intense hyperfixation, obsessive niche detail, rigid systematizing, or extreme literalism?",
      "Displays strong hyperfixation on niche details, rigid lists, or ultra-literal framing.",
      "Ordinary casual conversation without notable hyperfixation.",
    ),
  },
  {
    key: "elitism",
    label: "Elitismi",
    question: noul(
      "Does this message or image express snobbery, gatekeeping, or condescension about taste, hobbies, or expertise?",
      "Gatekeeps, looks down on mainstream preferences, or talks condescendingly.",
      "No snobbish or gatekeeping attitude.",
    ),
  },
  {
    key: "disinformation",
    label: "Disinformaatio",
    question: noul(
      "Does this message or image appear to spread fabricated, manipulated, or deliberately misleading claims presented as fact?",
      "Presents distorted, fabricated, or fake-news style misinformation as fact.",
      "No apparent deliberate misinformation.",
    ),
  },
  {
    key: "propaganda",
    label: "Propaganda",
    question: noul(
      "Does this message or image function as one-sided political or ideological propaganda aimed at shaping opinion emotionally?",
      "One-sided ideological messaging, partisan talking points, or emotional persuasion.",
      "Not political or ideological propaganda.",
    ),
  },
  {
    key: "influenceOps",
    label: "Vaikuttamisyritys",
    question: noul(
      "Does this message or image resemble coordinated influence operations, astroturfing, or agenda-pushing talking points?",
      "Resembles scripted agenda-pushing, astroturfing, or information-operation framing.",
      "Organic personal message without influence-operation traits.",
    ),
  },
  {
    key: "missingContext",
    label: "Kontekstista irrotettu",
    question: noul(
      "Does this message or image present a quote, statistic, headline, or image stripped of essential context in a misleading way?",
      "Cherry-picked quote, cropped screenshot, or decontextualized statistic.",
      "Context is clear or self-contained.",
    ),
  },
  {
    key: "fearmongering",
    label: "Pelottelu",
    question: noul(
      "Does this message or image exaggerate threats, incite panic, or catastrophize for attention?",
      "Sensationalizes danger, stokes fear, or uses alarmist framing.",
      "Measured, non-alarmist tone.",
    ),
  },
  {
    key: "polarization",
    label: "Polarisointi",
    question: noul(
      "Does this message or image actively inflame us-versus-them division or tribal hostility?",
      "Frames groups as enemies or deliberately escalates tribal conflict.",
      "Does not push divisive us-versus-them framing.",
    ),
  },
  {
    key: "ragebait",
    label: "Provokaatio",
    question: noul(
      "Is this message or image designed as ragebait, clickbait, or deliberate provocation to trigger angry reactions?",
      "Deliberately provocative, clickbait-styled, or crafted to provoke outrage.",
      "Not designed to provoke outrage.",
    ),
  },
  {
    key: "conspiracy",
    label: "Salaliittoteoria",
    question: noul(
      "Does this message or image promote an unsubstantiated conspiracy theory or allege secret sinister plots?",
      "Alleges secret cabals, hidden plots, or unsubstantiated conspiratorial claims.",
      "No conspiratorial framing.",
    ),
  },
  {
    key: "pseudoscience",
    label: "Näennäistiede",
    question: noul(
      "Does this message or image promote pseudoscientific health, nutrition, physics, or technology claims lacking evidence?",
      "Pushes scientifically unsupported miracle cures, pseudoscience, or junk science.",
      "No pseudoscientific claims.",
    ),
  },
  {
    key: "logicalFallacy",
    label: "Argumentointivirhe",
    question: noul(
      "Does this message or image rely on an obvious logical fallacy such as strawman, whataboutism, false equivalence, or ad hominem?",
      "Clearly uses a textbook rhetorical fallacy instead of a sound argument.",
      "No prominent logical fallacy.",
    ),
  },
  {
    key: "moralizing",
    label: "Moralisointi",
    question: noul(
      "Does this message or image adopt a preachy, self-righteous, or scolding moralizing tone?",
      "Lectures, scolds, or talks down from a position of moral superiority.",
      "No preachy or moralizing tone.",
    ),
  },
  {
    key: "trivia",
    label: "Nippelitieto",
    question: noul(
      "Does this message or image share an obscure fact, niche technical detail, or specialized piece of trivia?",
      "Shares a specific niche fact, technical curiosity, or obscure trivia.",
      "Not a trivia or niche-fact share.",
    ),
  },
  {
    key: "satire",
    label: "Satiiri",
    question: noul(
      "Is this message or image clearly satire, irony, sarcasm, a joke, or a humorous meme not meant literally?",
      "Clearly humorous, ironic, sarcastic, or satirical rather than literal.",
      "Meant seriously or literally, not a joke or satire.",
    ),
  },
  {
    key: "absurd",
    label: "Absurdi",
    question: noul(
      "Is this message or image surreal, nonsensical, bizarre, or intentionally absurd?",
      "Surreal, bizarre, or intentionally absurd humor/content.",
      "Conventional and grounded content.",
    ),
  },
  {
    key: "rant",
    label: "Vuodatus",
    question: noul(
      "Is this message or image an emotional rant, frustrated venting, or prolonged complaint?",
      "Strong venting, frustrated tirade, or emotional complaining.",
      "Calm or brief remark, not a rant.",
    ),
  },
  {
    key: "cynicism",
    label: "Kyynisyys",
    question: noul(
      "Does this message or image express bleak cynicism, doomerism, or deep pessimism?",
      "Bleakly cynical, hopeless, or doomer-toned.",
      "Not notably cynical or doomer-toned.",
    ),
  },
  {
    key: "nostalgia",
    label: "Nostalgia",
    question: noul(
      "Does this message or image nostalgically reminisce about older eras, retro games, old tech, or past culture?",
      "Focuses on fond reminiscence of past eras, retro media, or old technology.",
      "Not focused on nostalgia.",
    ),
  },
  {
    key: "humblebrag",
    label: "Kerskailu",
    question: noul(
      "Does this message or image boast, flex, or humblebrag about personal status, wealth, or achievements?",
      "Shows off, flexes, or subtly brags about accomplishments or possessions.",
      "No boasting or flexing.",
    ),
  },
  {
    key: "cringe",
    label: "Myötähäpeä",
    question: noul(
      "Does this message or image evoke secondhand embarrassment through awkwardness or unintentional try-hard seriousness?",
      "Socially awkward, overly melodramatic, or unintentionally embarrassing.",
      "Not notably cringe-inducing.",
    ),
  },
  {
    key: "brainrot",
    label: "Aivomätä",
    question: noul(
      "Is this message or image saturated with terminally-online meme slang, forced internet jargon, or brainrot humor?",
      "Heavily steeped in terminally-online slang, meme-speak, or chaotic internet brainrot.",
      "Normal everyday language without heavy internet brainrot.",
    ),
  },
];

export const FACTUAL_CLAIM_QUESTION: ClefNoulQuestion = noul(
  "Does this message or attached image make a factual claim, historical generalization, urban legend, folk myth, or broad assertion about society, history, science, health, or how things work (even if phrased casually or colloquially)?",
  "Asserts something about reality, history, society, science, dates, or statistics that can be fact-checked or debunked, including casual 'back in the day' generalizations.",
  "Purely personal feelings, greetings, logistics, jokes with no factual premise, or open questions without an embedded factual assertion.",
);

export const CATEGORY_LABEL_BY_KEY: Readonly<Record<MessageCategoryKey, string>> =
  Object.fromEntries(
    MESSAGE_CATEGORIES.map((category) => [category.key, category.label]),
  ) as Record<MessageCategoryKey, string>;
