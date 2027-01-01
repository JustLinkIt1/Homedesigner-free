// "HomeDesigner vs <app>" pages: /compare/ and /compare/<app>-alternative/ (English only).
//
// People who already know a bigger app search "<app> alternative" and "<app> free".
// Each page answers that honestly: what is free in HomeDesigner, what the other app's
// free plan includes and what its paid plan costs, and where the other app is
// stronger. Their facts are read from each company's own pricing page on CHECKED;
// re-read them before changing a row, and move CHECKED when you do.
//
// Our side follows the /upload-floor-plan-free/ and /floor-plan-export-free/ pages
// (no HomeDesigner price: it is shown in the app and on /buy/ in the visitor's
// currency). Never claim more than those pages do. The app is on the web, iPhone, iPad
// and Android; the AI features are on the web and Android only (the iOS app has none).
//
// `opener` is the one line under the H1: "Pick <them> if ... Pick HomeDesigner if ...".
// Its claims about the other app must already be in that app's `them`/`stronger` rows.

export const COMPARE_CHECKED = '9 December 2026';
export const COMPARE_UPDATED = '2026-12-09';
export const COMPARE_PATH = '/compare/';

/** Our column, the same on every page. */
export const OURS = {
  free: 'Draw, import and furnish your first project, walk through it in 3D, export a PNG with a small watermark. On the web, free 3D lasts 3 minutes. No credits, no ads, no account needed.',
  upload: 'Free: PDF, image or DXF, walls traced for you. No points used.',
  export: 'PNG free (small watermark). PDF, DXF and IFC with Pro.',
  ai: 'AI plan from a description and AI edits in plain words. Free points for one AI plan or three AI edits after a free Google sign-in; more as one-time point packs. On the web and Android.',
  paid: 'Pro: more projects and floors, the full catalog, PDF/DXF/IFC export, no watermark. One-time purchase on the web; monthly, yearly or one-time on Android.',
  platforms: 'Web, iPhone, iPad and Android.',
};

export const ROWS = [
  ['free', 'Free plan'],
  ['upload', 'Upload an existing plan'],
  ['export', 'Export'],
  ['ai', 'AI'],
  ['paid', 'Paid plan'],
  ['platforms', 'Platforms'],
];

