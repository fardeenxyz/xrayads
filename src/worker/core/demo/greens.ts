import type { DemoBrandDef } from './types';

export const halcyon: DemoBrandDef = {
  id: 'halcyongreens',
  query: 'halcyongreens.com',
  name: 'Halcyon Greens',
  domain: 'halcyongreens.com',
  category: 'DTC · greens powder',
  aliases: ['halcyon', 'halcyon-greens', 'halcyongreens', 'halcyongreens.com', 'ag1', 'ag1.com', 'athleticgreens', 'athleticgreens.com'],
  playbook: {
    headline: 'The three bets behind 14 active ads',
    summary:
      'Halcyon leads with gut health ("Your gut called. It wants greens.") but keeps circling back to taste. Authority testimonials and skeptic UGC both run long, and Google repeats the winning Meta hooks. LinkedIn is used only for hiring.',
    plays: [
      'Taste is the battleground: build a taste-proof hook that shows a skeptic finishing the scoop.',
      'Pair an expert and a skeptic in one creative — both formats already run 100+ days on their own.',
      'Watch the 3pm-slump TikTok angle; it is the newest bet in the set and the most transferable.',
      'LinkedIn is recruiting only — there is no B2B offer to counter here.',
    ],
  },
  seeds: [
    /* Meta (6) */
    {
      p: 'meta', f: 'video', d: 168,
      copy: 'Your gut called. It wants greens.\n\nHalcyon is 30 plants, 8 probiotics and 4 adaptogens in one daily scoop. Third-party tested. No grass taste.\n\n30% off your first order →',
      h: 'Your gut called.\nIt wants greens.', title: 'Your gut called. It wants greens.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:28',
      tr: '0:00 Your gut called. It wants greens.\n0:04 Thirty plants, eight probiotics, four adaptogens.\n0:11 One scoop in water. Ten seconds.\n0:18 No bloat. No grassy aftertaste.\n0:24 Halcyon. 30% off your first order.',
      a: ['Your gut called. It wants greens.', 'Personify gut health to make a daily habit feel urgent.', 'Relief — fixing digestion without effort', '30% off first order', "A daily greens powder that's easy on your gut and your taste buds.", 'UGC-style demo'],
    },
    {
      p: 'meta', f: 'video', d: 133,
      copy: "I'm a nutritionist and I actually take this.\n\nThird-party testing, 30 plants, no proprietary blends. Here's what I look for in a greens powder.\n\nTry Halcyon →",
      h: "I'm a nutritionist\nand I actually\ntake this.", title: "I'm a nutritionist and I actually take this.", cta: 'Learn more', lp: '/greens', fmt: 'Video · 0:31',
      tr: "0:00 I'm a nutritionist and I actually take this.\n0:05 I look for three things: full label, third-party testing, and no proprietary blends.\n0:16 Halcyon lists every gram.\n0:24 That's why it's on my counter.",
      a: ["I'm a nutritionist and I actually take this.", 'Borrow authority from a credible expert to overcome skepticism.', 'Trust — expert validation', '30% off first order', 'A transparent, third-party-tested greens powder.', 'Expert testimonial'],
    },
    {
      p: 'meta', f: 'image', d: 97,
      copy: '30 plants. 8 probiotics. 4 adaptogens. 1 scoop.\n\nEverything your plate is missing, in ten seconds a day.\n\nGet 30% off →',
      h: '30 plants. 8 probiotics.\n4 adaptogens. 1 scoop.', title: '30 plants. 8 probiotics. 4 adaptogens. 1 scoop.', cta: 'Shop now', lp: '/greens', fmt: 'Image',
      a: ['30 plants. 8 probiotics. 4 adaptogens. 1 scoop.', 'Stack the ingredient count as a value equation.', 'Rationality — more for less effort', '30% off first order', 'Complete daily nutrition in one scoop.', 'Ingredient count static'],
    },
    {
      p: 'meta', f: 'video', d: 58,
      copy: "POV: it's 3pm and you're reaching for a third coffee.\n\nSwap it for one scoop of Halcyon. Steady energy, no crash.\n\nStart your 14-day reset →",
      h: "POV: it's 3pm and\nyou're reaching for\na third coffee.", title: "POV: it's 3pm and you're reaching for a coffee.", cta: 'Shop now', lp: '/reset', fmt: 'Video · 0:21',
      tr: "0:00 POV: it's 3pm and you're reaching for your third coffee.\n0:06 Swap it for one scoop of Halcyon.\n0:11 Steady energy. No 4pm crash.\n0:16 Fourteen days. Feel the difference.",
      a: ["POV: it's 3pm and you're reaching for a third coffee.", 'Target the afternoon energy dip as a trigger moment.', 'Relief — escaping the afternoon crash', '14-day reset challenge', 'Steady energy without the caffeine crash.', 'POV UGC'],
    },
    {
      p: 'meta', f: 'image', d: 72,
      copy: 'Founder-led: why I spent two years getting the taste right.\n\nMost greens taste like a lawn. Halcyon tastes like mint and pineapple because I refused to ship it until it did.\n\nTaste the difference →',
      h: 'Why I spent two years\ngetting the taste right.', title: 'Why I spent two years getting the taste right.', cta: 'Learn more', lp: '/about', fmt: 'Image',
      a: ['Why I spent two years getting the taste right.', 'Founder story that turns the taste objection into a brand promise.', 'Connection — founder obsession', '30% off first order', 'A greens powder that actually tastes good.', 'Founder story static'],
    },
    {
      p: 'meta', f: 'video', d: 22,
      copy: 'My husband hates greens. He finished the whole tub.\n\nHalcyon tastes like mint and pineapple. Zero lawn flavour.\n\n30% off first order →',
      h: 'My husband hates greens.\nHe finished the whole tub.', title: 'My husband hates greens. He finished the whole tub.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:19',
      tr: '0:00 My husband hates greens.\n0:03 He finished the whole tub.\n0:07 Halcyon tastes like mint and pineapple.\n0:13 Zero lawn flavour. Thirty plants.\n0:16 Link below.',
      a: ['My husband hates greens. He finished the whole tub.', 'Use a skeptic testimonial to defuse the taste objection.', 'Amusement — the skeptic converts', '30% off first order', 'A greens powder even greens-haters finish.', 'UGC testimonial'],
    },

    /* Google (4) */
    {
      p: 'google', f: 'video', d: 142, copy: '', h: 'One scoop.\nThirty plants.', title: 'Halcyon Greens', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['One scoop. Thirty plants.', 'Short benefit-led pre-roll for search-adjacent viewers.', 'Clarity — simple daily habit', '30% off first order', 'Thirty plants in one daily scoop.', 'Pre-roll product demo'],
    },
    {
      p: 'google', f: 'video', d: 118, copy: '', h: 'Your gut called.\nIt wants greens.', title: 'Halcyon Greens', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['Your gut called. It wants greens.', 'Reuse the winning Meta hook in YouTube in-stream.', 'Relief — fixing digestion', '30% off first order', "A daily greens powder that's easy on your gut.", 'Pre-roll story'],
    },
    {
      p: 'google', f: 'image', d: 84, copy: '', h: '30 plants. 1 scoop.', title: 'Halcyon Greens', cta: 'Learn more', lp: '', fmt: 'Image ad · Google',
      a: ['30 plants. 8 probiotics. 4 adaptogens. 1 scoop.', 'Ingredient-count static for shopping placements.', 'Rationality — value stack', '30% off first order', 'Complete daily nutrition in one scoop.', 'Shopping static'],
    },
    {
      p: 'google', f: 'text', d: 49, copy: '', h: 'Daily greens, 30% off.', title: 'Halcyon Greens', cta: 'Learn more', lp: '', fmt: 'Text ad · Google',
      a: ['Daily greens powder with 30 plants and 8 probiotics. Third-party tested. 30% off your first order.', 'Search-style text ad for high-intent comparison shoppers.', 'Rationality — clear offer', '30% off first order', 'Third-party-tested greens in one scoop.', 'Text ad'],
    },

    /* TikTok (3) */
    {
      p: 'tiktok', f: 'video', d: 109,
      copy: '@HALCYON · SPONSORED\nOne scoop. Thirty plants. Ten seconds.',
      h: 'One scoop. Thirty plants.\nTen seconds.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:18',
      tr: '0:00 One scoop. Thirty plants. Ten seconds.\n0:05 Water, scoop, shake.\n0:09 It tastes like mint and pineapple, not a lawn.\n0:14 Thirty percent off your first one. Link below.',
      a: ['One scoop. Thirty plants. Ten seconds.', 'Speed-run the daily habit to show how low-effort it is.', 'Relief — effortless habit', '30% off first order', 'Thirty plants in ten seconds a day.', 'Ritual demo short'],
    },
    {
      p: 'tiktok', f: 'video', d: 76,
      copy: '@HALCYON · SPONSORED\nPOV: your 3pm slump called.',
      h: 'POV: your 3pm\nslump called.', cta: 'Shop now', lp: '/reset', fmt: 'Video · 0:22',
      tr: "0:00 POV: your 3pm slump called.\n0:04 It wants you to drink a third coffee.\n0:09 Don't. One scoop of Halcyon at noon.\n0:15 Steady energy through the afternoon.\n0:19 Link in bio.",
      a: ['POV: your 3pm slump called.', 'Dramatize the afternoon crash and position greens as the swap.', 'Relief — beating the slump', '14-day reset challenge', 'Steady afternoon energy without more coffee.', 'POV UGC'],
    },
    {
      p: 'tiktok', f: 'video', d: 38,
      copy: "@HALCYON · SPONSORED\nI ranked every greens powder so you don't have to. #1 was not the expensive one.",
      h: "I ranked every greens\npowder so you don't\nhave to.", cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:29',
      tr: "0:00 I ranked every greens powder so you don't have to.\n0:06 Taste, label transparency, price per serving.\n0:15 Number one wasn't the most expensive one.\n0:22 It was Halcyon. Thirty plants, no proprietary blend.\n0:26 Link below.",
      a: ["I ranked every greens powder so you don't have to.", 'Ranking format positions the brand as the informed pick.', 'Curiosity — the comparison payoff', '30% off first order', 'The best-rated greens powder for the money.', 'Ranking listicle UGC'],
    },

    /* LinkedIn (1) */
    {
      p: 'linkedin', f: 'text', d: 51,
      copy: 'Halcyon Greens is hiring a Director of Growth. Remote, US. Own paid social and creator partnerships for a fast-growing daily greens brand.',
      h: "We're hiring:\nDirector of Growth.", title: 'Halcyon Greens is hiring', cta: 'Apply', lp: '/careers', fmt: 'Text ad',
      a: ['Halcyon Greens is hiring a Director of Growth.', 'Recruiting ad that reveals the brand is scaling paid social in-house.', 'Ambition — join a growing brand', 'No explicit offer', 'A growth leadership role at a scaling DTC brand.', 'Recruiting text ad'],
    },
  ],
};

