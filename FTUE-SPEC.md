# First 120 seconds: spec (wc-ftue)

Gordon, 12/6: "really really think about the first 120 seconds of the experience, making it super duper engaging, so no one feels [excluded], and they feel quick success that they are doing it right." Single player. Applies to World Championships (`worlds/`) and Sin City (`play/`, and the game embedded in `index.html`, same engine).

**Experience goal:** within 15 seconds a stranger is playing, and within 30 seconds they have done the one thing dodgeball is about (hit someone) and heard the crowd for it. Within 60 seconds they have made a catch that brings a teammate back. They never read a rule card, never get shamed, and never feel the game assumes they know dodgeball.

## Who this is for

Anyone opening a link on a phone: someone who has never played dodgeball, a kid, a parent, a non-gamer, a colorblind player, a player with sound off or reduced motion on.

The game must not assume any of these:
- dodgeball knowledge;
- landscape orientation;
- two thumbs;
- sound;
- the ability to tell red from green.

## The flow (first run only)

| Time | Beat | What the player sees | Dismissed by |
|---|---|---|---|
| 0 s | Home | One screen with about 25 words: the title, "Never played? Perfect. We'll show you as you go.", one big **PLAY** (72 px tall, 280 px wide, a gentle pulse), the default under it ("Team USA · Mixed Foam · women and men on one team"; Sin City: "FINAL BOSS · a friendly first match"), and a small "Choose a division" / "More ways to play" | Tapping PLAY |
| ~2 s after the tap | Walkout | The existing VS card (2.5 s), then the BANGKOK / ALL HEART banner | Automatic |
| ~5 s | Line up | No rules card. Sin City: no ro-sham-bo card (the newcomer's team rushes the 3 balls). No rotate card in portrait | Automatic GO |
| GO | **RUN TO A BALL** | One prompt, center-low, with a dashed ring around the move pad | Holding a ball |
| GO + 5 s | Assist | If you still have no ball, a teammate shouts "HERE YOU GO!" and passes you one (a real pass) | |
| on grab | **GOT IT!** | A banner, the crowd, the signs wiggle, a haptic tick | |
| rushed ball | **RUN BACK** | "Carry it behind your line, then throw" (move ring). A THROW tap before then is held and pointed back, instead of a DEAD BALL buzzer | The ball clears the line |
| cleared | **TAP THROW** | "We aim for you" (ring on THROW) | The throw |
| hit | **NICE HIT! They're out. You did that!** | A big banner, the roar, the sign wave | |
| miss | **CLOSE!** | "Grab another one and try again", then **GRAB ANOTHER BALL** | |
| after the first hit (or 20 s) | **HEADS UP!** / **GET READY TO CATCH** | The nearest opponent holding a ball calls it, then lobs a slow ball at your chest | |
| ball incoming | **TAP CATCH!** | A ring on CATCH, and half speed for 0.5 s (none with reduced motion) | The catch, or the ball landing |
| catch | **CATCH! Your teammate is back in!** | The existing catch-back beat plus a big banner | |
| missed lob | **GOOD TRY!** | "Another one is coming soon" (up to 3 set-ups) | |
| the next throw at you | **MOVE TO DODGE** | "or tap CATCH" | **DODGED! Quick feet** |
| any 9 s quiet | Praise | NICE HUSTLE / GOOD MOVES / THE CROWD LOVES IT / KEEP GOING / YOU BELONG HERE. Teammates' outs count as TEAM HIT! | |
| you are out | **YOU'RE OUT** | "It happens to everyone. A catch brings you back." Control moves to a teammate: **YOU'RE STILL IN IT, now you play as #N** | |
| after the first catch, portrait | Tip | A small "TIP: TURN SIDEWAYS FOR THE WHOLE COURT", once | |
| result | **GREAT FIRST MATCH** | "Your first match: N hits, N catches. You're a dodgeball player now." Portrait adds "Tip: turn your phone sideways to see the whole court." | |

After that first match, `fbg-ftue=done` is saved. The second match shows the rules card and the rotate card as before.

## Assists (first match only, invisible tuning, never rule changes)

`RULES` (Sin City: 15 s control, `saveOnTeammateCatch`) and `WC.R` are untouched. These assists apply only to the first match:
- **Sure first shot.** Until your first hit (up to 4 throws), the throw aims at the nearest opponent who is not holding a ball or braced to catch. Opponents do not see it in time, and its contact radius is 1.7x. A hit is still a normal out.
- **Softer hands against you.** The warm-up opponent's catch chance on your throws is x0.5.
- **Space to learn.** For the first 20 s (or until your first hit), AI throwers pick someone else when they can.
- **A set-up catch.** The lob is thrown at 0.55x speed, aimed at the chest. A CATCH tap any time while the lob is in the air counts as a clean catch, facing any way. The catch rule is unchanged: the thrower is out and your teammate comes back.
- **A teammate pass** after 5 s with no ball.
- **Weaker opponent.**
  - Worlds: the first match's ratings are lowered by 0.12, and Mixed Foam's first opponent is Côte d'Ivoire.
  - Sin City: the opponent is THE SHELLEBRITIES, the "easy" boss team ("would rather sing than sting").
- **The ro-sham-bo draw** (Sin City, game 1 only) goes to the newcomer's team. It is a random draw, fixed once.
- **No fact card in the first match** (Sin City game 2), and later rules cards in the first match show one rule, not six.
- **No "MISS" pop over an opponent who dodged your throw**; you get "CLOSE!" instead.
- **No dead ball from not knowing the rule.** A THROW tap on an uncleared rushed ball is held, with a RUN BACK prompt.

## Everyone included

| Need | How |
|---|---|
| Plain words | Prompts are 2 to 4 words plus one short line. No "Burden", "activation" or "WDBF" before play. "Never played? Perfect." |
| Big tap targets | PLAY is 72 px tall. The prompted control gets a 4 px white ring with a 4 to 12 px offset |
| One thumb, portrait | Portrait is fully playable. No rotate card in match 1. The rotate tip is gentle, once, after the first catch and on the result card |
| Colorblind safe | Prompts are white-framed text with a shape cue (a ring, or a dashed ring on the pad). Nothing relies on red or green |
| Reduced motion | No pulse or ring animation (a still ring instead), no slow-mo on the lob, and celebrations without shake (the engine's existing `rm` path) |
| Sound optional | Every cue is visual. Sound adds the roar and the haptic. Screen readers get every prompt (`aria-live`) |
| Nothing assumed | The game shows you, and doesn't tell you |
| Diverse players on screen | Worlds defaults to Mixed Foam, so women and men play on one Team USA with the full skin-tone range. Sin City is coed |

## Returning players

`fbg-ftue` is `new` or `done`. Any existing key marks a returning player, who skips all of this: `fbg-edition`, `fbg-worlds-v1`, `fbg-weekend-v1`, `fbg-you`, `fbg-post-v1` or `fbg-lastq`. **Replay tutorial** in the pause menu restarts the match with the teaching on.

## Measured targets

- Playing by 15 s or under.
- First hit by 30 s or under.
- First catch by 60 s or under.
- A positive feedback moment at least every 10 s.

FTUE-AUDIT.md has the before and after numbers.
