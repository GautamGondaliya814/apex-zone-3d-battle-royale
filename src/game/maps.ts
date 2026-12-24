import { WeatherMode } from './types';

export type MapId = 'green_island' | 'desert_frontier' | 'tropical_jungle' | 'snow_valley';

export interface MapPalette {
  lowlandA: number;
  lowlandB: number;
  patchColor: number;
  hillColor: number;
  peakA: number;
  peakB: number;
  bankColor: number;
  bedColor: number;
  roadColor: number;
  poiDirt: number;
  poiMil: number;
  waterColor: number;
  waterRoughness: number;
  waterMetalness: number;
  waterOpacity: number;
  waterBump: number;
  pineColors: [number, number, number, number];
  oakColors: [number, number, number];
  grassColor: number;
  rockColor: number;
  barkColor: number;
  skyTop: number;
  skyBottom: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
}

export interface MapDef {
  id: MapId;
  name: string;
  sizeLabel: string;
  biome: string;
  description: string;
  lootFocus: string;
  defaultWeather: WeatherMode;
  previewGradient: string;
  accentColor: string;
  palette: MapPalette;
}

export const MAP_DEFS: MapDef[] = [
  {
    id: 'green_island',
    name: 'GREEN ISLAND',
    sizeLabel: '1.1 × 1.1 KM',
    biome: 'Temperate Island',
    description: 'Rolling green meadows, winding rivers, villages, military compounds & mountain ridges.',
    lootFocus: 'Balanced AR / DMR / SMG',
    defaultWeather: 'clear',
    previewGradient: 'linear-gradient(135deg, #2d5a27 0%, #5c8a3c 45%, #2b6cb0 78%, #1a365d 100%)',
    accentColor: '#22c55e',
    palette: {
      lowlandA: 0x4b7430, lowlandB: 0x6f8c3e, patchColor: 0x9a8f46,
      hillColor: 0x566e3d, peakA: 0x616562, peakB: 0x888378,
      bankColor: 0xc2ab7c, bedColor: 0x45493a, roadColor: 0x2e3238,
      poiDirt: 0x867c63, poiMil: 0x7c7b72,
      waterColor: 0x0e4d69, waterRoughness: 0.08, waterMetalness: 0.82, waterOpacity: 0.86, waterBump: 0.22,
      pineColors: [0x264429, 0x2e5430, 0x396839, 0x467c42],
      oakColors: [0x3e692c, 0x4f7e34, 0x628f3d],
      grassColor: 0x5c7f3a, rockColor: 0x6f7370, barkColor: 0x5a4332,
      skyTop: 0x1f62b8, skyBottom: 0xdcebf7, fogColor: 0xbed5e8, fogDensity: 0.0014,
      sunColor: 0xfff4d6, sunIntensity: 2.75, hemiSky: 0xa8d1f7, hemiGround: 0x524c3a, hemiIntensity: 0.85,
    },
  },
  {
    id: 'desert_frontier',
    name: 'DESERT FRONTIER',
    sizeLabel: '1.1 × 1.1 KM',
    biome: 'Arid Canyon',
    description: 'Sun-scorched sand dunes, ochre cliffs, dry canyon beds, dusty towns & long sightlines.',
    lootFocus: 'High Sniper / DMR / Optics',
    defaultWeather: 'sunset',
    previewGradient: 'linear-gradient(135deg, #c28e46 0%, #e0b36a 42%, #9a5b2c 76%, #5c3419 100%)',
    accentColor: '#f59e0b',
    palette: {
      lowlandA: 0xc8a468, lowlandB: 0xd9b87c, patchColor: 0xb6864c,
      hillColor: 0xb2824d, peakA: 0x9b6840, peakB: 0xc49566,
      bankColor: 0xa48252, bedColor: 0x765c3e, roadColor: 0x423b32,
      poiDirt: 0xa98d62, poiMil: 0x96856c,
      waterColor: 0x6e6044, waterRoughness: 0.65, waterMetalness: 0.12, waterOpacity: 0.72, waterBump: 0.08,
      pineColors: [0x6f7541, 0x7f8249, 0x8f8e51, 0x9c985a],
      oakColors: [0x7e7a44, 0x8f874c, 0xa29656],
      grassColor: 0xa58e4c, rockColor: 0x9a7552, barkColor: 0x6e5339,
      skyTop: 0x4a7db8, skyBottom: 0xf2cfa0, fogColor: 0xe3bf90, fogDensity: 0.0018,
      sunColor: 0xffe0ad, sunIntensity: 2.9, hemiSky: 0xf5d4aa, hemiGround: 0x7a5b39, hemiIntensity: 0.88,
    },
  },
  {
    id: 'tropical_jungle',
    name: 'TROPICAL JUNGLE',
    sizeLabel: '1.1 × 1.1 KM',
    biome: 'Rainforest Island',
    description: 'Deep emerald valleys, turquoise waterways, mossy cliffs & intense close-range combat.',
    lootFocus: 'High SMG / Shotgun / Frag',
    defaultWeather: 'overcast',
    previewGradient: 'linear-gradient(135deg, #064e3b 0%, #059669 44%, #0891b2 78%, #0f172a 100%)',
    accentColor: '#10b981',
    palette: {
      lowlandA: 0x1e5c2c, lowlandB: 0x2f7533, patchColor: 0x3b8c3e,
      hillColor: 0x29592d, peakA: 0x3b4d3c, peakB: 0x566953,
      bankColor: 0x8b7e54, bedColor: 0x1c3d38, roadColor: 0x33382e,
      poiDirt: 0x5c5b41, poiMil: 0x565c4e,
      waterColor: 0x0b7275, waterRoughness: 0.06, waterMetalness: 0.86, waterOpacity: 0.84, waterBump: 0.28,
      pineColors: [0x0f3f26, 0x15522f, 0x1c6939, 0x257f44],
      oakColors: [0x14532d, 0x1b6e35, 0x24883e],
      grassColor: 0x277333, rockColor: 0x4d5949, barkColor: 0x3e2d20,
      skyTop: 0x2d6a6e, skyBottom: 0xb7d8cf, fogColor: 0x9ec4b8, fogDensity: 0.0024,
      sunColor: 0xf4ffe0, sunIntensity: 2.35, hemiSky: 0x8cc9b6, hemiGround: 0x253b26, hemiIntensity: 0.92,
    },
  },
  {
    id: 'snow_valley',
    name: 'SNOW VALLEY',
    sizeLabel: '1.1 × 1.1 KM',
    biome: 'Alpine Tundra',
    description: 'Frosted pine peaks, snow-blanketed villages, pale frozen lakes & crisp winter skies.',
    lootFocus: 'High AR / Sniper / Vest Lv.3',
    defaultWeather: 'fog',
    previewGradient: 'linear-gradient(135deg, #cbd5e1 0%, #f1f5f9 45%, #7dd3fc 76%, #334155 100%)',
    accentColor: '#38bdf8',
    palette: {
      lowlandA: 0xd9e4ef, lowlandB: 0xeaf1f7, patchColor: 0xb7c7d6,
      hillColor: 0xc2d0de, peakA: 0x7b8998, peakB: 0xe6edf5,
      bankColor: 0xaab9c7, bedColor: 0x627c94, roadColor: 0x4e5662,
      poiDirt: 0xa4adb8, poiMil: 0x8f98a3,
      waterColor: 0x9fd0ea, waterRoughness: 0.14, waterMetalness: 0.45, waterOpacity: 0.94, waterBump: 0.05,
      pineColors: [0x2a4a4e, 0x355c60, 0x4c787a, 0xd4e4ed],
      oakColors: [0x7a8e99, 0x9cb1bd, 0xcad8e2],
      grassColor: 0xb8cad6, rockColor: 0x7c8794, barkColor: 0x4a3f38,
      skyTop: 0x3b6ea5, skyBottom: 0xdce8f4, fogColor: 0xd2e0ee, fogDensity: 0.0028,
      sunColor: 0xf0f6ff, sunIntensity: 2.55, hemiSky: 0xd0e2f5, hemiGround: 0x74889c, hemiIntensity: 0.98,
    },
  },
];

export function getMapDef(id?: string): MapDef {
  return MAP_DEFS.find((m) => m.id === id) ?? MAP_DEFS[0];
}