export const verdant: DemoBrandDef = {
  id: 'verdantdaily',
  query: 'verdantdaily.com',
  name: 'Verdant Daily',
  domain: 'verdantdaily.com',
  category: 'DTC · greens powder',
  aliases: ['verdant', 'verdantdaily', 'verdant-daily', 'verdantdaily.com'],
  playbook: {
    headline: 'The three bets behind 12 active ads',
    summary:
      'Verdant Daily sells transparency: "every gram listed, every batch tested" runs across Meta, Google and TikTok. Flavour variety (five flavours, a Matcha launch, a carousel) keeps the same audience buying, and every offer bundles a free frother with 20% off.',
    plays: [
      'Transparency is their moat — if you cannot match published lab reports, do not attack on proof.',
      'They own flavour variety. Rotating drops reactivate the same audience; counter with a single hero flavour done better.',
      'Every offer includes the free frother. A better low-cost tool add-on is an easy counter.',
      'Studio voiceover only — there is no founder or customer face in the set.',
    ],
  },
  seeds: [
    /* Meta (5) */
    {
      p: 'meta', f: 'video', d: 142,
      copy: 'One scoop. Thirty plants.\n\nVerdant Daily is the greens powder for people who read labels. Every gram listed. Every batch tested.\n\nFree frother + 20% off your first order →',
      h: 'One scoop.\nThirty plants.', title: 'One scoop. Thirty plants.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:26',
      tr: '0:00 One scoop. Thirty plants.\n0:05 No proprietary blends. Every gram on the label.\n0:12 Every batch third-party tested.\n0:19 Free frother with your first order.',
      a: ['One scoop. Thirty plants.', 'Label transparency as the core differentiator.', 'Trust — no hidden ingredients', 'Free frother + 20% off first order', 'A fully transparent greens powder with a free frother.', 'Studio voiceover video'],
    },
    {
      p: 'meta', f: 'video', d: 111,
      copy: 'Your morning coffee is missing something.\n\nAdd one scoop of Verdant Daily to your routine. Thirty plants, eight probiotics, zero crash.\n\n20% off + free frother →',
      h: 'Your morning coffee\nis missing something.', title: 'Your morning coffee is missing something.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:22',
      tr: '0:00 Your morning coffee is missing something.\n0:05 Thirty plants and eight probiotics.\n0:11 Zero crash. Zero lawn taste.\n0:16 20% off plus a free frother.',
      a: ['Your morning coffee is missing something.', 'Piggyback on an existing morning ritual instead of creating a new one.', 'Curiosity — an upgrade to a habit', 'Free frother + 20% off first order', 'An easy upgrade to your morning routine.', 'Studio voiceover video'],
    },
    {
      p: 'meta', f: 'carousel', d: 64,
      copy: 'Five flavours. One daily habit.\n\nOriginal, Mint, Berry, Citrus, and Matcha. Pick your favourite — or rotate.\n\nBuild your first box →',
      h: 'Five flavours.\nOne daily habit.', title: 'Five flavours. One daily habit.', cta: 'Shop now', lp: '/flavours', fmt: 'Carousel · 5 cards',
      a: ['Five flavours. One daily habit.', 'Flavour variety as a reason to subscribe instead of buy once.', 'Delight — choice and novelty', 'Free frother + 20% off first order', 'A greens powder you can rotate flavours with.', 'Carousel flavour lineup'],
    },
    {
      p: 'meta', f: 'image', d: 86,
      copy: "Every batch tested. Every gram listed.\n\nSee this month's lab report.\n\nRead the report →",
      h: 'Every batch tested.\nEvery gram listed.', title: 'Every batch tested. Every gram listed.', cta: 'Learn more', lp: '/lab-reports', fmt: 'Image',
      a: ['Every batch tested. Every gram listed.', 'Publish lab reports as a trust-building proof asset.', 'Trust — verifiable proof', 'Free frother + 20% off first order', 'A greens powder with nothing to hide.', 'Proof static'],
    },
    {
      p: 'meta', f: 'image', d: 31,
      copy: 'New: Matcha Greens.\n\nCeremonial-grade matcha plus thirty plants. Limited first run.\n\nJoin the waitlist →',
      h: 'New: Matcha Greens.', title: 'New: Matcha Greens.', cta: 'Shop now', lp: '/matcha', fmt: 'Image',
      a: ['New: Matcha Greens.', 'Launch a new flavour to reactivate the existing audience.', 'Curiosity — something new', 'Free frother + 20% off first order', 'A limited-edition matcha greens powder.', 'Launch static'],
    },

    /* Google (4) */
    {
      p: 'google', f: 'video', d: 128, copy: '', h: 'One scoop.\nThirty plants.', title: 'Verdant Daily', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['One scoop. Thirty plants.', 'Reuse the hero line in YouTube pre-roll.', 'Trust — transparent label', 'Free frother + 20% off first order', 'A fully transparent greens powder.', 'Studio voiceover pre-roll'],
    },
    {
      p: 'google', f: 'video', d: 102, copy: '', h: 'Your coffee is\nmissing something.', title: 'Verdant Daily', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['Your morning coffee is missing something.', 'Routine-upgrade hook in YouTube in-stream.', 'Curiosity — an upgrade to a habit', 'Free frother + 20% off first order', 'An easy upgrade to your morning routine.', 'Studio voiceover pre-roll'],
    },
    {
      p: 'google', f: 'image', d: 71, copy: '', h: 'Every batch tested.', title: 'Verdant Daily', cta: 'Learn more', lp: '', fmt: 'Image ad · Google',
      a: ['Every batch tested. Every gram listed.', 'Proof static for shopping placements.', 'Trust — verifiable proof', 'Free frother + 20% off first order', 'A greens powder with nothing to hide.', 'Shopping static'],
    },
    {
      p: 'google', f: 'text', d: 39, copy: '', h: '30 plants.\nEvery gram listed.', title: 'Verdant Daily', cta: 'Learn more', lp: '', fmt: 'Text ad · Google',
      a: ['Greens powder with 30 plants and a published lab report for every batch. Free frother + 20% off your first order.', 'Search-style text ad leading with transparency.', 'Rationality — proof and offer', 'Free frother + 20% off first order', 'Transparent greens with a free frother.', 'Text ad'],
    },

    /* TikTok (2) */
    {
      p: 'tiktok', f: 'video', d: 79,
      copy: '@VERDANT · SPONSORED\nFive flavours. One daily habit. Pick your favourite.',
      h: 'Five flavours.\nOne daily habit.', cta: 'Shop now', lp: '/flavours', fmt: 'Video · 0:24',
      tr: '0:00 Five flavours. One daily habit.\n0:05 Original, Mint, Berry, Citrus, Matcha.\n0:12 I rotate between Mint and Berry.\n0:18 Free frother with your first order.\n0:21 Link in bio.',
      a: ['Five flavours. One daily habit.', 'Flavour-rotation format made for repeatable TikTok content.', 'Delight — novelty', 'Free frother + 20% off first order', 'A greens powder you can rotate flavours with.', 'Flavour lineup UGC'],
    },
    {
      p: 'tiktok', f: 'video', d: 45,
      copy: "@VERDANT · SPONSORED\nWhat's in my greens powder? Every gram, listed.",
      h: "What's in my greens\npowder? Every gram,\nlisted.", cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:21',
      tr: "0:00 What's in my greens powder? Every gram, listed.\n0:05 Thirty plants. Eight probiotics.\n0:11 Every batch tested. The report is on the website.\n0:17 That's it. Link below.",
      a: ["What's in my greens powder? Every gram, listed.", 'Ingredient transparency as native TikTok content.', 'Trust — no hidden ingredients', 'Free frother + 20% off first order', 'A fully transparent greens powder.', 'Label read UGC'],
    },

    /* LinkedIn (1) */
    {
      p: 'linkedin', f: 'text', d: 58,
      copy: 'Verdant Daily is looking for a Supply Chain Manager to own our third-party testing and batch release process. Remote, US.',
      h: "We're hiring:\nSupply Chain Manager.", title: 'Verdant Daily is hiring', cta: 'Apply', lp: '/careers', fmt: 'Text ad',
      a: ['Verdant Daily is hiring a Supply Chain Manager.', 'Recruiting ad; no real B2B offer.', 'Ambition — join a growing brand', 'No explicit offer', 'A supply-chain role at a transparent greens brand.', 'Recruiting text ad'],
    },
  ],
};