export const RIVALS = [
  {
    key: 'planner-5d',
    name: 'Planner 5D',
    pricing: 'https://planner5d.com/pricing',
    title: 'Free Planner 5D Alternative: HomeDesigner vs Planner 5D',
    description:
      'Looking for a free Planner 5D alternative? Compare free plans, plan upload, export and prices. HomeDesigner imports your PDF or photo plan for free.',
    opener: 'Pick Planner 5D if you want a much larger furniture catalog and HD or 4K photo renders on its paid plans. Pick HomeDesigner if you already have a plan as a PDF, photo or DXF and want to see it in 3D, free to start.',
    lead: "Planner 5D is a big, polished home design app. If what you need is to get a floor plan into 2D and 3D, furnish it and share it, HomeDesigner does that free, including importing a plan you already have. On the web, free 3D lasts 3 minutes.",
    them: {
      free: 'Free plan: unlimited projects on web and mobile. No monthly credits; credit packs are sold separately.',
      upload: '"Upload a plan" to 3D is not in the free plan; it is part of Premium.',
      export: 'HD renders are part of Premium; 4K renders part of Professional.',
      ai: 'AI Copilot and AI Studio use credits: 100 a month with Premium, up to 8,000 with Professional.',
      paid: 'Premium $59.99 billed yearly ($4.99/month) or $19.99 monthly. Professional $399.99 billed yearly.',
      platforms: 'Web, iOS, Android, macOS, Windows, visionOS.',
    },
    stronger: [
      'Desktop apps for macOS and Windows, and a visionOS app.',
      'A much larger furniture catalog (8,000+ premium items with Premium).',
      'HD and 4K photo renders and AI room styling on the paid plans.',
    ],
    different: [
      'Importing a PDF, photo or DXF plan is free, not a paid feature.',
      'Pro can be a one-time purchase instead of a subscription.',
      'No account needed to start: open the app in your browser and draw.',
    ],
    faq: [
      ['Is Planner 5D free?', 'It has a free plan with unlimited projects. Plan upload, HD renders, the premium catalog and AI credits are on its paid plans (Premium $59.99 billed yearly on 9 December 2026).'],
      ['Can I import my floor plan for free?', 'In HomeDesigner, yes: import a PDF, image or DXF into your project and the walls are traced for you, with no points used.'],
    ],
  },
  {
    key: 'roomsketcher',
    name: 'RoomSketcher',
    pricing: 'https://www.roomsketcher.com/pricing/',
    title: 'Free RoomSketcher Alternative: HomeDesigner vs RoomSketcher',
    description:
      'A free RoomSketcher alternative for homeowners: draw or import your floor plan, furnish it and walk through it in 3D. Compare free plans and prices.',
    opener: 'Pick RoomSketcher if you need professional, branded floor plans for property listings, or want their team to redraw your plan. Pick HomeDesigner if you already have a plan as a PDF, photo or DXF and want to see it in 3D, free to start.',
    lead: 'RoomSketcher is built for real-estate floor plans and professional output. For planning your own home, HomeDesigner gives you drawing, plan import and a 3D walk-through without credits.',
    them: {
      free: 'Free plan: 2 credits to get started, 2D and 3D floor plans, 3D snapshots with a watermark, a limited furniture library.',
      upload: '1 free AI floor plan conversion; after that AI Convert is $20 per floor.',
      export: '2D and 3D floor plan images use credits ($4 per render on the free plan). Print to scale is on Pro.',
      ai: 'AI Convert (plan to floor plan) and AI Render, using credits.',
      paid: 'Pro $12/month billed $144 yearly ($24 monthly), with 5 credits a month. Team $35/month billed yearly.',
      platforms: 'Browser (see their site for other apps).',
    },
    stronger: [
      'Professional, branded 2D and 3D floor plans for property listings.',
      'A redraw service: their team draws your plan from a blueprint, from $20 per floor.',
      'Print to scale and total-area calculations on Pro.',
    ],
    different: [
      'Plan import is free every time, not one free conversion.',
      'No credits for your 3D view or for a PNG of your plan.',
      'Pro can be a one-time purchase instead of a yearly plan.',
    ],
    faq: [
      ['Is RoomSketcher free?', 'Its free plan gives 2 credits and one free AI floor plan conversion; most outputs then use credits. Pro was $12/month billed yearly on 9 December 2026.'],
      ['Does HomeDesigner use credits?', 'Not for drawing, importing, 3D or PNG export. Points are only used for AI features, and you get free points when you sign in.'],
    ],
  },
  {
    key: 'floorplanner',
    name: 'Floorplanner',
    pricing: 'https://floorplanner.com/pricing',
    title: 'Free Floorplanner Alternative: HomeDesigner vs Floorplanner',
    description:
      'Compare HomeDesigner and Floorplanner: free projects, watermarks, export quality and credits. Draw or import your plan and see it in 3D, free to start.',
    opener: 'Pick Floorplanner if you want several floors and up to 5 projects on the free plan, or renders up to 8K for credits. Pick HomeDesigner if you already have a plan as a PDF, photo or DXF and want to see it in 3D, free to start.',
    lead: "Floorplanner is a long-running browser floor planner with a credit system. HomeDesigner is free to draw, import and walk through in 3D, and it's also an iPhone, iPad and Android app. On the web, free 3D lasts 3 minutes.",
    them: {
      free: 'Up to 5 free projects, each with up to 3 floors and 3 designs.',
      upload: 'Not listed on its pricing page.',
      export: 'Free projects export SD images (960 × 540) with a watermark. Removing it costs 2 credits per project; HD, 4K and 8K cost more.',
      ai: 'Not listed on its pricing page.',
      paid: 'Credits one-off: 5 for $8.15. Plus subscription $5/month with 4 credits.',
      platforms: 'Browser.',
    },
    stronger: [
      'Several floors and up to 5 projects on the free plan.',
      'High-resolution 2D and 3D renders, up to 8K, for credits.',
    ],
    different: [
      'Import a PDF, photo or DXF plan and have the walls traced for you.',
      'iPhone, iPad and Android apps as well as the browser version.',
      'No credits: Pro is a one-time purchase on the web.',
    ],
    faq: [
      ['Is Floorplanner free?', 'For casual use: up to 5 projects, with SD images and a watermark. Watermark removal and higher resolutions use credits (5 credits for $8.15 on 9 December 2026).'],
      ['Can I use HomeDesigner on my phone?', 'Yes: on iPhone and iPad from the App Store, on Android from Google Play, and in any mobile browser.'],
    ],
  },
  {
    key: 'homestyler',
    name: 'Homestyler',
    pricing: 'https://www.homestyler.com/pricing',
    title: 'Homestyler Alternative: HomeDesigner vs Homestyler',
    description:
      'A simpler Homestyler alternative: draw or import your floor plan, furnish it and walk through it in 3D. Compare free plans, prices and export.',
    opener: 'Pick Homestyler if you want photoreal renders, a very large model library and advanced tools for lighting, roofs and stairs. Pick HomeDesigner if you already have a plan as a PDF, photo or DXF and want to see it in 3D, free to start.',
    lead: 'Homestyler is a powerful rendering tool with a huge model library. HomeDesigner is simpler: get your plan in, furnish it and walk through it, on the web, iPhone, iPad or Android.',
    them: {
      free: 'Basic plan: cloud 3D floor planner, unlimited 1K renders, 100,000+ free models and materials.',
      upload: 'Multi-floor DWG import is listed among its advanced features.',
      export: 'Colored floor plans and construction drawings are on Pro; watermark removal is on Pro.',
      ai: '3 AI credits in total on the free plan; 100 a month with Pro.',
      paid: 'Pro from €4.52/month, Master from €9.13/month (prices shown as "starts from").',
      platforms: 'Web, iOS and Android.',
    },
    stronger: [
      'Photoreal 2K to 12K renders, videos and panoramas.',
      'A very large library of furniture, materials and templates.',
      'Advanced tools: lighting, roofs, stairs, plumbing and electrics.',
    ],
    different: [
      'Import a PDF, photo or DXF plan for free and have the walls traced.',
      'Quick to learn: draw walls, drop in furniture, switch to 3D.',
      'Several floors and the full catalog with Pro as a one-time purchase on the web.',
    ],
    faq: [
      ['Is Homestyler free?', 'Its Basic plan is free with unlimited 1K renders. Watermark removal, multi-floor and most AI credits are on paid plans (Pro from €4.52/month on 9 December 2026).'],
      ['Does HomeDesigner make photo renders?', 'It has a 3D view and photo mode, and AI renders that turn your design into a photo using points.'],
    ],
  },
  {
    key: 'maket',
    name: 'Maket',
    pricing: 'https://www.maket.ai/pricing',
    title: 'Maket AI Alternative: HomeDesigner vs Maket',
    description:
      'Compare HomeDesigner and Maket AI: free plan upload, free PNG export, AI floor plans with no subscription, and an Android app. Prices side by side.',
    opener: 'Pick Maket if you want AI to generate several layout options from one brief. Pick HomeDesigner if you already have a plan as a PDF, photo or DXF and want to see it in 3D, free to start.',
    lead: 'Maket generates floor plans with AI from a short brief. HomeDesigner can draw an AI plan too, but you can also draw by hand or import a plan you already have, and the basics stay free.',
    them: {
      free: '30 one-time credits: about one single-floor plan and one render. Free projects can be shared by link but not downloaded.',
      upload: 'Plan upload is on paid plans: 1 AI-assisted upload a month with Homeowner, 5 human-checked uploads with Pro.',
      export: 'PDF, DXF and render exports are on paid plans only.',
      ai: 'AI floor plan generation from a brief: 20 credits per floor, 10 per render.',
      paid: 'Homeowner $20/month (300 credits). Pro $100/month (3,000 credits).',
      platforms: 'Browser.',
    },
    stronger: [
      'Several AI layout options from one brief, to compare side by side.',
      'Multi-floor AI generation and human-checked plan uploads on its paid plans.',
    ],
    different: [
      'Upload your own plan for free, as often as you like, in your project.',
      'Save your plan as a PNG for free (with a small watermark).',
      'AI with no subscription: free points to start, then one-time point packs.',
      'iPhone, iPad and Android apps as well as the browser version.',
    ],
    faq: [
      ['Is Maket free?', 'It gives 30 one-time credits, enough for about one plan and one render; downloads are for paid plans (Homeowner $20/month on 9 December 2026).'],
      ['Can HomeDesigner make a floor plan with AI?', 'Yes. Describe your home and the AI draws a plan you can edit wall by wall. Free points cover one AI plan or three AI edits after a free Google sign-in.'],
    ],
  },
];

export const rivalPath = (r) => `${COMPARE_PATH}${r.key}-alternative/`;
