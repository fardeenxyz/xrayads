/**
 * Small upstream ad-library payloads (ScrapeCreators shapes, trimmed from the provider's OpenAPI examples and the
 * local mock server). No network: these are fed straight into the normalizers.
 */

/** Fixed "now" for every normalizer call: 2026-12-20T00:00:00Z. */
export const NOW_MS = Date.parse('2026-12-20T00:00:00Z');
const DAY = 86_400_000;
const secondsAgo = (days: number) => Math.floor((NOW_MS - days * DAY) / 1000);

/** GET /v1/facebook/adLibrary/company/ads → results[] */
export const metaResults = [
  {
    ad_archive_id: '9001',
    page_id: '101',
    page_name: 'Ridge Wallet',
    is_active: true,
    start_date: secondsAgo(120),
    url: 'https://www.facebook.com/ads/library/?id=9001',
    snapshot: {
      body: { text: "Your wallet called. It's done.\n\nSlim aluminum wallet, lifetime warranty." },
      title: "Your wallet called. It's done.",
      cta_text: 'Shop now',
      display_format: 'VIDEO',
      link_url: 'https://ridge.com/landing',
      images: [],
      cards: [],
      videos: [{ video_sd_url: 'https://video.example-cdn.com/9001.mp4', video_preview_image_url: 'https://img.example-cdn.com/9001.jpg' }],
    },
  },
  {
    // Lead-form ad: link_url is Meta's own canvas; the real destination is in extra_links. Page id only on the snapshot.
    ad_archive_id: '9002',
    start_date_string: '2026-12-10T00:00:00Z',
    snapshot: {
      page_id: '101',
      page_name: 'Ridge Wallet',
      body: { text: 'Buy the wallet. Get the key holder free.' },
      title: null,
      cta_text: 'No button',
      display_format: 'IMAGE',
      link_url: 'https://www.facebook.com/canvas_doc/123',
      extra_links: ['https://ridge.com/offer'],
      images: [{ original_image_url: 'https://img.example-cdn.com/9002.jpg' }],
      cards: [],
      videos: [],
    },
  },
  {
    ad_archive_id: '9003',
    page_id: '101',
    page_name: 'Ridge Wallet',
    is_active: false,
    start_date: secondsAgo(300),
    end_date: secondsAgo(30),
    snapshot: {
      body: { text: 'Three colors. One wallet.' },
      display_format: 'DCO',
      cards: [
        { link_url: 'https://ridge.com/black', resized_image_url: 'https://img.example-cdn.com/c1.jpg' },
        { link_url: 'https://ridge.com/blue', resized_image_url: 'https://img.example-cdn.com/c2.jpg' },
        { link_url: 'https://ridge.com/red', resized_image_url: 'https://img.example-cdn.com/c3.jpg' },
      ],
      images: [],
      videos: [],
    },
  },
  // No id at all: skipped.
  { page_id: '101', snapshot: { body: { text: 'orphan' } } },
];

/** GET /v1/google/company/ads → ads[] */
export const googleAds = [
  {
    advertiserId: 'AR01614014350098432001',
    creativeId: 'CR08567627846124568577',
    format: 'image',
    adUrl: 'https://adstransparency.google.com/advertiser/AR01614014350098432001/creative/CR08567627846124568577',
    advertiserName: 'lululemon athletica canada inc.',
    imageUrl: null,
    firstShown: '2026-03-11T17:08:22.000Z',
    lastShown: '2026-05-04T17:59:12.000Z',
  },
  {
    advertiserId: 'AR1',
    creativeId: 'CRS1',
    format: 'video',
    adUrl: 'https://adstransparency.google.com/advertiser/AR1/creative/CRS1',
    advertiserName: 'Sunrise Greens',
    imageUrl: 'https://tpc.googlesyndication.com/archive/simgad/1234567890',
    firstShown: '2026-09-01T00:00:00.000Z',
    lastShown: '2026-12-18T00:00:00.000Z',
  },
];

/** GET /v1/linkedin/ads/search → ads[] */
export const linkedinAds = [
  {
    id: '1629532086',
    description: 'Offensive security for Insurance Brokers, TPAs, MGAs and Carriers.',
    headline: 'Meet us at Booth 3240',
    poster: 'CodeAnt AI',
    image: null,
    video: 'https://dms.licdn.com/playlist/vid/v2/abc/mp4-360p/0/1790425384702',
    carouselImages: [],
    url: 'https://www.linkedin.com/ad-library/detail/1629532086',
    adType: 'Video Ad',
    advertiser: 'CodeAnt AI',
    advertiserLinkedinPage: 'https://www.linkedin.com/company/96582348',
    cta: 'Join',
    destinationUrl: null,
    landingPage: null,
    startDate: null,
    endDate: null,
    thumbnailSources: ['https://media.licdn.com/dms/image/v2/abc/videocover-high/0/1790425384196'],
  },
  {
    // Ended last month, no company page link.
    id: 'lis1',
    advertiser: 'Sunrise Greens',
    headline: 'Greens for your team',
    description: 'Sunrise for teams.',
    startDate: '2026-10-01',
    endDate: '2026-11-30',
    destinationUrl: 'https://sunrisegreens.com/teams',
  },
  {
    // An explicit active flag wins over a past end date.
    id: 'lis2',
    advertiser: 'Sunrise Greens',
    advertiserLinkedinPage: 'https://www.linkedin.com/company/424242/',
    isActive: true,
    startDate: '2026-10-01',
    endDate: '2026-11-30',
  },
];

/** GET /v1/tiktok/ad-library/search → ads[] */
export const tiktokAds = [
  {
    id: '1871655924410641',
    url: 'https://library.tiktok.com/ads/detail/?ad_id=1871655924410641',
    name: 'GYMSHARK LTD',
    adv_biz_ids: '7078923208527618049',
    first_shown_date: 1784937600000,
    last_shown_date: 1785024000000,
    videos: [{ video_url: 'https://library.tiktok.com/api/v1/cdn/abc', cover_img: 'https://p16-common-sign.tiktokcdn.com/cover.jpg' }],
    image_urls: [],
  },
  {
    ad_id: '7301',
    advertiser_name: 'Ridge Wallet',
    adv_biz_ids: '111, 222',
    ad_status: 'INACTIVE',
    first_shown_date: '1765000000',
    last_shown_date: NOW_MS - 2 * DAY,
    image_urls: ['https://p16.tiktokcdn.com/img.jpg'],
  },
  { name: 'No id', videos: [] },
];
