# Boss Rush • Captain’s Court playtest

Serve the repository root and open /play/ or /worlds/. Select Captain or press B. The extension attaches to each mounted game without rebuilding the generated bundle. The original bundle remains usable without this script. Run `node tests/captains-court.cjs` from the repository root with Node 24.

## The first match

Finish the existing introduction before testing targeting and boss modifiers. Tap a rival, use T to cycle, or open Captain to select by jersey. Y switches between hip and shin height on standard throws. Throw with J, catch or block with K. Lateral motion steers a timed deflection. Use R to inspect the strongest recorded play. J or GG during the handshake salutes both teams.

## What to playtest

| Rank | Changes in this build | Remaining work |
|---|---|---|
|1|Added weight transfer, follow-through, lateral lean and impact recovery to procedural poses.|Full foot IK and motion capture are outside this pass.|
|2|Direct target selection, extra lead on locked throws, retarget during windup and height selection.|Test curved special shots separately. Their original trajectories remain.|
|3|Perfect catch readout, miss feedback and directional timed blocks.|Balance speed and timing using match data.|
|4|Eight Sin City boss modifiers seeded by opponent ID. Open Captain for the current scouting tip.|No new character models or scripted campaign battles.|
|5|Half-speed timeline with seek, zoom, overhead view and optional 3D frame capture in Access.|Captured 3D uses the existing camera. Check memory and frame pacing.|
|6|Threat-driven cover calls, acknowledgments and bench reactions.|No persistent teammate relationship model.|
|7|Angle control conserves planar block speed, with spin and impact compression.|Existing format-specific rules still determine whether a ball stays live.|
|8|Focus, Small X, Wide X, Follow and Cover. Two-ball attacks require two available teammates.|Check interruption during possession changes.|
|9|One-versus-many count and comeback recognition.|Validate crowd timing on a real comeback.|
|10|Live count, catch totals, scoreboard and replay captions.|No full broadcast director.|
|11|Six existing player ratings displayed by jersey and name.|Tune roster balance separately.|
|12|Experimental direct WebRTC invite and answer flow for Sin City. Guest controls one opponent in tactical view. Host keeps simulation authority.|Test between two machines. Same network recommended. No matchmaking, relay, ranked or larger lobbies.|
|13|Five tracked Nina challenges during games with suggestions and badges.|Separate practice scenes are not included.|
|14|Five local ranks, win and catch totals, last ten results and badges.|No transfers or national selection.|
|15|Gamepad polling, larger action buttons and left-side captain controls.|Test on iOS and hardware controllers.|
|16|Crowd energy and sign motion follow volley pressure, with venue-specific captions.|No additional stadium assets.|
|17|Rivals change lanes in response to repeated targeting in Sin City.|Can be disabled in Access.|
|18|Automatic highlight selection, still download, portrait and landscape recording on supported browsers.|Silent canvas capture. Validate encoders on target devices.|
|19|Reciprocal nod and optional salute with local recognition.|Check readability with sound off.|
|20|Shape markers, ball outlines, warning rings, reduced motion, solo speed and control options.|Run accessibility playtests.|

## PC graphics

On desktop, Captain → Access exposes Auto, Performance, Balanced, High and Ultra. Auto evaluates 90-frame windows, steps down after two slow windows and recovers after six stable ones. High targets up to 8.29 million pixels and Ultra allows supersampling. Mobile keeps its original graphics controller.

Projected athlete height drives two levels of reduced limb geometry with hysteresis. The original faces, jerseys, athlete collision shapes, balls and court lines remain. The player, guest, carriers, bosses and targets receive full detail. A per-frame work cap amortizes proxy construction. Cached geometry shares the original colour attributes across kit changes.

The separate /unity/ launcher offers startup pixel budgets for desktop. This only changes WebGL drawing resolution. It does not modify the compiled C# scene or give Unity the browser game's mesh controller. Select the desired preset before starting a match. Applying immediately reloads the game.

## Release checks

The Node harness runs the shipped bundle and extension with test athletes, simulated inputs, a stub renderer and a real Three.js capsule mesh. It verifies selection, targeting, uncleared balls, timing, pose changes, replay bounds, directional block, score persistence, near/far geometry, automatic downshift/recovery and launch resolution math. It does not test a real GPU, DOM layout, WebRTC connectivity or codecs. Before merging, check both modes at 1080p, 1440p and 4K, measure frame times during a full rush, confirm overlay placement on small phones, verify a private match, and compare recordings with capture off and on.
