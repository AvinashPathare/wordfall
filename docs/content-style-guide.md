# Wordfall content style guide

Who this is for: anyone writing or reviewing categories and words in the Wordfall CMS. It covers tone, the all-ages bar, how to write a hint, and per-category conventions. It does **not** cover how to use the CMS screens themselves (see the in-app forms and the review queue's field-level diff for that).

Every rule below is marked either **CMS-enforced** (the system will block or warn you at save/publish time if you break it) or **editorial** (nothing in the software checks this — it's on you and, for a publish, on whoever reviews your changeset). Most of what makes a good word pack is editorial: the CMS can catch a banned string or a missing hint, but it cannot tell whether a hint is actually a good clue.

---

## 1. Tone and voice

Wordfall is a casual, quick-round word-guessing game. Copy — category names, hints — should read like a friendly quiz host, not a dictionary and not a comedian:

- Short and plain. A hint is a clue, not a paragraph.
- Confident, not cutesy. Skip exclamation points and forced puns.
- Neutral point of view. Describe what a thing *is*, not whether it's good, bad, cool, or lame.
- Write for a global, general-knowledge audience. Avoid slang, regional idioms, or references that only make sense in one country.

**Good** (category: Animals, word: OTTER): "A playful, semi-aquatic mammal known for floating on its back."
**Bad**: "Everyone's fave floofy river doggo!!" — slang, a nickname rather than a description, excess punctuation.

## 2. The all-ages bar (editorial, with a CMS safety net)

Wordfall ships to a general, all-ages audience across two storefronts. Nothing you write — category name, word text, or hint — should require an age gate. Concretely, keep every field free of:

- Profanity or slurs of any kind, including mild ones, euphemisms, and slang standing in for them.
- Sexual content or innuendo.
- Glorified violence, gore, or self-harm references.
- References to illegal drugs, alcohol, or gambling.
- Hate symbols or content that demeans a group based on identity.
- Real-world tragedies, or content that trivializes them.

**CMS-enforced, partially:** every word's text, its hint, and every category's name are run through a profanity screen (an English wordlist plus a small custom list) before publish. A match blocks the changeset from publishing. This catches profanity and slurs — it does not catch the other categories above (innuendo, violence, drug references, hate symbols, etc.), which is why this section exists as editorial guidance rather than something you can rely on the software to catch for you.

If the filter flags something you're confident is a false positive (a legitimate word that happens to match a pattern — these do happen), an editor can record an override with a reason before the changeset is published. The CMS only requires the reason to be non-empty, but use overrides sparingly and write a reason a reviewer could actually evaluate — "reviewed, not profane" is useful; "ok" is not, even though the CMS will technically accept it. Every override is logged with who made it, when, and why, and is visible on the CMS's audit log screen (`/audit`, restricted to publishers and admins).

## 3. Writing a word

**CMS-enforced:** word text must be 2–24 characters, start with a letter, and contain only letters, spaces, apostrophes, and hyphens — no digits, no other punctuation. A word must also be unique within its category once you ignore case, leading/trailing spaces, and repeated internal spaces (`"Red Fox"` and `"red   fox"` collide).

Practical consequences of the charset rule:

- Numbered titles need to be spelled out or reworded — you cannot enter `"Toy Story 3"`; use `"Toy Story Three"` or pick an installment without a number in the title.
- Ampersands, periods, and other punctuation get dropped or reworded (`"Mission: Impossible"` becomes `"Mission Impossible"`).

**Editorial:** prefer the most common, recognizable form of a name. Use title case as it's normally written.

## 4. Writing a hint

A hint is optional at save time but strongly recommended — an enabled word with no hint gets a warning (not a hard block) at publish time, and shipping a hintless word is a worse experience for players even though the CMS will let you do it. Write one whenever you can.

**CMS-enforced:** hints are capped at 120 characters and are run through the same profanity screen as word text.

**Editorial, the core rule: a hint never contains the answer's letters as a giveaway.** The whole point of the game is guessing a word's letters one at a time; a hint that leaks the spelling defeats that. Concretely, this means two things:

1. **Never spell out the answer inside the hint** — not the word itself, and not an obvious rearrangement of its letters. If a player can read the target word's letters directly out of the hint text, the hint is broken, no matter how good the rest of the clue is.
2. **Never describe the word's letters or spelling** — don't reference its length, its first/last letter, how many of a given letter it has, or that it rhymes with another word that would reveal the spelling. Describe the *thing*, not the *word*.

**Good** (word: GUITAR, category: Music): "A stringed instrument, typically with six strings, common in rock and folk music."
**Bad**: "A GUITAR has six strings." — the hint literally contains the answer.
**Bad**: "An eight-letter instrument with two Gs." — leaks length and letter composition instead of the word itself, but it's the same failure.

**Good** (word: VOLCANO, category: Science): "A mountain that can erupt, releasing lava, ash, and gas."
**Bad**: "It rhymes with 'no' and starts with a V." — no spelling of the target, but still a letter-level giveaway rather than a description of the thing.

Beyond the letter rule: keep hints factual and checkable. Avoid opinion ("the best sport"), avoid circular hints that just restate a synonym of the word, and avoid hints that only make sense if the player already knows the answer.

## 5. Per-category conventions

### Movies and Music: titles only, no likenesses

Both categories are scoped to **titles only** — a film title or a song/album/artist name as the word, never a plot summary standing in for one and never a description that only makes sense if you already recognize a real person. This is a deliberate, legally-motivated scope for an all-ages product, not just a style preference:

- **No likenesses.** Never describe a real person's physical appearance, voice, or private life in a hint, for Movies, Music, or any other category where an answer happens to reference a real public figure. Hints describe genre, plot, era, or medium — never the person.
- Stick to genre, plot, instrumentation, era, or other descriptive facts that don't require identifying a specific real individual to understand.

**Good** (word: JAWS, category: Movies): "A 1975 thriller about a great white shark terrorizing a beach town."
**Bad**: "Directed by the guy who also made dinosaurs come back to life." — identifies a real person via description rather than describing the film itself.

**Good** (word: SYMPHONY, category: Music): "A long orchestral piece, usually in several movements, for a full orchestra."
**Bad**: "Written by a famous composer who went deaf." — a real person's biography, not a description of the thing.

Remember the charset rule (§3) applies here too: a title with a number in it needs to be spelled out or reworded.

### Every other category (Animals, Sports, Things, Food, Countries, Science, and future additions)

No special scope restriction, but the same all-ages bar (§2) and letter-giveaway rule (§4) apply, and the same likeness rule applies if a word ever happens to reference a real person (e.g., a Sports category referencing a named athlete would need the same "no likeness, describe the thing" treatment as Movies/Music).

## 6. Category setup (editorial + CMS-enforced)

A category name is capped at 40 characters and, like word text and hints, is run through the profanity screen. A category's color must clear a 4.5:1 contrast ratio against the CMS's dark background — the category editor's live contrast meter shows you this as you pick a color, and the CMS will refuse to save a color that fails it.

**Editorial:** pick an emoji that's unambiguous at a glance and appropriate for all ages; avoid emoji that could be read as a weapon, a gesture, or anything from the exclusion list in §2.

## 7. Publish-readiness gates (CMS-enforced, for context)

These aren't things you write copy for, but they shape what "ready to publish" means, and it's useful to know what the system checks for you versus what it doesn't:

- **Duplicate words** within a category (normalized, case/whitespace-insensitive) block publish.
- **Pack size**: an enabled category needs at least 5 enabled words to publish at all; under 10 gets a warning (not a block) recommending you add more.
- **Empty hints** on enabled words are a warning, never a block (see §4 — write one anyway).
- **Profanity** on word text, hint, or category name blocks publish unless an editor records a reasoned override (see §2).

None of this substitutes for a human read-through before you send a changeset to review: the review screen's field-level diff and the audit log (`/audit`, restricted to publishers and admins) exist so a second person can catch what the automated gates can't — tone, accuracy, and whether a hint is actually a fair clue.
