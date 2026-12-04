import type { ContinentId } from '@/app/components/textbook/diagrams/worldOutline';

// The shared land outlines (../worldOutline.ts). The Unit 15 maps draw them
// at half size (U15_WORLD_MAP in ./layouts.ts); the Pacific islands only in
// the world-part map as part of "Austraalia ja Okeaania", never as a
// continent of their own.
export { CONTINENT_PATHS, OCEANIA_ISLANDS_PATH, type ContinentId } from '@/app/components/textbook/diagrams/worldOutline';
// Drawing order: Eurasia last, so its coast lies on top of the neighbouring tap areas.
export const CONTINENT_ORDER: readonly ContinentId[] = ['antarctica', 'south-america', 'north-america', 'africa', 'australia', 'eurasia'];
