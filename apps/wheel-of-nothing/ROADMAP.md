# Roadmap

Where Wheel of Nothing and jaantrik.dev are heading, in priority order. It is a direction, not a promise: order and scope change as we learn from players.

Effort is for one person working part-time: **S** is a few days, **M** one to two weeks, **L** a month or more.

Each concrete item will become a GitHub issue. This file holds the reasoning.

## Now: be ready for real players

### 1. Real-device hardening (S)

Play full games on real phones and a TV, check that Turnstile passes on the live site, and fix what breaks. Revisit socket timeout alarms and stop phones that never join a team from filling a room.

- **Why:** every test so far uses bots and Playwright. Phone join, Wi-Fi and screen glare are where a party game fails first.
- **Pros:** it protects first impressions before we post anywhere, and it needs no new features.

### 2. Reconnect and PWA (S to M)

Make a locked or dropped phone rejoin cleanly, keep the screen awake while playing, and let the phone screen be added to the home screen.

- **Why:** phones sleep and switch networks all the time during a game.
- **Pros:** fewer abandoned games, and a more app-like feel without building a native app.

### 3. Accessibility basics (S)

Colour-blind-safe team colours, reduced motion, screen-reader labels on the phone controller, and a large-text TV mode.

- **Why:** it is the right thing to do, and cheaper to build in now than to retrofit.
- **Pros:** a wider audience, and something we can say in the launch post.

### Browser error reporting (S, deferred)

Server errors are logged, but errors on host and phone screens are not. Leave this until real-device testing shows a need.

- **Why later:** third-party reporting scripts don't belong on the game screens, and our own endpoint would collect new data.
- **Before building:** agree what is collected and update the privacy page.

## Next: give people a reason to return

### 4. Locale foundation (M)

Move the alphabet, normalisation, vowel set and tile definition into a per-language config, still shipping English only. Today the engine assumes A–Z in `normalize.ts`, `PHRASE_PATTERN` and the letter constants.

- **Why:** every language after this becomes data, not engine surgery. Doing it first avoids a rewrite under pressure.
- **Pros:** unlocks the localisation moat, and the change is easy to test against the existing English behaviour.
- **Risk:** it touches the engine, so it needs the rehearsal bots and referee to stay green.

### 5. Daily puzzle with share card (M)

One shared puzzle per day, playable solo, with a spoiler-free emoji result to share.

- **Why:** the deck is the weak point and a party game needs three friends and a TV. A solo daily puzzle removes both problems.
- **Pros:** a low-friction way in for forum visitors, a reason to come back daily, and free promotion through shared results.
- **Risk:** it needs one-puzzle-per-day delivery without leaking the private deck, and a solo mode in a game built around rooms.

### 6. First European language (M)

Spanish or German, with accent-folding rules, translated pages (`/es`, `/de`), `hreflang`, per-locale sitemaps, and a deck written by native speakers.

- **Why:** it proves the locale foundation on a language that needs accents but not new tile rules.
- **Pros:** the first real step beyond English, and SEO in a new market.
- **Risk:** puzzles must be authored natively, not translated from English. Idioms and culture do not carry over, so this depends on finding a native-speaking author.

## Then: make it yours

### 7. Custom decks for hosts (M)

A host pastes or uploads their own puzzles (family names, office in-jokes, a wedding) for one room.

- **Why:** it is the feature that makes a party game worth bringing to a reunion, and it needs no content from us.
- **Pros:** a strong word-of-mouth hook, and it eases the "boring word game" problem.
- **Risk:** it adds user content, so it needs strict validation, size limits and a decision on whether decks are ever stored or shared. Start with decks that live only for the room.

### 8. Themed deck packs (S per pack, after 4)

Category packs such as Bollywood, cricket, food, football and kids.

- **Why:** culture-specific packs are what make a localised game feel local.
- **Pros:** each pack gives a reason to post in a specific community.

### 9. Hindi, designing the tile model first (L)

Hindi needs a decision about what a "letter" is, because a visible unit (an akshara) can be several codepoints. Write the design on paper, then build it. Vowel and consonant buying needs rethinking too.

- **Why:** India is the biggest opportunity and the hardest language to get right.
- **Pros:** a real moat, since few party word games do this well.
- **Risk:** this is the largest single item on the roadmap. Do not start it before item 4 has shipped and been used.

### 10. Difficulty and kids mode (S)

Shorter puzzles, clearer hints, and no BANKRUPT or LOSE A TURN slices.

- **Why:** families are a large part of the audience for a shared-screen game.
- **Pros:** cheap, because it is mostly settings and a tagged deck.

### 11. Solo and phone-as-host mode (M)

Play without a shared screen, by passing a phone or hosting from one.

- **Why:** needing a TV or laptop is the biggest barrier to a first game.
- **Pros:** more places to play, and it shares work with the daily puzzle (item 5).

## Later: grow the platform

### 12. Game recap and share card (S to M)

An end-of-game image or link with the podium, the funniest wrong guess and the best spin.

- **Pros:** each shared card promotes the game for free.

### 13. Spectators and audience (M)

Anyone can join as a watcher, without a seat, with simple reactions.

- **Pros:** works for streams and large gatherings, and the 8-team cap stops mattering.
- **Risk:** more sockets per room, so check Durable Object cost and limits first.

### 14. Announcer and sound packs (S to M)

Themed audio and an optional spoken announcer, building on the 14 sounds already in the game.

- **Pros:** a stronger game-show feel with little engine work.

### 15. Community puzzle contributions (M)

A review process and licence for outside puzzles, kept apart from the private live deck.

- **Why:** native-authored decks cannot come from one person.
- **Pros:** scales content and language coverage, and gives contributors something concrete to do.
- **Risk:** it needs clear rules so the private deck never leaks and contributed puzzles are clean to use.

### 16. Public engine package (S to M)

Publish the pure game engine as its own MIT package.

- **Pros:** attracts contributors, and allows bots, text clients and other front ends.

### 17. A second game on jaantrik.dev (L)

A new game reusing `room-kit` for rooms, codes, tokens and alarms.

- **Why:** the monorepo was built for more than one game, and a second game proves it.
- **Pros:** more reasons to visit the site, and shared infrastructure pays off.

## Not planned

- **Accounts, leaderboards and persistent stats.** They bring authentication, privacy and moderation work, and cut against the "no names or IP addresses stored" stance. Revisit if there is clear demand.
- **Native apps.** A PWA (item 2) covers most of the need first.
- **AI-published puzzles.** Quality and cultural fit are too uneven. AI drafts reviewed by native speakers may be worth trying later.
