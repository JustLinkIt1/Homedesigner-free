// The showcase homes at the top of Templates. We drew and furnished them all in
// the app; each ships as a finished project snapshot, loaded only when someone
// opens it. Their pictures are real captures from the app's 2D editor and 3D
// view (public/showcase). A photoreal picture was made with the app's AI render
// and always carries the "AI render" chip.
import type { MaybeFloored } from '../store/designStore';
import type { PicKind } from '../lib/feed';

export interface ShowcasePic {
  /** File name in public/showcase, without extension. `{theme}` becomes light or dark. */
  file: string;
  cap: string;
  kind: PicKind;
  /** The house sits small in a wide lawn: zoom in on it. */
  aerial?: boolean;
}

export interface ShowcaseHome {
  id: 'courtyard' | 'modern' | 'nordic' | 'garden';
  name: string;
  /** Card picture and detail hero. */
  cover: string;
  hero: string;
  floors: number;
  bedrooms: number;
  bathrooms: number;
  areaM2: number;
  blurb: string;
  pics: ShowcasePic[];
  load: () => Promise<MaybeFloored>;
}

/** Texture paths in a snapshot were written for a site at "/"; the Android app serves from "./". */
const rebased = (snap: unknown): MaybeFloored =>
  JSON.parse(JSON.stringify(snap).split('"/textures/').join(`"${import.meta.env.BASE_URL}textures/`)) as MaybeFloored;

export const SHOWCASE: ShowcaseHome[] = [
  {
    id: 'courtyard',
    name: 'Spanish courtyard house',
    cover: 'courtyard-3d-court-day',
    hero: 'courtyard-3d-court-close-day',
    floors: 1,
    bedrooms: 3,
    bathrooms: 2,
    areaM2: 206,
    blurb: 'White stucco, terracotta barrel tiles and black steel windows, built in a U around a courtyard with a timber pergola. A study sits beside the bedrooms.',
    pics: [
      { file: 'courtyard-plan-{theme}', cap: '2D plan, in the editor', kind: 'plan' },
      { file: 'courtyard-3d-aerial-back', cap: 'From above, in 3D', kind: 'r3d', aerial: true },
      { file: 'courtyard-3d-court-day', cap: 'The courtyard, in 3D', kind: 'r3d' },
      { file: 'courtyard-3d-int-living-a', cap: 'Living room, in 3D', kind: 'r3d' },
      { file: 'courtyard-3d-int-kitchen-day', cap: 'Kitchen, in 3D', kind: 'r3d' },
      { file: 'courtyard-3d-int-bedroom-day', cap: 'Main bedroom, in 3D', kind: 'r3d' },
      { file: 'own-courtyard-court', cap: 'The courtyard, made with AI render', kind: 'ai' },
    ],
    load: async () => rebased((await import('./showcase/courtyard.json')).default),
  },
  {
    id: 'modern',
    name: 'Modern flat-roof house',
    cover: 'modern-3d-front-angle-dusk',
    hero: 'modern-3d-front-angle-day',
    floors: 1,
    bedrooms: 3,
    bathrooms: 2,
    areaM2: 300,
    blurb: 'A long, low house with a flat roof and deep eaves, cedar and stone on the front, and a wall of glass onto a covered terrace. A home office sits by the entry.',
    pics: [
      { file: 'modern-plan-{theme}', cap: '2D plan, in the editor', kind: 'plan' },
      { file: 'modern-3d-aerial-back', cap: 'From above, in 3D', kind: 'r3d', aerial: true },
      { file: 'modern-3d-patio-dusk', cap: 'The terrace at dusk, in 3D', kind: 'r3d' },
      { file: 'modern-3d-int-living-a', cap: 'Living room, in 3D', kind: 'r3d' },
      { file: 'modern-3d-int-kitchen-day', cap: 'Kitchen, in 3D', kind: 'r3d' },
      { file: 'modern-3d-int-bedroom-day', cap: 'Main bedroom, in 3D', kind: 'r3d' },
      { file: 'own-modern-patio-dusk', cap: 'The terrace, made with AI render', kind: 'ai' },
    ],
    load: async () => rebased((await import('./showcase/modern.json')).default),
  },
  {
    id: 'nordic',
    name: 'Nordic barn house',
    cover: 'nordic-3d-back',
    hero: 'nordic-3d-front',
    floors: 2,
    bedrooms: 3,
    bathrooms: 2,
    areaM2: 206,
    blurb: 'A black timber house on two floors under a steep roof, with light oak rooms, a wood stove and a deck with a hot tub. The study sofa folds out for guests.',
    pics: [
      { file: 'nordic-plan-{theme}', cap: '2D plan, in the editor', kind: 'plan' },
      { file: 'nordic-3d-aerial', cap: 'From above, in 3D', kind: 'r3d' },
      { file: 'nordic-3d-living-b', cap: 'Living room, in 3D', kind: 'r3d' },
      { file: 'nordic-3d-kitchen', cap: 'Kitchen, in 3D', kind: 'r3d' },
      { file: 'nordic-3d-bedroom', cap: 'Main bedroom, in 3D', kind: 'r3d' },
      { file: 'nordic-3d-kids', cap: 'Kids’ room, in 3D', kind: 'r3d' },
      { file: 'nordic-3d-guest', cap: 'The study sofa as a guest bed, in 3D', kind: 'r3d' },
    ],
    load: async () => rebased((await import('./showcase/nordic.json')).default),
  },
  {
    id: 'garden',
    name: 'Japandi garden house',
    cover: 'garden-3d-garden',
    hero: 'garden-3d-garden-dusk',
    floors: 1,
    bedrooms: 2,
    bathrooms: 2,
    areaM2: 189,
    blurb: 'A calm single-storey home wrapped around a gravel garden, with a deck along the glass. The projector screen in the living room rolls down for film night.',
    pics: [
      { file: 'garden-plan-{theme}', cap: '2D plan, in the editor', kind: 'plan' },
      { file: 'garden-3d-aerial', cap: 'From above, in 3D', kind: 'r3d' },
      { file: 'garden-3d-living', cap: 'Living room, in 3D', kind: 'r3d' },
      { file: 'garden-3d-cinema', cap: 'Film night, in 3D', kind: 'r3d' },
      { file: 'garden-3d-kitchen', cap: 'Kitchen, in 3D', kind: 'r3d' },
      { file: 'garden-3d-bedroom', cap: 'Main bedroom, in 3D', kind: 'r3d' },
      { file: 'garden-3d-bath', cap: 'The soaking tub, in 3D', kind: 'r3d' },
    ],
    load: async () => rebased((await import('./showcase/garden.json')).default),
  },
];

export const SHOWCASE_BY_ID: Record<string, ShowcaseHome> = Object.fromEntries(SHOWCASE.map((h) => [h.id, h]));

export const showcasePic = (file: string, theme: 'light' | 'dark'): string =>
  `${import.meta.env.BASE_URL}showcase/${file.replace('{theme}', theme)}.webp`;
