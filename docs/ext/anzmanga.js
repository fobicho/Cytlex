// Adapted from Keiyoushi's AnzManga/MMRCMS source.
// Copyright 2015 Javier Tomás and the original contributors.
// Licensed under Apache-2.0; see ../licenses/licencia-apache-2.0.txt.
const BASE = 'https://www.anzmanga25.com';

const categories = [
  ['Acción', '1'], ['Aventura', '2'], ['Comedia', '3'], ['Doujinshi', '4'],
  ['Drama', '5'], ['Ecchi', '6'], ['Fantasía', '7'], ['Gender Bender', '8'],
  ['Harem', '9'], ['Histórico', '10'], ['Horror', '11'], ['Josei', '12'],
  ['Artes Marciales', '13'], ['Mature', '14'], ['Mecha', '15'], ['Misterio', '16'],
  ['One Shot', '17'], ['Psicológico', '18'], ['Romance', '19'], ['Escolares', '20'],
  ['Ciencia Ficción', '21'], ['Seinen', '22'], ['Shoujo', '23'], ['Shoujo Ai', '24'],
  ['Shounen', '25'], ['Shounen Ai', '26'], ['Recuentos de la vida', '27'],
  ['Deportes', '28'], ['Sobrenatural', '29'], ['Tragedia', '30'], ['Yaoi', '31'],
  ['Yuri', '32'], ['Magia', '33'], ['Gore', '34'], ['Manhwa', '35'],
  ['Manhua', '36'], ['Música', '37']
];

const abs = (url, base = BASE) => {
  if (!url) return '';
  try { return new URL(url, base).href; } catch { return ''; }
};

const text = (element) => (element?.textContent || '').replace(/\s+/g, ' ').trim();

