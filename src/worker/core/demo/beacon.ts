import type { DemoBrandDef } from './types';

export const beacon: DemoBrandDef = {
  id: 'beaconhq',
  query: 'beaconhq.com',
  name: 'Beacon HQ',
  domain: 'beaconhq.com',
  category: 'B2B SaaS · support inbox',
  aliases: ['beacon', 'beacon-hq', 'beaconhq', 'beaconhq.com', 'linear', 'linear.app', 'notion', 'notion.so', 'zendesk', 'intercom'],
  playbook: {
    headline: 'The three bets behind 12 active ads',
    summary:
      'Beacon sells retention, not tickets: "Your support inbox is hiding your churn" is its longest-running ad (203 days) and runs on both LinkedIn and Google. It pairs demos with lead magnets (a playbook, a metrics carousel), leads with security for enterprise buyers, and is testing TikTok with a single POV ad.',
    plays: [
      'Their anchor is a churn hook, not a support hook — the same creative runs 203 days on LinkedIn and is reused in Google pre-roll.',
      'They run carousels and gated playbooks, not just demo asks. A useful template is their top-of-funnel offer.',
      'Security is a named selling point (SOC 2, GDPR, SSO) — match it before competing for enterprise deals.',
      'TikTok is a single 33-day experiment: an open channel if your buyer lives there.',
    ],
  },
  seeds: [
    /* LinkedIn (6) */
    {
      p: 'linkedin', f: 'image', d: 203,
      copy: 'Your support inbox is hiding your churn.\n\nBeacon HQ turns every ticket into a signal — so you see at-risk accounts before they cancel.\n\nBook a 15-min demo →',
      h: 'Your support inbox\nis hiding your churn.', title: 'Your support inbox is hiding your churn.', cta: 'Book a demo', lp: '/demo', fmt: 'Single image',
      a: ['Your support inbox is hiding your churn.', 'Reframe support as a revenue-retention tool for CS leaders.', 'Caution — losing accounts you could have saved', '15-minute demo', 'See at-risk accounts before they cancel.', 'B2B problem-solution static'],
    },
    {
      p: 'linkedin', f: 'image', d: 172,
      copy: "We cut first-response time from 4 hours to 6 minutes. Here's the playbook.",
      h: 'We cut first-response\ntime from 4 hours\nto 6 minutes.', title: 'We cut first-response time from 4 hours to 6 minutes.', cta: 'Get the playbook', lp: '/playbook', fmt: 'Single image',
      a: ['We cut first-response time from 4 hours to 6 minutes.', 'Lead with a concrete customer outcome and a gated asset.', 'Ambition — a clear benchmark to hit', 'Free playbook', 'The exact playbook for faster support responses.', 'Case-study static'],
    },
    {
      p: 'linkedin', f: 'carousel', d: 141,
      copy: '5 support metrics your board actually asks about.\n\nSwipe for the five numbers to put in your next QBR.\n\nDownload the template →',
      h: '5 support metrics your\nboard actually asks about.', title: '5 support metrics your board actually asks about.', cta: 'Download', lp: '/metrics-template', fmt: 'Carousel · 5 cards',
      a: ['5 support metrics your board actually asks about.', 'Help the buyer look good internally with a template.', 'Ambition — internal credibility', 'Free metrics template', 'The five support metrics that matter in a QBR.', 'Carousel listicle'],
    },
    {
      p: 'linkedin', f: 'video', d: 97,
      copy: 'Meet the AI agent that drafts 60% of your replies — and never sends without your approval.',
      h: 'Meet the AI agent that\ndrafts 60% of your\nreplies.', title: 'Meet the AI agent that drafts 60% of your replies.', cta: 'Watch demo', lp: '/ai-agent', fmt: 'Video · 0:45',
      tr: '0:00 Meet the AI agent that drafts sixty percent of your replies.\n0:08 It reads the ticket, checks your docs, and writes a reply in your brand voice.\n0:22 Nothing sends without a human approving it.\n0:35 Teams on Beacon resolve tickets two times faster.',
      a: ['Meet the AI agent that drafts 60% of your replies.', 'Show the AI feature as a time saver with a human-approval safety net.', 'Relief — speed without losing control', 'Watch demo', 'An AI agent that drafts replies in your brand voice.', 'Product demo video'],
    },
    {
      p: 'linkedin', f: 'image', d: 66,
      copy: 'SOC 2 Type II. GDPR. SSO. Built for teams that get asked about security in every deal.',
      h: 'Built for teams that\nget asked about security.', title: 'Built for teams that get asked about security.', cta: 'Read the security page', lp: '/security', fmt: 'Single image',
      a: ['Built for teams that get asked about security.', 'Preempt the security review objection for enterprise buyers.', 'Security — passing procurement', 'No explicit offer', 'A support platform that clears security review.', 'Trust static'],
    },
    {
      p: 'linkedin', f: 'image', d: 24,
      copy: "The support team of 2 that handles 4,000 tickets a month.\n\nHow Beacon's shared inbox, AI drafts and macros make small teams feel big.\n\nStart free for 14 days →",
      h: 'The support team of 2\nthat handles 4,000\ntickets a month.', title: 'The support team of 2 that handles 4,000 tickets a month.', cta: 'Start free trial', lp: '/signup', fmt: 'Single image',
      a: ['The support team of 2 that handles 4,000 tickets a month.', 'Small-team efficiency story aimed at founders and support leads.', 'Relief — doing more with less', '14-day free trial', 'Handle thousands of tickets with a tiny team.', 'B2B story static'],
    },

    /* Google (3) */
    {
      p: 'google', f: 'text', d: 158, copy: '', h: 'Shared inbox for\nsupport teams.', title: 'Beacon HQ', cta: 'Start free trial', lp: '', fmt: 'Text ad · Google',
      a: ['Shared inbox for support teams. AI drafts, macros, and churn signals. 14-day free trial.', "Search-style text ad for 'shared inbox' intent.", 'Rationality — feature clarity', '14-day free trial', 'A shared support inbox with AI drafts.', 'Text ad'],
    },
    {
      p: 'google', f: 'video', d: 119, copy: '', h: 'Your inbox is\nhiding churn.', title: 'Beacon HQ', cta: 'Book a demo', lp: '', fmt: 'Video ad · Google',
      a: ['Your support inbox is hiding your churn.', 'Reuse the strongest LinkedIn hook in YouTube pre-roll.', 'Caution — losing accounts', '15-minute demo', 'See at-risk accounts before they cancel.', 'Product demo pre-roll'],
    },
    {
      p: 'google', f: 'image', d: 78, copy: '', h: '4 hours → 6 minutes.', title: 'Beacon HQ', cta: 'Get the playbook', lp: '', fmt: 'Image ad · Google',
      a: ['We cut first-response time from 4 hours to 6 minutes.', 'Case-study static for high-intent search.', 'Ambition — a clear benchmark', 'Free playbook', 'The exact playbook for faster support responses.', 'Shopping static'],
    },

    /* Meta (2) */
    {
      p: 'meta', f: 'video', d: 88,
      copy: 'Your support inbox is hiding your churn. Beacon HQ turns every ticket into a signal. Book a 15-min demo.',
      h: 'Your support inbox\nis hiding your churn.', title: 'Your support inbox is hiding your churn.', cta: 'Book a demo', lp: '/demo', fmt: 'Video · 0:30',
      tr: '0:00 Your support inbox is hiding your churn.\n0:06 Every ticket is a signal.\n0:14 Beacon HQ shows you at-risk accounts before they cancel.\n0:24 Book a fifteen-minute demo.',
      a: ['Your support inbox is hiding your churn.', 'Same churn hook tested on Meta for retargeting.', 'Caution — losing accounts', '15-minute demo', 'See at-risk accounts before they cancel.', 'Product demo video'],
    },
    {
      p: 'meta', f: 'image', d: 41,
      copy: 'Support teams: your next hire can be an AI agent. Draft replies in your brand voice, approve with one click.',
      h: 'Your next hire\ncan be an AI agent.', title: 'Your next hire can be an AI agent.', cta: 'Start free trial', lp: '/ai-agent', fmt: 'Image',
      a: ['Your next hire can be an AI agent.', 'Frame AI as headcount relief for budget-constrained teams.', 'Relief — doing more with less', '14-day free trial', 'An AI agent that drafts replies in your brand voice.', 'B2B offer static'],
    },

    /* TikTok (1) */
    {
      p: 'tiktok', f: 'video', d: 33,
      copy: "@BEACONHQ · SPONSORED\nPOV: you're the only support person at a 40-person startup.",
      h: "POV: you're the only\nsupport person at a\n40-person startup.", cta: 'Start free trial', lp: '/signup', fmt: 'Video · 0:24',
      tr: "0:00 POV: you're the only support person at a forty-person startup.\n0:07 The inbox has 212 unread tickets.\n0:13 Beacon drafts the replies. You approve.\n0:19 Fourteen-day free trial. Link in bio.",
      a: ["POV: you're the only support person at a 40-person startup.", 'Relatable founder/ops POV to test TikTok as a B2B channel.', 'Relief — not drowning alone', '14-day free trial', 'An AI-drafted inbox for solo support teams.', 'POV UGC'],
    },
  ],
};