export const fieldGreens: DemoBrandDef = {
  id: 'fieldgreens',
  query: 'fieldgreens.co',
  name: 'Field Greens Co',
  domain: 'fieldgreens.co',
  category: 'DTC · greens powder',
  aliases: ['field', 'fieldgreens', 'field-greens', 'fieldgreens.co', 'fieldgreens.com'],
  playbook: {
    headline: 'The two bets behind 10 active ads',
    summary:
      'Field Greens runs one play everywhere: attack the grass-taste objection, then discount with "Buy 2, get 1 free". It is the thinnest creative set in the category (10 ads), with no founder content and only one TikTok ad.',
    plays: [
      'They run one play — taste objection plus BOGO — on every platform.',
      'Thinnest creative set in the category (10 ads), no founder content: the easiest set to out-position.',
      'The free sample sachet is their newest bet; trial-led offers may be replacing straight discounts.',
    ],
  },
  seeds: [
    /* Meta (5) */
    {
      p: 'meta', f: 'image', d: 119,
      copy: "The greens that don't taste like grass.\n\nField Greens is 25 whole-food plants in a vanilla-mint scoop. Mix it with water, not your dignity.\n\nBuy 2, get 1 free →",
      h: "The greens that\ndon't taste like grass.", title: "The greens that don't taste like grass.", cta: 'Shop now', lp: '/greens', fmt: 'Image',
      a: ["The greens that don't taste like grass.", "Attack the category's biggest objection head-on.", 'Relief — finally a green that tastes fine', 'Buy 2, get 1 free', 'A greens powder that tastes like vanilla mint, not grass.', 'Objection-first static'],
    },
    {
      p: 'meta', f: 'image', d: 98,
      copy: "Buy 2, get 1 free. That's a 90-day supply for the price of 60.",
      h: 'Buy 2, get 1 free.\nThat\'s 90 days for the\nprice of 60.', title: 'Buy 2, get 1 free.', cta: 'Shop now', lp: '/offer', fmt: 'Image',
      a: ['Buy 2, get 1 free.', 'Volume discount framed as a 90-day supply.', 'Value — stock up and save', 'Buy 2, get 1 free', 'Ninety days of greens for the price of sixty.', 'Discount static'],
    },
    {
      p: 'meta', f: 'image', d: 74,
      copy: "Your first scoop is on us.\n\nNot sure about the taste? We'll send a free sample sachet with your first order.\n\nTry it risk-free →",
      h: 'Your first scoop\nis on us.', title: 'Your first scoop is on us.', cta: 'Shop now', lp: '/sample', fmt: 'Image',
      a: ['Your first scoop is on us.', 'Free sample sachet to lower the trial barrier.', 'Trust — risk-free trial', 'Free sample sachet + Buy 2 get 1 free', 'Try Field Greens risk-free.', 'Trial offer static'],
    },
    {
      p: 'meta', f: 'video', d: 52,
      copy: 'How to make greens taste good in 20 seconds.\n\nOne scoop, cold water, half a lemon. Shake. Done.\n\nBuy 2, get 1 free →',
      h: 'How to make greens\ntaste good in\n20 seconds.', title: 'How to make greens taste good in 20 seconds.', cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:20',
      tr: '0:00 How to make greens taste good in twenty seconds.\n0:04 One scoop. Cold water. Half a lemon.\n0:10 Shake it. Done.\n0:15 Vanilla mint, not lawn clippings.',
      a: ['How to make greens taste good in 20 seconds.', 'A how-to demo that makes the taste promise tangible.', 'Clarity — simple preparation', 'Buy 2, get 1 free', 'Greens that taste good in twenty seconds.', 'How-to demo'],
    },
    {
      p: 'meta', f: 'image', d: 37,
      copy: 'Vanilla mint. 25 plants. No lawn.',
      h: 'Vanilla mint.\n25 plants. No lawn.', title: 'Vanilla mint. 25 plants. No lawn.', cta: 'Shop now', lp: '/greens', fmt: 'Image',
      a: ['Vanilla mint. 25 plants. No lawn.', 'Short punchy flavour claim for low-cost placements.', 'Curiosity — a better-tasting green', 'Buy 2, get 1 free', 'A vanilla-mint greens powder with 25 plants.', 'Punchy static'],
    },

    /* Google (3) */
    {
      p: 'google', f: 'video', d: 106, copy: '', h: "The greens that\ndon't taste like grass.", title: 'Field Greens Co', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ["The greens that don't taste like grass.", 'Objection-first line in YouTube pre-roll.', 'Relief — a green that tastes fine', 'Buy 2, get 1 free', 'A greens powder that tastes like vanilla mint.', 'Pre-roll product demo'],
    },
    {
      p: 'google', f: 'image', d: 88, copy: '', h: 'Buy 2, get 1 free.', title: 'Field Greens Co', cta: 'Learn more', lp: '', fmt: 'Image ad · Google',
      a: ['Buy 2, get 1 free.', 'Discount-led static for shopping placements.', 'Value — stock up and save', 'Buy 2, get 1 free', 'Ninety days of greens for the price of sixty.', 'Shopping static'],
    },
    {
      p: 'google', f: 'text', d: 61, copy: '', h: 'Vanilla mint. 25 plants.\nBuy 2 get 1 free.', title: 'Field Greens Co', cta: 'Learn more', lp: '', fmt: 'Text ad · Google',
      a: ['Vanilla-mint greens powder with 25 plants. Buy 2, get 1 free.', 'Search-style text ad leading with taste and discount.', 'Rationality — taste and value', 'Buy 2, get 1 free', 'A great-tasting greens powder at a discount.', 'Text ad'],
    },

    /* TikTok (1) */
    {
      p: 'tiktok', f: 'video', d: 67,
      copy: "@FIELDGREENS · SPONSORED\nI tried the greens that claim they don't taste like grass. They don't.",
      h: "I tried the greens that\nclaim they don't taste\nlike grass. They don't.", cta: 'Shop now', lp: '/greens', fmt: 'Video · 0:23',
      tr: "0:00 I tried the greens that claim they don't taste like grass.\n0:07 They don't. It's vanilla mint.\n0:13 Twenty-five plants, no lawn flavour.\n0:18 Buy two, get one free. Link below.",
      a: ["I tried the greens that claim they don't taste like grass.", 'Skeptic-tested review format to validate the taste claim.', 'Trust — tested by someone like me', 'Buy 2, get 1 free', "A greens powder that actually doesn't taste like grass.", 'Skeptic review UGC'],
    },

    /* LinkedIn (1) */
    {
      p: 'linkedin', f: 'text', d: 43,
      copy: 'Field Greens Co is hiring a DTC Growth Marketer to run paid social and retention. Remote, US.',
      h: "We're hiring:\nDTC Growth Marketer.", title: 'Field Greens Co is hiring', cta: 'Apply', lp: '/careers', fmt: 'Text ad',
      a: ['Field Greens Co is hiring a DTC Growth Marketer.', 'Recruiting ad; not a B2B play.', 'Ambition — join a growing brand', 'No explicit offer', 'A growth role at a DTC greens brand.', 'Recruiting text ad'],
    },
  ],
};