function imageUrl(element) {
  if (!element) return '';
  for (const attribute of ['data-cfsrc', 'data-src', 'data-lazy-src', 'data-original', 'src']) {
    const value = element.getAttribute(attribute);
    if (value && !/^(?:data:|#)/i.test(value) && !/no-image\.png$/i.test(value)) return abs(value);
  }
  return '';
}

function nextPage(doc) {
  return [...doc.querySelectorAll('.pagination a[href], a[rel="next"]')]
    .some((anchor) => anchor.matches('[rel="next"]') || /^(?:next|siguiente|›|»)$/i.test(text(anchor)));
}

function mapManga(element) {
  const anchor = element.querySelector('.media-heading a, .manga-heading a, a[href^="/manga/"]');
  const url = abs(anchor?.getAttribute('href'));
  if (!url || !text(anchor)) return null;

  const slug = new URL(url).pathname.split('/').filter(Boolean).at(-1);
  const cover = imageUrl(element.querySelector('img'))
    || `${BASE}/uploads/manga/${encodeURIComponent(slug)}/cover/cover_250x350.jpg`;
  const chapterText = text(element);
  const lastChapter = chapterText.match(/(?:cap[ií]tulo|chapter)\s*#?\s*([\d.]+)/i)?.[1] || '';
  return { url, title: text(anchor), cover, type: 'Manga', lastChapter };
}

export default function createSource({ fetchText, parse }) {
  async function catalog({ q = '', page = 1, genre = '', sort = 'views', direction = 'desc', __cytlexRequestId } = {}) {
    const currentPage = Math.max(1, Number(page) || 1);

    if (q.trim()) {
      const raw = await fetchText(`${BASE}/search?query=${encodeURIComponent(q.trim())}`, __cytlexRequestId);
      const data = JSON.parse(raw);
      const suggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
      const pageSize = 24;
      const items = suggestions.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((item) => {
        const url = abs(`/manga/${item.data}`);
        const slug = new URL(url).pathname.split('/').filter(Boolean).at(-1);
        return {
          url,
          title: item.value || '',
          cover: `${BASE}/uploads/manga/${encodeURIComponent(slug)}/cover/cover_250x350.jpg`,
          type: 'Manga'
        };
      }).filter((item) => item.title);

      return { items, totalPages: Math.max(1, Math.ceil(suggestions.length / pageSize)), totalText: '' };
    }

    const params = new URLSearchParams({
      page: String(currentPage),
      sortBy: sort === 'name' ? 'name' : 'views',
      asc: direction === 'asc' ? 'true' : 'false'
    });
    if (genre) params.set('cat', genre);

    const doc = parse(await fetchText(`${BASE}/filterList?${params}`, __cytlexRequestId));
    const items = [...doc.querySelectorAll('div.media')].map(mapManga).filter(Boolean);
    return { items, totalPages: nextPage(doc) ? currentPage + 1 : currentPage, totalText: '' };
  }

  async function catalogFilters() {
    return [
      {
        id: 'genre', label: 'Género', type: 'select',
        options: [{ value: '', label: 'Todos' }, ...categories.map(([label, value]) => ({ value, label }))]
      },
      {
        id: 'sort', label: 'Ordenar por', type: 'select', defaultValue: 'views',
        options: [{ value: 'views', label: 'Visitas' }, { value: 'name', label: 'A-Z' }]
      },
      {
        id: 'direction', label: 'Dirección', type: 'select', defaultValue: 'desc',
        options: [{ value: 'desc', label: 'Descendente' }, { value: 'asc', label: 'Ascendente' }]
      }
    ];
  }

  async function detail(mangaUrl) {
    const url = abs(mangaUrl);
    const doc = parse(await fetchText(url));
    const title = text(doc.querySelector('.listmanga-header') || doc.querySelector('.row h1') || doc.querySelector('h2.widget-title') || doc.querySelector('h1:not(.navbar-brand-logo)'));
    const facts = {};

    for (const label of doc.querySelectorAll('.row .dl-horizontal dt')) {
      const key = text(label).toLocaleLowerCase().replace(/:$/, '');
      const value = label.nextElementSibling;
      if (!value) continue;
      if (/autor/.test(key)) facts.autor = text(value);
      if (/artista/.test(key)) facts.artista = text(value);
      if (/estado/.test(key)) facts.estado = text(value);
      if (/categor[ií]as|g[eé]nero/.test(key)) facts.géneros = [...value.querySelectorAll('a')].map(text).filter(Boolean).join(', ');
    }

    const cover = imageUrl(doc.querySelector('.row img.img-responsive, img.img-responsive, .row img'));
    const chapters = [...doc.querySelectorAll('ul.chapters > li:not(.btn)')].map((element) => {
      const wrapper = element.querySelector('.chapter-title-rtl') || element;
      const anchor = wrapper.querySelector('a');
      const chapterUrl = abs(anchor?.getAttribute('href'), url);
      if (!chapterUrl) return null;
      let name = text(wrapper) || text(anchor);
      if (title && name.toLocaleLowerCase().startsWith(title.toLocaleLowerCase())) name = name.slice(title.length);
      name = name.replace(/^\s*[:\-–]?\s*/, '').replace(/\s*[:\-–]\s*$/, '').trim();
      if (name && !/^cap[ií]tulo/i.test(name)) name = `Capítulo ${name}`;
      return {
        url: chapterUrl,
        title: name || 'Capítulo',
        date: text(element.querySelector('.date-chapter-title-rtl'))
      };
    }).filter(Boolean).reverse();

    return {
      title,
      cover,
      altTitles: '',
      genres: facts.géneros ? facts.géneros.split(',').map((genre) => genre.trim()).filter(Boolean) : [],
      facts: { ...facts, status: facts.estado || '', tipo: 'Manga' },
      sinopsis: text(doc.querySelector('.row .well')),
      chapters
    };
  }

  async function chapter(chapterUrl) {
    const url = abs(chapterUrl);
    const doc = parse(await fetchText(url));
    const pages = [...doc.querySelectorAll('#all img.img-responsive')].map(imageUrl).filter(Boolean);
    const segments = new URL(url).pathname.split('/').filter(Boolean);
    const mangaUrl = segments.length >= 3 ? `${BASE}/${segments.slice(0, 2).join('/')}` : '';

    return {
      label: text(doc.querySelector('h2.widget-title, .chapter-title') || doc.querySelector('h1:not(.navbar-brand-logo)')),
      mangaUrl,
      pages,
      options: [],
      prev: null,
      next: null,
      imageReferer: url
    };
  }

  return { id: 'anzmanga', name: 'AnzManga', catalog, catalogFilters, detail, chapter };
}
