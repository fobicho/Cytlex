export const THEMES = [
  {
    id: 'default',
    name: 'Predeterminado',
    desc: 'Rosa suave',
    swatch: { dark: ['#1b1317', '#db578e'], light: ['#fbf4f7', '#c63974'] }
  },
  {
    id: 'monocromatico',
    name: 'Monocromático',
    desc: 'Blanco y negro',
    swatch: { dark: ['#141414', '#d4d4d4'], light: ['#f7f7f7', '#404040'] }
  },
  {
    id: 'beige',
    name: 'Beige pastel',
    desc: 'Cálido',
    swatch: { dark: ['#241d14', '#c9a06a'], light: ['#f7f1e6', '#a67c52'] }
  },
  {
    id: 'esmeralda',
    name: 'Esmeralda',
    desc: 'Verde',
    swatch: { dark: ['#131b18', '#34b283'], light: ['#f2f8f5', '#2d8665'] }
  },
  {
    id: 'violeta',
    name: 'Violeta',
    desc: 'Morado',
    swatch: { dark: ['#16121c', '#9a62da'], light: ['#f7f4fa', '#763bba'] }
  },
  {
    id: 'azul',
    name: 'Azul',
    desc: 'Frío',
    swatch: { dark: ['#0f172a', '#0b64f4'], light: ['#eff6ff', '#2563eb'] }
  },
  {
    id: 'oceano',
    name: 'Océano',
    desc: 'Cian',
    swatch: { dark: ['#11191d', '#22a3c3'], light: ['#f0f7f9', '#2283a0'] }
  },
  {
    id: 'matrix',
    name: 'Matrix',
    desc: 'Verde digital',
    swatch: { dark: ['#050d08', '#00ff66'], light: ['#eaf7ee', '#078c3c'] }
  },
  {
    id: 'chainsaw-man',
    name: 'Chainsaw Man',
    desc: 'Sangre y carbón',
    swatch: { dark: ['#111111', '#d93636'], light: ['#f8f3ec', '#c62832'] }
  },
  {
    id: 'kusuriya-no-hitorigoto',
    name: 'Kusuriya no Hitorigoto',
    desc: 'Jade y bermellón',
    swatch: { dark: ['#111a16', '#72a886'], light: ['#f7f3e9', '#2a765d'] }
  }
];

export const MODES = [
  { id: 'system', name: 'Sistema' },
  { id: 'light', name: 'Claro' },
  { id: 'dark', name: 'Oscuro' }
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const MODE_IDS = MODES.map((m) => m.id);
