export const MESSAGE_CATEGORY_KEYS = [
  "hateSpeech",
  "ableism",
  "homoeroticism",
  "masculinity",
  "autismSpectrum",
  "elitism",
  "disinformation",
  "propaganda",
  "influenceOps",
  "missingContext",
  "fearmongering",
  "polarization",
  "ragebait",
  "conspiracy",
  "pseudoscience",
  "logicalFallacy",
  "moralizing",
  "trivia",
  "satire",
  "absurd",
  "rant",
  "cynicism",
  "nostalgia",
  "humblebrag",
  "cringe",
  "brainrot",
] as const;

export type MessageCategoryKey = (typeof MESSAGE_CATEGORY_KEYS)[number];

interface CategoryDefinition {
  readonly key: MessageCategoryKey;
  readonly label: string;
  readonly description: string;
}

export const MESSAGE_CATEGORIES: readonly CategoryDefinition[] = [
  {
    key: "hateSpeech",
    label: "Vihapuhe",
    description:
      "Sisältää vihapuhetta, syrjiviä solvauksia tai ihmisryhmään (esim. seksuaalivähemmistöt, etnisyys, sukupuoli) kohdistuvaa halventamista.",
  },
  {
    key: "ableism",
    label: "Ableismi",
    description: "Halventaa tai pilkkaa ihmisiä vamman, sairauden tai neurokirjon perusteella.",
  },
  {
    key: "homoeroticism",
    label: "Homoerotiikka",
    description: "Sisältää selkeää homoeroottista sävyä, vihjailua tai kuvastoa.",
  },
  {
    key: "masculinity",
    label: "Maskuliinisuus",
    description:
      "Korostaa vahvasti machoilua, perinteistä miehisyyttä tai maskuliinista estetiikkaa.",
  },
  {
    key: "autismSpectrum",
    label: "Autismikirjo",
    description:
      "Ilmentää intensiivistä hyperfiksaatiota kapeaan erikoisaiheeseen, pakonomaista luettelointia tai äärimmäistä kirjaimellisuutta.",
  },
  {
    key: "elitism",
    label: "Elitismi",
    description:
      "Ilmaisee snobismia, portinvartijuutta tai ylenkatsetta valtavirran makua tai harrastuksia kohtaan.",
  },
  {
    key: "disinformation",
    label: "Disinformaatio",
    description: "Levittää keksittyjä, vääristeltyjä tai harhaanjohtavia väitteitä tosiasioina.",
  },
  {
    key: "propaganda",
    label: "Propaganda",
    description:
      "Esittää yksipuolisia poliittisia tai ideologisia iskulauseita tai värittynyttä vaikuttamispuhetta mielipiteiden muokkaamiseksi.",
  },
  {
    key: "influenceOps",
    label: "Vaikuttamisyritys",
    description:
      "Muistuttaa koordinoitua informaatiovaikuttamista, astroturfausta tai valmiiden agendapuhuvien päiden toistamista.",
  },
  {
    key: "missingContext",
    label: "Kontekstista irrotettu",
    description:
      "Esittää sitaatin, tilaston, otsikon tai kuvakaappauksen ilman olennaista asiayhteyttä harhaanjohtavasti.",
  },
  {
    key: "fearmongering",
    label: "Pelottelu",
    description: "Liioittelee uhkia, lietsoo paniikkia tai maalaa katastrofikuvia huomion vuoksi.",
  },
  {
    key: "polarization",
    label: "Polarisointi",
    description:
      "Kärjistää me vastaan muut -vastakkainasettelua, poliittista heimoutumista tai leimaa instituutioita/ryhmiä vihollisiksi.",
  },
  {
    key: "ragebait",
    label: "Provokaatio",
    description:
      "Tarkoituksellisesti provosoiva, kärkevä tai ärsyttämään suunniteltu heitto, haukkuminen tai klikkisyötti.",
  },
  {
    key: "conspiracy",
    label: "Salaliittoteoria",
    description: "Esittää todistamattomia salaliittoteorioita tai väitteitä salaisista juonista.",
  },
  {
    key: "pseudoscience",
    label: "Näennäistiede",
    description:
      "Levittää tieteellisesti perusteettomia terveys-, ravitsemus-, fysiikka- tai teknologiaväitteitä.",
  },
  {
    key: "logicalFallacy",
    label: "Argumentointivirhe",
    description:
      "Nojaa selkeään argumentointivirheeseen, kuten olkiukkoon, ad hominemiin, whataboutismiin tai väärään rinnastukseen.",
  },
  {
    key: "moralizing",
    label: "Moralisointi",
    description: "Saarnaava, omahyväinen tai ylhäältä alaspäin opettava sävy.",
  },
  {
    key: "trivia",
    label: "Nippelitieto",
    description: "Jakaa kapean yksityiskohdan, teknisen kuriositeetin tai erikoisen nippelitiedon.",
  },
  {
    key: "satire",
    label: "Satiiri",
    description:
      "Sisältää ironiaa, kuivaa sarkasmia, satiiria tai piikikästä vitsailua (myös näennäisen asiallisesti muotoiltu suomalainen sarkasmi).",
  },
  {
    key: "absurd",
    label: "Absurdi",
    description: "Surrealistista, järjetöntä, tahallisen outoa tai absurdia huumoria.",
  },
  {
    key: "rant",
    label: "Vuodatus",
    description: "Tunteikas purkaus, turhautunut avautuminen tai pitkä valitus.",
  },
  {
    key: "cynicism",
    label: "Kyynisyys",
    description:
      "Ilmaisee kyynistä, epäluuloista, ivallisen pessimististä tai maailmantuskaista suhtautumista esim. mediaan, politiikkaan tai yhteiskuntaan.",
  },
  {
    key: "nostalgia",
    label: "Nostalgia",
    description: "Muistelee kaihoisasti menneitä aikoja, retropelejä tai vanhaa kulttuuria.",
  },
  {
    key: "humblebrag",
    label: "Kerskailu",
    description:
      "Leveilee, fleksaa tai vaatimattomasti kehuskelee omilla saavutuksilla tai varallisuudella.",
  },
  {
    key: "cringe",
    label: "Myötähäpeä",
    description: "Herättää kiusallisuutta tai tahatonta yliyrittämistä.",
  },
  {
    key: "brainrot",
    label: "Aivomätä",
    description:
      "Kyllästetty nettimeemislangilla, väkinäisellä internetjargonilla tai kaoottisella meemihuumorilla.",
  },
];

export const CATEGORY_LABEL_BY_KEY: Readonly<Record<MessageCategoryKey, string>> =
  Object.fromEntries(
    MESSAGE_CATEGORIES.map((category) => [category.key, category.label]),
  ) as Record<MessageCategoryKey, string>;
