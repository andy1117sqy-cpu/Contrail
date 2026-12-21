// Player-selectable colour schemes (same scheme format as blender/paint.py / src/paint.js).
// 'service' uses each jet's own scheme from its manifest.
const PANEL = [1.3, 0.95, 0.8, 0.014, 0.22];

export const LIVERIES = [
  { id: 'service', name: 'Service', note: 'The jet’s own operational scheme', scheme: null },
  { id: 'ghost', name: 'Ghost Grey', note: 'Light air-superiority countershading',
    scheme: { base: '#9ea5ab', top: '#7f878f', top_xw: 1.1, under: '#b6bbbf', panel: PANEL } },
  { id: 'arctic', name: 'Arctic Aggressor', note: 'White and blue-grey splinter',
    scheme: { base: '#dfe4e8', splinter: ['#8ea2b4', 0.7, 0.42], patches: [['#5d7284', 0.34, 0.55, 0.58, 8.1]], under: '#d6dce1', panel: PANEL } },
  { id: 'desert', name: 'Desert Aggressor', note: 'Tan, brown and sand blotches',
    scheme: { base: '#d0bb90', patches: [['#a88356', 0.38, 0.5, 0.53, 2.7], ['#7b6043', 0.5, 0.57, 0.6, 6.6]], under: '#d9cba9', panel: PANEL } },
  { id: 'splinter', name: 'Splinter Blue', note: 'Two-tone blue disruptive pattern',
    scheme: { base: '#a8c0d4', splinter: ['#5f80a3', 0.8, 0.46], under: '#c3d2de', panel: PANEL } },
  { id: 'woodland', name: 'Woodland', note: 'Green and brown low-level camouflage',
    scheme: { base: '#5e6b49', patches: [['#38432e', 0.35, 0.5, 0.53, 4.2], ['#6e5c42', 0.45, 0.56, 0.6, 1.3]], under: '#9aa29a', panel: PANEL } },
  { id: 'midnight', name: 'Midnight', note: 'Near-black night scheme',
    scheme: { base: '#2c3239', patches: [['#1f242a', 0.6, 0.52, 0.56, 5.5]], under: '#363d45', panel: [1.4, 1.1, 0.9, 0.012, 0.28] } },
  { id: 'display', name: 'Display', note: 'White, red and blue show colours',
    scheme: { base: '#eef0f2', top: '#b3262e', top_xw: 0.55, under: '#1f3d7a', panel: PANEL } },
];
export const LIVERY = Object.fromEntries(LIVERIES.map(l => [l.id, l]));

// CSS swatch for a scheme (base / main pattern / top / under)
export function swatch(scheme) {
  if (!scheme) return '';
  const c = [scheme.base, scheme.splinter?.[0] || scheme.patches?.[0]?.[0] || scheme.top || scheme.base, scheme.top || scheme.patches?.[1]?.[0] || scheme.base, scheme.under || scheme.base];
  return `linear-gradient(135deg, ${c[0]} 0 30%, ${c[1]} 30% 55%, ${c[2]} 55% 75%, ${c[3]} 75%)`;
}
