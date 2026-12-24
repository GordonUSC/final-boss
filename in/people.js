// One entry per person. moment = prompt 1 (true, and already public, in the card album, or Gordon's own post).
// power/effect/does = prompt 3 (changes how the game plays from then on). Sources: ~/work/final-boss-portal-20261224/PEOPLE.md
const P=[
{id:"fiore",clue:"Our coach",n:"1",name:"Nina Fiore",jn:"FIORE",body:"body_w2",h:.93,skin:"#e3ad88",hair:"#2c1a12",sheet:1,col:"#FF8CC0",
 moment:"Our coach, and a teammate since Ball That! Gordon, on a great catcher in London: “He is the Nina Fiore of London all catches, all day.”",power:"Coach's eye",effect:"guide",does:"Now you can see where the ball is headed."},
{id:"hawkins",clue:"First in, every season",n:"3",name:"Mark Hawkins",jn:"HAWKINS",body:"athlete",ink:"hawkins_ink",h:1.06,skin:"#e3ad92",hair:"#8d8b88",sheet:1,col:"#5BC8FF",
 moment:"First in, every season. When sign-ups open, Mark is the first to text the captain.",power:"First in",effect:"fast",does:"Everyone moves quicker, starting with you."},
{id:"bellamy",clue:"The captain",n:"4",name:"Gordon Bellamy",jn:"BELLAMY",body:"athlete",h:1.01,skin:"#6a4029",hair:"#1b1210",sheet:1,col:"#FFC93C",
 moment:"Last one on court at Sin City, three on one: “For one moment, my universe slowed down.”",power:"Slow the universe",effect:"slow",does:"The ball takes its time."},
{id:"werten",clue:"The captain's nephew",n:"5",name:"Werten Bellamy III",jn:"BELLAMY III",body:"athlete",h:1.04,skin:"#8a5a3c",hair:"#17100c",sheet:1,col:"#7EE081",
 moment:"Gordon's nephew. “Other families do xmas, we do dodgeball, it's our family holiday.”",power:"Family business",effect:"wide",does:"Two Bellamys cover more floor. Your reach just grew."},
{id:"reed",clue:"Streamed 161 hours straight",n:"6",name:"Casey Reed",jn:"REED",body:"athlete_w",h:.98,skin:"#e9b997",hair:"#7a4a24",sheet:1,col:"#C99BFF",
 moment:"Chairs USA Dodgeball's Gender Diversity Committee. Also set a Guinness World Record: 161 hours of streaming, nonstop. Casey does not leave early.",power:"Right behind you",effect:"save",does:"Miss one, and Casey gets a hand on it."},
{id:"kramer",clue:"The pro pitcher",n:"36",name:"Matt Kramer",jn:"KRAMER",body:"athlete",h:1.05,skin:"#eec3a0",hair:"#6b4a2a",sheet:1,col:"#FF9A4D",
 moment:"Pro pitcher, now a dodgeballer. Matt taught Gordon AI and Gordon is teaching Matt this. January is Matt's first Sin City.",power:"Heater",effect:"heat",does:"A dropped ball comes straight back. No waiting."},
{id:"ketchum",clue:"The Hammer",n:"83",name:"Andrew Ketchum",jn:"KETCHUM",body:"athlete",h:.95,skin:"#d6a07a",hair:"#24170f",sheet:1,col:"#FF6B6B",
 moment:"“The most feared arm in dodgeball, even in foam.” Gold with Team USA. “Team USA is the ultimate honor for me.”",power:"The Hammer",effect:"back",does:"The Boss just took three steps back."},
{id:"benedetto",clue:"On the very first Sin City team",n:"67",name:"David Benedetto",jn:"BENEDETTO",body:"body_c",h:1.03,skin:"#c69071",hair:"#2a1d14",sheet:1,col:"#4FE0D0",
 moment:"On Gordon's very first Sin City team, the Dodging Divas, in 2015. Back for this one.",power:"Since day one",effect:"step",does:"The whole line starts to move together."},
{id:"cooper",clue:"The tall new one",n:"10",name:"Cooper",jn:"COOPER",body:"body_c",h:1.12,skin:"#d9a884",hair:"#4a3020",sheet:1,col:"#B8E04A",
 moment:"New this season. All we'll tell you so far: lovely, and tall.",power:"High hands",effect:"tall",does:"Nothing sails over this team now."},
{id:"heally",clue:"Has the bag",n:"24",name:"Joe Heally",jn:"HEALLY",body:"athlete",ink:"heally_ink",inkAll:1,glasses:1,wide:1.15,h:1.05,skin:"#efc0a8",hair:"#3a2b22",col:"#FFFFFF",last:1,
 moment:"“Low key pre-tournament MVP, Joe Heally, who is going to figure out how on earth to pack all this every year.”",power:"The bag",effect:"bag",does:"Nobody had to catch Joe back in. Joe has the last ball."}];
export const STANDS=[
["Jake Mason","Started WeHo Dodgeball, and choreographed Gordon and Joe's wedding dance."],
["Angela Roseboro","Home base for the team at Sin City 2024. Gordon, to Angela: “Your wisdom is a guiding light.”"],
["Matt Levine","Our Las Vegas local. Already in the parking lot, with three faster routes and a hydration plan."],
["Robert Rea","Co-captain, and the Rea in BEAREA 51. Gordon: “a bundle of love and talent.”"],
["Mason Bailey","MaseFace, #13. “You're not heavy, you're the trophy!!”"],
["Myke Bailey","Played for BEAREA 51 and designed the shirts."],
["Eric Francksen","Original WeHo dodgeballer and former Sin City ref. “The Pride of Wisconsin Dodgeball!!”"]];
export default P;
