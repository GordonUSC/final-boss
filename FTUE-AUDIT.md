# First 120 seconds: audit, before and after (wc-ftue)

This audit was written on 2026-12-06 at 02:11 PST, on branch `wc-ftue`, rebased on origin/main 7fe64d8. The spec is in FTUE-SPEC.md, and the screenshots are in `qa/ftue-before-*.png` and `qa/ftue-after-*.png`. The raw timelines are the matching `qa/*.json` files.

## Method (measured run, scripted persona; no human playtest yet)

- **Setup.** Playwright WebKit with a fresh profile, `has_touch` and `is_mobile`, at 390x844 and 844x390.
- **Before** is the live site (`gordonusc.github.io/final-boss/worlds/` and `/play/`) as of 01:4x PST. **After** is this branch, served locally.
- **The persona** is a first-timer who skims and does what the screen says:
  - Each screen gets 1.5 s plus words/8 s (capped at 8 s), then a tap on the main button.
  - In play, it steers the touch stick toward the nearest ball on its side and taps THROW 0.6 s after holding one. It taps CATCH 0.25 s after a ball starts heading at it, and runs back when the prompt says RUN BACK.
- **Taps are real WebKit taps.** The stick is set through the same `touch.mx/mz` the pad writes. The script is in `/Volumes/Extreme SSD/darby-scratch/wc-ftue/measure.py`.
- **Times** are seconds from navigation start.
  - "Hit" is the persona's own throw putting someone out.
  - "Catch" is the persona's own catch.
  - "Max gap" is the longest stretch, from GO to 120 s, with no upbeat callout on screen.

**Caveat.** This persona is not a person. It reads faster than some newcomers and catches more steadily than many. The first human playtest is still to come (see the end).

## Before (live): what a newcomer meets

| | Worlds portrait | Worlds landscape | Sin City portrait | Sin City landscape |
|---|---|---|---|---|
| Screens before play | 4: division grid, board, rotate card, rules card | 3: grid, board, rules card | 6: controls picker, title, weekend board, rotate card, rules card, ro-sham-bo | 5: same, without rotate |
| Words before play | **717** | 434 | 539 | 467 |
| First tap that matters | 10.2 s (pick a division) | 11.2 s | 6.4 s (pick MOBILE) | 6.0 s |
| Playing | **37.1 s** | 39.4 s | 43.3 s | 40.5 s |
| First grab | 42.4 s | 61.5 s | 55.3 s | 49.9 s |
| First throw | 43.4 s | 62.7 s | 56.4 s | 51.7 s |
| First hit | **none by 120 s** | none | none | none |
| First catch | 42.2 s (a reflex tap) | none | 74.9 s | 112.0 s |
| Max gap with no positive feedback | 22.6 s | 16.1 s | 21.0 s | 18.7 s |

### Points of confusion found

1. **The first screen is a wall** (`before-portrait-00-picker`). It has 435 words in portrait: the event blurb, TODAY IN BANGKOK, then six division cards, each with chips like "3 m activation", "10 s Burden" and "No-Blocking at 3:00". A newcomer has to choose between six divisions before knowing what dodgeball is.
2. **The second screen is another wall** (`before-portrait-01-board`): pool standings, a rules line, and three buttons (PLAY, Sim this one, Change division).
3. **Rotate before playing.** In portrait, the "TURN IT SIDEWAYS" card blocks the match before it starts (`before-portrait-02-rotate`, `before-sc-portrait-03-rotate`).
4. **A rules card before the first touch.** It has 65 to 152 words of WDBF terms (`before-portrait-03-brief1`): "Burden", "activation line", "No-Blocking", "Teammate save".
5. **Sin City makes you choose controls first.** PC or MOBILE (`before-sc-portrait-00-edition`), although the PC edition is retired. Then comes a 168-word title with a player grid and five buttons, then a 225-word weekend board, and then a ro-sham-bo card that you must answer before anything moves.
6. **After GO, nothing tells you what to do.**
   - Teammates take the rush balls, and the newcomer stands on the back line. The first grab came 5 to 22 s after GO.
   - The old hints ("CATCH IT", "DASH, THEN THROW, hold DASH, throw on steps 4 to 7") arrive in no fixed order, and the dash one is an advanced move.
7. **Throwing too early is punished.** A rushed ball thrown before it clears the line is a DEAD BALL with a buzzer. Nothing on screen says why.
8. **Shame cues.** "MISS" pops over the opponent who dodged your throw. In the before runs, the persona's first several throws were dodged or caught.
9. **Long quiet stretches.** There were 16 to 23 s with nothing positive. Most were set and game changes: a rules card, a fun-fact card in Sin City game 2, and the line-up.

## After (wc-ftue)