export const rooted: DemoBrandDef = {
  id: 'rootedritual',
  query: 'rootedritual.com',
  name: 'Rooted Ritual',
  domain: 'rootedritual.com',
  category: 'DTC · cacao greens',
  aliases: ['rooted', 'rootedritual', 'rooted-ritual', 'rootedritual.com'],
  playbook: {
    headline: 'The two bets behind 9 active ads',
    summary:
      'Rooted Ritual is the smallest set (9 ads) and the most focused: every creative sells the 3pm coffee swap with a $9 first month. It leans on creator UGC on TikTok and is hiring a community manager — expect TikTok volume to grow.',
    plays: [
      'Every creative sells one thing: replace your third coffee with Rooted Ritual for $9.',
      'They are hiring a community manager — TikTok volume is likely to grow.',
      'No founder content and no carousel: those are open lanes.',
    ],
  },
  seeds: [
    /* Meta (4) */
    {
      p: 'meta', f: 'video', d: 96,
      copy: 'POV: your 3pm slump called.\n\nRooted Ritual is a cacao-and-greens blend for the afternoon dip. 20 plants, 4 mushrooms, 40mg natural caffeine from guayusa.\n\nFirst month for $9 →',
      h: 'POV: your 3pm\nslump called.', title: 'POV: your 3pm slump called.', cta: 'Shop now', lp: '/ritual', fmt: 'Video · 0:24',
      tr: '0:00 POV: your 3pm slump called.\n0:04 It wants a third coffee.\n0:09 Give it Rooted Ritual instead. Cacao, greens, and guayusa.\n0:16 Forty milligrams of natural caffeine. No crash.\n0:21 First month for nine dollars.',
      a: ['POV: your 3pm slump called.', 'Own the afternoon energy dip with a caffeinated greens blend.', 'Relief — beating the slump', 'First month for $9', 'An afternoon ritual that replaces your third coffee.', 'POV UGC'],
    },
    {
      p: 'meta', f: 'video', d: 84,
      copy: "Your afternoon coffee, but it's actually good for you.\n\nCacao + 20 plants + 4 mushrooms. One scoop, warm or iced.\n\nFirst month for $9 →",
      h: "Your afternoon coffee,\nbut it's actually\ngood for you.", title: "Your afternoon coffee, but it's actually good for you.", cta: 'Shop now', lp: '/ritual', fmt: 'Video · 0:21',
      tr: "0:00 Your afternoon coffee, but it's actually good for you.\n0:05 Cacao, twenty plants, four mushrooms.\n0:11 One scoop. Warm or iced.\n0:16 First month is nine dollars.",
      a: ["Your afternoon coffee, but it's actually good for you.", 'Position as a coffee replacement rather than a supplement.', 'Curiosity — a better afternoon drink', 'First month for $9', 'A feel-good afternoon drink that replaces coffee.', 'Studio voiceover video'],
    },
    {
      p: 'meta', f: 'video', d: 49,
      copy: "I replaced my 3pm coffee with this for 14 days. Here's what happened.",
      h: 'I replaced my 3pm coffee\nwith this for 14 days.', title: "I replaced my 3pm coffee with this for 14 days.", cta: 'Shop now', lp: '/ritual', fmt: 'Video · 0:27',
      tr: "0:00 I replaced my 3pm coffee with this for fourteen days.\n0:06 Day one: I missed the coffee.\n0:12 Day five: no 4pm crash.\n0:19 Day fourteen: I still have the afternoon one.\n0:24 It's called Rooted Ritual.",
      a: ['I replaced my 3pm coffee with this for 14 days.', 'A day-by-day experiment format that proves the energy claim.', 'Curiosity — the 14-day payoff', 'First month for $9', 'A two-week swap that ends the afternoon crash.', 'Experiment diary UGC'],
    },
    {
      p: 'meta', f: 'image', d: 28,
      copy: '20 plants. 4 mushrooms. 1 afternoon ritual.\n\nNo crash. No jitters. Just the dip, handled.\n\nFirst month for $9 →',
      h: '20 plants. 4 mushrooms.\n1 afternoon ritual.', title: '20 plants. 4 mushrooms. 1 afternoon ritual.', cta: 'Shop now', lp: '/ritual', fmt: 'Image',
      a: ['20 plants. 4 mushrooms. 1 afternoon ritual.', 'Ingredient stack static for retargeting.', 'Rationality — a simple formula', 'First month for $9', 'An afternoon ritual with 20 plants and 4 mushrooms.', 'Ingredient static'],
    },

    /* Google (2) */
    {
      p: 'google', f: 'video', d: 73, copy: '', h: 'POV: your 3pm\nslump called.', title: 'Rooted Ritual', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['POV: your 3pm slump called.', 'Hero hook in YouTube pre-roll.', 'Relief — beating the slump', 'First month for $9', 'An afternoon ritual that replaces your third coffee.', 'Pre-roll UGC'],
    },
    {
      p: 'google', f: 'text', d: 55, copy: '', h: 'Cacao greens.\nFirst month $9.', title: 'Rooted Ritual', cta: 'Learn more', lp: '', fmt: 'Text ad · Google',
      a: ['Cacao greens blend with 20 plants and 4 mushrooms. First month for $9.', 'Search-style text ad leading with the trial price.', 'Rationality — low-risk trial', 'First month for $9', 'A caffeinated greens ritual for $9.', 'Text ad'],
    },

    /* TikTok (2) */
    {
      p: 'tiktok', f: 'video', d: 61,
      copy: '@ROOTEDRITUAL · SPONSORED\nPOV: your 3pm slump called.',
      h: 'POV: your 3pm\nslump called.', cta: 'Shop now', lp: '/ritual', fmt: 'Video · 0:20',
      tr: "0:00 POV: your 3pm slump called.\n0:04 It wants a third coffee.\n0:08 Give it cacao, twenty plants, four mushrooms.\n0:14 No crash. First month is nine dollars.\n0:17 Link in bio.",
      a: ['POV: your 3pm slump called.', 'Same winning POV on TikTok with creator-led delivery.', 'Relief — beating the slump', 'First month for $9', 'An afternoon ritual that replaces your third coffee.', 'POV UGC'],
    },
    {
      p: 'tiktok', f: 'video', d: 34,
      copy: '@ROOTEDRITUAL · SPONSORED\nThings I do instead of a third coffee.',
      h: 'Things I do instead\nof a third coffee.', cta: 'Shop now', lp: '/ritual', fmt: 'Video · 0:18',
      tr: '0:00 Things I do instead of a third coffee.\n0:03 Number one: Rooted Ritual. Cacao, greens, mushrooms.\n0:11 Number two: a walk. Number three: more Rooted Ritual.\n0:15 First month is nine dollars.',
      a: ['Things I do instead of a third coffee.', 'Listicle format that hides a product ad inside lifestyle content.', 'Amusement — relatable list', 'First month for $9', 'A feel-good swap for your third coffee.', 'Listicle UGC'],
    },

    /* LinkedIn (1) */
    {
      p: 'linkedin', f: 'text', d: 22,
      copy: 'Rooted Ritual is hiring a Community Manager to grow our creator program. Remote, US.',
      h: "We're hiring:\nCommunity Manager.", title: 'Rooted Ritual is hiring', cta: 'Apply', lp: '/careers', fmt: 'Text ad',
      a: ['Rooted Ritual is hiring a Community Manager.', 'Recruiting ad; no B2B offer.', 'Ambition — join a growing brand', 'No explicit offer', 'A community role at a fast-growing ritual brand.', 'Recruiting text ad'],
    },
  ],
};
