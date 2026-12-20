import type { DemoBrandDef } from './types';

export const ridgeline: DemoBrandDef = {
  id: 'ridgelinesupply',
  query: 'ridgelinesupply.com',
  name: 'Ridgeline Supply',
  domain: 'ridgelinesupply.com',
  category: 'DTC · everyday carry',
  aliases: ['ridge', 'ridge.com', 'ridgeline', 'ridgeline-supply', 'ridgelinesupply.com', 'ridgewallet.com', 'ridge-wallet', 'ridge-wallet.com'],
  playbook: {
    headline: 'The four bets behind 24 active ads',
    summary:
      'Ridgeline is running a full-funnel everyday-carry play: a 214-day wallet-switch video on Meta is the anchor, while YouTube pre-roll repeats the same hook and TikTok carries UGC variants. Every offer routes to the same 20%-off first order or a lifetime warranty, and LinkedIn exists purely for corporate gifting.',
    plays: [
      'Lead with the wallet-switch story: the 214-day "Your wallet called. It\'s done." hook is the longest-running ad in the set — test a fresh variant before anything else.',
      'Bundle the key holder into the hero offer. The kit ad is 63 days in and repeats the "free add-on" mechanic.',
      'Put the lifetime warranty on camera in pre-roll — Ridgeline runs it on both Meta and YouTube.',
      'If you sell B2B, expect a gifting angle on LinkedIn. If you are DTC, don\'t spend there.',
    ],
  },
  seeds: [
    /* ---------------- Meta (10) ---------------- */
    {
      p: 'meta', f: 'video', d: 214,
      copy: "Your wallet called. It's done.\n\nRidgeline is the slim, RFID-blocking wallet built for 6 cards and nothing else. Aerospace aluminum, lifetime warranty, free shipping over $75.\n\n20% off your first order →",
      h: "Your wallet called.\nIt's done.", title: "Your wallet called. It's done.", cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:22',
      tr: "0:00 Your wallet called. It's done.\n0:03 Six cards. One pocket. Nothing else.\n0:08 Aerospace aluminum, RFID blocking, and a lifetime warranty.\n0:14 It's the last wallet you'll ever buy — and right now it's 20% off.\n0:20 Ridgeline Supply. Link below.",
      a: ["Your wallet called. It's done.", 'Replace the overstuffed wallet with a slim, lifetime-guaranteed alternative.', 'Relief — letting go of the old wallet', '20% off first order', 'A slimmer wallet that holds 6 cards, backed by a lifetime warranty.', 'UGC video'],
    },
    {
      p: 'meta', f: 'image', d: 63,
      copy: 'Buy the wallet. Get the key holder free.\n\nThe Everyday Kit: our slim aluminum wallet plus the key holder that replaced your keyring. Free shipping over $75.\n\nLimited time →',
      h: 'Buy the wallet.\nGet the key holder free.', title: 'Buy the wallet. Get the key holder free.', cta: 'Shop now', lp: '/everyday-kit', fmt: 'Image',
      a: ['Buy the wallet. Get the key holder free.', 'Bundle the hero wallet with an easy add-on to lift order value.', 'Value — getting something extra', 'Free key holder with wallet purchase', 'Two everyday essentials for the price of one.', 'Static offer card'],
    },
    {
      p: 'meta', f: 'carousel', d: 122,
      copy: 'Three wallets. One decision.\n\nSlim, Slimmer, Slimmest. Compare all three and pick the one that fits how you actually carry.\n\nTake the 30-second quiz →',
      h: 'Three wallets.\nOne decision.', title: 'Three wallets. One decision.', cta: 'Shop now', lp: '/compare', fmt: 'Carousel · 3 cards',
      a: ['Three wallets. One decision.', 'Reduce choice paralysis with a direct product comparison.', 'Confidence — making the right pick', 'No explicit offer', 'A side-by-side comparison that makes the choice obvious.', 'Carousel comparison'],
    },
    {
      p: 'meta', f: 'video', d: 148,
      copy: 'The wallet that outlives your phone.\n\nAerospace-grade aluminum. Lifetime warranty. If it ever fails, we replace it — no receipt needed.\n\nSee why 40,000 people switched →',
      h: 'The wallet that\noutlives your phone.', title: 'The wallet that outlives your phone.', cta: 'Learn more', lp: '/warranty', fmt: 'Video · 0:18',
      tr: '0:00 The wallet that outlives your phone.\n0:04 Aerospace-grade aluminum, machined to 0.1mm.\n0:09 If it ever fails, we replace it. No receipt. No questions.\n0:15 Ridgeline. Built for the long haul.',
      a: ['The wallet that outlives your phone.', 'Win on durability and a no-questions lifetime warranty.', 'Security — buy once, never again', 'Lifetime warranty', 'One wallet, guaranteed for life.', 'Product demo video'],
    },
    {
      p: 'meta', f: 'image', d: 41,
      copy: "Dads don't want another tie. Give him the last wallet he'll ever need.\n\nFather's Day shipping cutoff: June 12.\n\nShop gifts →",
      h: "Dads don't want\nanother tie.", title: "Dads don't want another tie.", cta: 'Shop now', lp: '/gifts', fmt: 'Image',
      a: ["Dads don't want another tie.", 'Seasonal gift positioning against cliché gift categories.', 'Relief — finding a gift that lands', '20% off first order', "A gift he'll use every day for years.", 'Static offer card'],
    },
    {
      p: 'meta', f: 'video', d: 97,
      copy: "What's actually in my wallet (nothing I don't use)\n\nA 20-second pocket dump: ID, two cards, insurance card, and a backup bill. That's it.\n\nSee the everyday wallet →",
      h: "What's actually\nin my wallet", title: "What's actually in my wallet", cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:20',
      tr: "0:00 What's actually in my wallet?\n0:03 ID. Debit card. Credit card. Insurance card. And a twenty for the farmers market.\n0:11 That's four cards and one bill. My old wallet had twelve receipts.\n0:16 Ridgeline holds exactly what I use. Nothing I don't.",
      a: ["What's actually in my wallet (nothing I don't use)", 'Show a real pocket dump to make slim carry feel practical.', 'Curiosity — everyday transparency', '20% off first order', 'A wallet sized for what you actually carry.', 'UGC pocket dump'],
    },
    {
      p: 'meta', f: 'image', d: 33,
      copy: 'Your back pocket deserves better.\n\nStop sitting on a brick. Ridgeline is 2.8mm thin, so your phone and your wallet finally get along.\n\nGet 20% off →',
      h: 'Your back pocket\ndeserves better.', title: 'Your back pocket deserves better.', cta: 'Shop now', lp: '/wallet', fmt: 'Image',
      a: ['Your back pocket deserves better.', 'Target the physical discomfort of a bulky bifold.', 'Relief — comfort in your pocket', '20% off first order', 'A 2.8mm wallet that disappears in your pocket.', 'Static offer card'],
    },
    {
      p: 'meta', f: 'video', d: 176,
      copy: "I dropped my wallet in a river. It came back fine.\n\nTrue story. Aluminum shell, sealed cards, lifetime warranty. Not a sponsored fairytale — a customer's video.\n\nWatch →",
      h: 'I dropped my wallet\nin a river. It came\nback fine.', title: 'I dropped my wallet in a river.', cta: 'Learn more', lp: '/reviews', fmt: 'Video · 0:27',
      tr: "0:00 I dropped my wallet in a river.\n0:04 Two days later I found it on the rocks. Cards dry inside.\n0:11 Ridgeline said if it ever fails they'll replace it. It didn't fail.\n0:19 I've had it four years. It looks new.",
      a: ['I dropped my wallet in a river. It came back fine.', "Prove durability with a customer's real story.", 'Trust — proof over promises', 'Lifetime warranty', 'A wallet that survives real life.', 'Customer story video'],
    },
    {
      p: 'meta', f: 'image', d: 12,
      copy: 'New: Matte Black, back in stock.\n\nOur most requested finish returned this morning. Same slim profile, same lifetime warranty.\n\nGet notified before it sells out →',
      h: 'Matte Black\nis back.', title: 'Matte Black is back in stock.', cta: 'Shop now', lp: '/matte-black', fmt: 'Image',
      a: ['Matte Black is back in stock.', 'Scarcity drop for the most requested colorway.', 'Urgency — fear of missing out', 'No explicit offer', 'The most requested finish, restocked.', 'Product drop static'],
    },
    {
      p: 'meta', f: 'video', d: 151,
      copy: "Why I started Ridgeline (I was tired of sitting on my wallet)\n\nFounder story. One wallet, one warranty, and a promise that we'll never sell you a second one.\n\nRead our story →",
      h: 'Why I started Ridgeline', title: 'Why I started Ridgeline', cta: 'Learn more', lp: '/about', fmt: 'Video · 0:34',
      tr: "0:00 I was tired of sitting on my wallet every day.\n0:05 So I made a thinner one. Then a stronger one.\n0:12 Ten prototypes later, here we are.\n0:18 We promise you'll never need to buy a second wallet. If it fails, we replace it.\n0:27 That's the whole company.",
      a: ['Why I started Ridgeline (I was tired of sitting on my wallet)', 'Founder-led origin story to build brand trust.', 'Connection — founder authenticity', 'Lifetime warranty', 'A brand that stands behind one wallet for life.', 'Founder talking head'],
    },

    /* ---------------- Google (5) ---------------- */
    {
      p: 'google', f: 'video', d: 186,
      copy: '', h: 'I carried the same wallet\nfor 9 years. Then I\ntried this.', title: 'Ridgeline Supply', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['I carried the same wallet for 9 years. Then I tried this.', 'Personal testimonial that frames the switch as overdue.', 'Curiosity — the overdue upgrade', '20% off first order', 'A slimmer wallet that holds 6 cards, backed by a lifetime warranty.', 'Pre-roll story'],
    },
    {
      p: 'google', f: 'video', d: 97,
      copy: '', h: '6 cards. One pocket.\nNothing else.', title: 'Ridgeline Supply', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['The wallet, re-engineered for 6 cards and nothing else.', 'Feature-led pre-roll that leads with the exact capacity.', 'Clarity — no-nonsense utility', 'Free shipping over $75', 'A wallet with room for exactly what you carry.', 'Pre-roll product demo'],
    },
    {
      p: 'google', f: 'image', d: 142,
      copy: '', h: 'Outlives\nyour phone.', title: 'Ridgeline Supply', cta: 'Learn more', lp: '', fmt: 'Image ad · Google',
      a: ['The wallet that outlives your phone.', 'Durability claim placed where high-intent shoppers compare.', 'Security — buy once', 'Lifetime warranty', 'A lifetime-guaranteed aluminum wallet.', 'Shopping static'],
    },
    {
      p: 'google', f: 'text', d: 58,
      copy: '', h: 'Slim. Aluminum.\nGuaranteed for life.', title: 'Ridgeline Supply', cta: 'Learn more', lp: '', fmt: 'Text ad · Google',
      a: ['Slim aluminum wallet. Lifetime warranty. Free shipping over $75.', 'Search-style value stack for comparison shoppers.', 'Rationality — feature-price clarity', 'Free shipping over $75', 'A slim wallet with a lifetime warranty.', 'Text ad'],
    },
    {
      p: 'google', f: 'video', d: 77,
      copy: '', h: 'Dropped it in a river.\nStill works.', title: 'Ridgeline Supply', cta: 'Learn more', lp: '', fmt: 'Video ad · Google',
      a: ['I dropped my wallet in a river. It came back fine.', 'Reuse the strongest proof story in YouTube in-stream.', 'Trust — proof over promises', 'Lifetime warranty', 'A wallet that survives real life.', 'Customer story pre-roll'],
    },

    /* ---------------- TikTok (5) ---------------- */
    {
      p: 'tiktok', f: 'video', d: 141,
      copy: '@RIDGELINE · SPONSORED\nPOV: you finally ditched the dad wallet\n\n#wallet #everydaycarry #edc',
      h: 'POV: you finally\nditched the dad wallet', cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:31',
      tr: '0:00 POV: you finally ditched the dad wallet.\n0:04 This thing used to hold receipts from 2019.\n0:10 Now it\'s six cards and nothing else.\n0:18 Link in bio — 20% off your first one.',
      a: ['POV: you finally ditched the dad wallet', 'Use a relatable POV to make the switch feel like a glow-up.', 'Relief — shedding an outdated habit', '20% off first order', "The slim wallet upgrade everyone's making.", 'UGC skit'],
    },
    {
      p: 'tiktok', f: 'video', d: 54,
      copy: "@RIDGELINE · SPONSORED\nWhat's actually in my wallet (nothing I don't use)",
      h: "What's actually in my\nwallet (nothing I\ndon't use)", cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:19',
      tr: "0:00 What's actually in my wallet? Nothing I don't use.\n0:05 ID, two cards, insurance card, one bill.\n0:12 My old wallet had receipts older than my phone.\n0:15 Ridgeline. Link below.",
      a: ["What's actually in my wallet (nothing I don't use)", 'Creator pocket-dump format that feels native to the feed.', 'Curiosity — everyday transparency', '20% off first order', 'A wallet sized for what you actually carry.', 'UGC pocket dump'],
    },
    {
      p: 'tiktok', f: 'video', d: 112,
      copy: "@RIDGELINE · SPONSORED\nDrop your wallet on the table. Hear that? That's a brick.",
      h: "Drop your wallet on the\ntable. Hear that?\nThat's a brick.", cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:24',
      tr: "0:00 Drop your wallet on the table.\n0:03 Hear that? That's a brick.\n0:08 Ridgeline is 2.8 millimeters. It barely makes a sound.\n0:15 Six cards. Lifetime warranty.\n0:20 Link in bio.",
      a: ["Drop your wallet on the table. Hear that? That's a brick.", 'A visual sound test that dramatizes thinness in three seconds.', 'Amusement — self-recognition', '20% off first order', 'A wallet so slim it barely makes a sound.', 'Product demo short'],
    },
    {
      p: 'tiktok', f: 'video', d: 27,
      copy: "@RIDGELINE · SPONSORED\nI gave my boyfriend the same wallet I have. He hasn't stopped talking about it.",
      h: 'I gave my boyfriend\nthe same wallet I have.\nHe hasn\'t stopped\ntalking about it.', cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:22',
      tr: "0:00 I gave my boyfriend the same wallet I have.\n0:04 He hasn't stopped talking about it.\n0:09 It holds six cards. It's aluminum. It has a lifetime warranty.\n0:16 Couples who carry together... you know the rest.",
      a: ['I gave my boyfriend the same wallet I have.', "Gift-for-him angle with a couple's UGC tone.", 'Connection — sharing a find', '20% off first order', "The wallet he'll actually use every day.", 'UGC testimonial'],
    },
    {
      p: 'tiktok', f: 'video', d: 86,
      copy: '@RIDGELINE · SPONSORED\nStop carrying receipts from 2019.',
      h: 'Stop carrying\nreceipts from 2019.', cta: 'Shop now', lp: '/wallet', fmt: 'Video · 0:17',
      tr: '0:00 Stop carrying receipts from 2019.\n0:04 You need six cards and one bill. That\'s it.\n0:10 Ridgeline holds exactly that. Nothing more.\n0:14 Link below for 20% off.',
      a: ['Stop carrying receipts from 2019.', 'Call out the clutter directly in a short punchy cut.', 'Relief — decluttering', '20% off first order', 'A wallet that holds only what you use.', 'Quick-cut UGC'],
    },

    /* ---------------- LinkedIn (4) ---------------- */
    {
      p: 'linkedin', f: 'image', d: 88,
      copy: "Corporate gifting that doesn't get regifted.\n\nRidgeline gift kits ship in custom packaging with your logo and a handwritten card. Bulk pricing from 25 units.\n\nDownload the 2027 gift guide →",
      h: "Corporate gifting that\ndoesn't get regifted.", title: "Corporate gifting that doesn't get regifted.", cta: 'Download', lp: '/corporate-gifting', fmt: 'Single image',
      a: ["Corporate gifting that doesn't get regifted.", 'Position a consumer product as a premium B2B gifting solution.', 'Pride — giving something genuinely useful', 'Bulk pricing from 25 units', 'A corporate gift that gets used every day.', 'B2B offer card'],
    },
    {
      p: 'linkedin', f: 'image', d: 64,
      copy: "Your team's wallets are a security risk.\n\nRFID-blocking aluminum wallets, branded and shipped in 10 days. Perfect for onboarding kits and client gifts.\n\nRequest a sample kit →",
      h: "Your team's wallets\nare a security risk.", title: "Your team's wallets are a security risk.", cta: 'Request sample', lp: '/corporate-gifting', fmt: 'Single image',
      a: ["Your team's wallets are a security risk.", 'Lead with an IT-security hook for office managers.', 'Caution — protecting the team', 'Free sample kit', 'Branded RFID-blocking wallets for your whole team.', 'B2B problem-solution static'],
    },
    {
      p: 'linkedin', f: 'image', d: 41,
      copy: 'Onboarding kits people actually keep.\n\nDay-one box: Ridgeline wallet, key holder, and a welcome card. Ships to any office in the US.\n\nSee the kit →',
      h: 'Onboarding kits people\nactually keep.', title: 'Onboarding kits people actually keep.', cta: 'Learn more', lp: '/onboarding', fmt: 'Single image',
      a: ['Onboarding kits people actually keep.', 'Frame the product as an employee-experience perk.', 'Pride — better employee experience', 'Bulk pricing from 25 units', "A day-one kit new hires don't throw away.", 'B2B lifestyle static'],
    },
    {
      p: 'linkedin', f: 'text', d: 103,
      copy: 'Ridgeline Supply makes slim aluminum wallets with a lifetime warranty. Now offering branded corporate gifting kits with bulk pricing from 25 units.',
      h: "Corporate gifting that\ndoesn't get regifted.", title: 'Ridgeline Supply · Corporate gifting', cta: 'Learn more', lp: '/corporate-gifting', fmt: 'Text ad',
      a: ["Corporate gifting that doesn't get regifted.", 'Plain text ad to capture high-intent gifting searches.', 'Rationality — straightforward offer', 'Bulk pricing from 25 units', 'A corporate gift with a lifetime warranty.', 'Text ad'],
    },
  ],
};