| | Worlds portrait | Worlds landscape | Sin City portrait | Sin City landscape |
|---|---|---|---|---|
| Screens before play | **1** (one big PLAY) | 1 | 1 | 1 |
| Words before play | **34** | 34 | 27 | 27 |
| First tap that matters | 7.2 s (PLAY) | 7.0 s | 5.7 s | 6.1 s |
| Playing (target 15 s or under) | **11.5 s** | 11.2 s | **9.7 s** | 10.1 s |
| First grab | 16.9 s | 16.6 s | 15.1 s | 16.8 s |
| First throw | 17.7 s | 17.4 s | 15.9 s | 17.7 s |
| First hit (target 30 s or under) | **18.5 s** | 18.4 s | **16.7 s** | 18.6 s |
| First catch (target 60 s or under) | **20.9 s** | 21.0 s | **24.1 s** | 46.7 s |
| Max gap (target 10 s or under) | **8.1 s** | 7.9 s | **6.6 s** | 6.2 s |

The persona's first tap comes at about 7 s because it "reads" the home for 1.5 s plus 34 words / 8. A person who taps PLAY at once is playing about 4.5 s after the tap.

In Sin City landscape, the first catch came at 46.7 s. The first set-up lob came while the persona was still out of position from a game change. The lob now steers toward the newcomer and counts any CATCH tap while it is in the air, which is why it still lands well inside 60 s.

### Before and after, side by side (Worlds portrait, the hardest case)

| Moment | Before | After |
|---|---|---|
| First tap | 10.2 s | 7.2 s |
| Words read | 717 | 34 |
| Playing | 37.1 s | 11.5 s |
| First "I did it" | none by 120 s (no hit) | 16.9 s "GOT IT!", then 18.5 s "NICE HIT! They're out. You did that!" |
| First catch | 42.2 s (a reflex) | 20.9 s: "CATCH! Your teammate is back in!" |
| Something exciting | the crowd only at a set win | the crowd roar and the sign wave on the grab (16.9 s) and on the hit (18.5 s) |
| Longest silence | 22.6 s | 8.1 s |

### What changed (files: `game/game.js` FIRST RUN mixin, plus small hooks; `game/game.css`)

- **Home:** one PLAY with smart defaults.
  - Worlds: Team USA, Mixed Foam, so women and men play on one team.
  - Sin City: FINAL BOSS against THE SHELLEBRITIES.
  - The full picker and title stay one tap away.
  - The Sin City controls picker is skipped on a first run, since the PC edition is retired.
- **Match 1 skips:** the rules card, the rotate card, the ro-sham-bo card, the fun-fact card in the intro and in game 2, and the dash meter. Later rules cards in match 1 show one rule and turn over in 2.5 s.
- **One-verb prompts**, each dismissed by doing it:
  - RUN TO A BALL, then GOT IT!
  - RUN BACK
  - TAP THROW (We aim for you), then NICE HIT!, or CLOSE! and GRAB ANOTHER BALL
  - GET READY TO CATCH, then TAP CATCH!, then CATCH! Your teammate is back in!
  - MOVE TO DODGE, then DODGED!
  - The control being taught gets a white ring.
- **Assists (first match only, invisible):**
  - a sure-shot first throw;
  - the AI leaves the newcomer alone for 20 s;
  - a slow lob that follows the newcomer, where any tap while it flies is a catch;
  - a teammate pass after 5 s with no ball;
  - a softer opponent;
  - a THROW tap on an uncleared ball is held, so there is no dead-ball buzzer.
  - `RULES` and `WC.R` are untouched. test_ftue checks Sin City's 15 s control and the teammate save.
- **Kindness:**
  - No "MISS" over your throws. "YOU'RE OUT. It happens to everyone. A catch brings you back", then "YOU'RE STILL IN IT, now you play as #N".
  - Praise within 7 s of quiet.
  - The result reads "GREAT FIRST MATCH. Your first match: N hits, N catches. You're a dodgeball player now."
  - A gentle rotate tip, once, in portrait.
- **Returning players** skip all of it (`fbg-ftue`, or any older save). The pause menu has **Replay tutorial**.

## Scores (game-design-review card, first 120 s only)

| Lens | Before | After | Evidence |
|---|---|---|---|
| Flow (clear goals, right challenge) | 0 | 3 | Measured: one goal on screen at a time; hit at 17 to 19 s |
| Reward / punishment | 1 | 3 | Measured: a positive moment every 5 to 8 s; no MISS or buzzer in match 1 |
| Learning (Koster: grok in round 1) | 1 | 2 | Run, grab, throw, catch and dodge are each done once. Burden and No-Blocking still arrive by the in-match tips, untested with people |
| Elegance (the first screen) | 0 | 3 | 717 words became 34 |
| Juiciness | 2 | 3 | Grab, hit and catch each fire a banner, the roar, a sign wave and a haptic |

**Weakest point now:** UNKNOWN until a person plays it. The persona can't feel confusion. Next: a 5-minute playtest with two newcomers, one on a phone held tall and one with sound off. Record time to the first hit and catch, and ask "what did you think you were supposed to do?"
