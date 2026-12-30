"""Typed boundaries for the guest text graph and its NestJS tools."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Locale = Literal["en", "hi", "mr"]
ReplyStyle = Literal["en", "hi", "hi-Latn", "mr", "mr-Latn"]
Diet = Literal["veg", "non-veg", "egg", "vegan", "jain"]
Mode = Literal["required", "preferred"]
FactField = Literal[
    "ingredient",
    "excludedIngredient",
    "texture",
    "gravy",
    "aroma",
    "colour",
    "temperature",
    "prepStyle",
    "includedSide",
    "preference",
    "occasion",
]
TasteField = Literal[
    "sweetness", "sourness", "bitterness", "saltiness", "umami", "heat"
]
Outcome = Literal["recommendation", "clarification", "staff_handoff", "menu_fallback"]
SmallText = Annotated[str, Field(min_length=1, max_length=80)]
Paise = Annotated[int, Field(ge=0, le=9_007_199_254_740_991)]
PartySize = Annotated[int, Field(ge=1, le=24)]
EntryId = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class TasteRule(StrictModel):
    field: TasteField
    mode: Mode
    min: Annotated[int, Field(ge=1, le=10)]
    max: Annotated[int, Field(ge=1, le=10)]


class FactRule(StrictModel):
    field: FactField
    mode: Mode
    value: SmallText
    component: SmallText | None = None


class Requirements(StrictModel):
    diet: Diet | None = None
    tastes: list[TasteRule] = Field(default_factory=list, max_length=12)
    facts: list[FactRule] = Field(default_factory=list, max_length=18)


class DinerGroup(Requirements):
    id: EntryId
    size: PartySize


class Intent(Requirements):
    groups: list[DinerGroup] = Field(min_length=1, max_length=24)
    budgetPaise: Paise | None = None
    minPricePaise: Paise | None = None
    requireFullPortions: bool = False
    preferLight: bool = False
    preferFilling: bool = False
    excludeDishIds: list[EntryId] = Field(default_factory=list, max_length=40)
    # Omitted when empty, so an older menu service still accepts the request.
    excludedIngredients: list[SmallText] | None = Field(default=None, max_length=12)
    staffHandoff: bool = False
    pairWithDishId: EntryId | None = None


Texture = Literal[
    "crispy",
    "soft",
    "creamy",
    "chewy",
    "flaky",
    "spongy",
    "smooth",
    "juicy",
    "firm",
    "tender",
    "silky",
    "airy",
    "springy",
    "buttery",
]


PreferenceTag = Literal[
    "quick",
    "light",
    "filling",
    "comfort",
    "mild",
    "spicy",
    "sweet",
    "savoury",
    "rich",
    "protein",
    "popular",
    "paneer",
    "snack",
    "dessert",
    "low oil",
]


DetailTopic = Literal[
    "course",
    "price",
    "portion",
    "minutes",
    "heat",
    "sweetness",
    "texture",
    "ingredients",
    "colour",
]


class TurnMemory(StrictModel):
    lastDetail: DetailTopic | None = None
    lastOfferIds: list[EntryId] = Field(default_factory=list, max_length=2)
    kitchenCheck: bool = False
    greeted: bool = False
    addonOffered: bool = False
    heat: Literal["spicy", "mild"] | None = None
    course: Literal["main", "snack"] | None = None
    menuFocus: list[Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]] = Field(
        default_factory=list, max_length=8
    )
    # Ingredients the guest ruled out, as keys of published menu words.
    excludedKeys: list[Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]] = Field(
        default_factory=list, max_length=12
    )
    preference: PreferenceTag | None = None
    texture: Texture | None = None
    diet: Diet | None = None
    partySize: PartySize | None = None
    budgetPaise: Paise | None = None
    minPricePaise: Paise | None = None
    # Dishes offered beyond a limit. "Yes" on the next turn accepts them.
    relaxedDishIds: list[EntryId] = Field(default_factory=list, max_length=2)
    preferLight: bool | None = None
    preferFilling: bool | None = None
    replyStyle: ReplyStyle | None = None
    shownDishIds: list[EntryId] = Field(default_factory=list, max_length=20)
    rejectedDishIds: list[EntryId] = Field(default_factory=list, max_length=20)
    lastShownDishIds: list[EntryId] = Field(default_factory=list, max_length=3)
    awaiting: Literal["party_size"] | None = None
    awaitingSnack: bool = False


class Interpretation(StrictModel):
    action: Literal[
        "recommend",
        "more",
        "lookup",
        "describe",
        "compare",
        "pairing",
        "clarify",
        "handoff",
        "hello",
        "thanks",
        "popular",
    ]
    requestedDish: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    secondDish: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    intent: Intent | None = None
    allowPortionEstimate: bool = False
    askParty: bool = False


class Selection(StrictModel):
    dishId: EntryId
    groupId: EntryId | None
    quantity: PartySize


class Pick(StrictModel):
    dishId: EntryId
    reason: Literal[
        "texture",
        "portion",
        "occasion",
        "ingredients",
        "heat",
        "includedSides",
        "gravy",
    ]


class Composition(StrictModel):
    picks: list[Pick] = Field(min_length=1, max_length=2)


class Phrase(StrictModel):
    template: Literal["offer", "suggest"]


class Dish(BaseModel):
    id: EntryId
    name: Annotated[str, Field(min_length=1, max_length=120)]
    pricePaise: Paise
    profile: dict[str, object]
    # The menu name ("en") and the translations the restaurant approved.
    names: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def use_menu_name(self) -> "Dish":
        # NestJS puts the name in the session language. Matching needs one stable
        # name, and replies follow the language of the question.
        self.name = self.names.get("en") or self.name
        return self


class Candidate(Dish):
    suggestedQuantity: PartySize
    coversGroup: bool
    approvedPairing: bool


class CandidatesGroup(BaseModel):
    groupId: EntryId | None
    dishes: list[Candidate]


class Candidates(BaseModel):
    menuVersion: int
    availabilityRevision: str
    status: Literal["ready", "no_match", "staff_handoff"]
    groups: list[CandidatesGroup]


class CheckedLine(Selection):
    dish: Dish
    subtotalPaise: Paise
    lightPreferenceBasis: Literal["light_meal", "listed_calories"] | None = None


class Checked(BaseModel):
    status: str
    lines: list[CheckedLine]
    subtotalPaise: Paise | None
    coversParty: bool


class TurnRequest(StrictModel):
    qrCode: str = Field(pattern=r"^[A-Za-z0-9_-]{16}$")
    turnId: str = Field(
        pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"
    )
    locale: Locale
    question: str = Field(min_length=1, max_length=500)
    memory: TurnMemory = Field(default_factory=TurnMemory)


class MenuCard(StrictModel):
    dishId: EntryId
    name: str
    quantity: PartySize
    unitPricePaise: Paise
    subtotalPaise: Paise
    portion: str | None = None
    approvedDetail: str | None = None


class TextReply(StrictModel):
    outcome: Outcome
    reply: str
    cards: list[MenuCard] = Field(default_factory=list)
    memory: TurnMemory = Field(default_factory=TurnMemory)
    stageMs: dict[str, float] = Field(default_factory=dict)
    askedDishId: EntryId | None = None
