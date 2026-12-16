import { icon, launch, nativeBar, region, regions, textSlot } from "@gabrielevierti/glyph";
import type { GlyphIconName, Screen } from "@gabrielevierti/glyph";
import nativeFont from "@gabrielevierti/glyph/fonts/g2-native.json?url";

/** A sample-data HUD study for Companion's G2 CES experience. */
type Card = {
  tab: string;
  icon: GlyphIconName;
  eyebrow: string;
  title: string;
  detail: string;
  source: string;
  meter: number;
};

const CARDS: Card[] = [
  {
    tab: "TODAY",
    icon: "sparkles",
    eyebrow: "NEXT ACTION / 02",
    title: "Meet at Booth 4112",
    detail: "Ask for the sensor demo.\nRecall the last conversation.",
    source: "PORTAL + MEMORY",
    meter: 0.68,
  },
  {
    tab: "PLACE",
    icon: "scan",
    eyebrow: "SCANNED PLACE / 03",
    title: "Prototype Area",
    detail: "3 things captured on phone.\nOne detail ready to remember.",
    source: "SCAN -> MEMORY",
    meter: 0.45,
  },
  {
    tab: "GO",
    icon: "navigation",
    eyebrow: "NEXT TURN / 07 MIN",
    title: "West Hall",
    detail: "Right at the atrium.\nRoute uses phone location.",
    source: "COMPASS",
    meter: 0.31,
  },
  {
    tab: "AGENTS",
    icon: "message",
    eyebrow: "AGENT / AWAITING YOU",
    title: "Follow-up drafted",
    detail: "Review before sending.\nOpen Terminal for live code.",
    source: "HERMES + HUB",
    meter: 0.86,
  },
];

const MARK = region(24, 65, 112, 112, { name: "mark" });

export function companionScreen(): Screen {
  let index = 0;

  return {
    name: "Companion",
    layout: regions("companion", [MARK]),
    text: [
      textSlot("brand", 24, 8, 360),
      textSlot("sample", 400, 8, 152, 1, { align: "right" }),
      textSlot("tab", 160, 48, 392),
      textSlot("eyebrow", 160, 79, 392),
      textSlot("title", 160, 111, 392, 2),
      textSlot("detail", 160, 164, 392, 3),
      textSlot("status", 24, 219, 528),
    ],
    onInput(event) {
      if (event.type === "scroll-down") index = (index + 1) % CARDS.length;
      else if (event.type === "scroll-up") index = (index + CARDS.length - 1) % CARDS.length;
      else if (event.type === "tap") index = (index + 1) % CARDS.length;
      else return false;
      return true;
    },
    render({ g, say }) {
      const card = CARDS[index];
      g.roundRect({ x: 26, y: 67, width: 108, height: 108 }, 18, { stroke: 6, width: 2 });
      g.roundRect({ x: 38, y: 79, width: 84, height: 84 }, 14, { stroke: 10, width: 1 });
      icon(g, card.icon, 80, 121, 53, 15);

      say("brand", "C O M P A N I O N", 3);
      say("sample", "CONCEPT", 1);
      say("tab", `${String(index + 1).padStart(2, "0")} / 04     ${card.tab}`, 3);
      say("eyebrow", card.eyebrow, 1);
      say("title", card.title, 4);
      say("detail", card.detail, 2);
      say("status", `${card.source}     ${nativeBar(card.meter, 8)}`, 1);
    },
  };
}

void launch({ title: "Companion G2 concept", screens: [companionScreen()], fonts: [nativeFont] });
