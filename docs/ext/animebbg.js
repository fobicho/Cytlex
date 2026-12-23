export default function createSource({ fetchText, parse }) {
  const base = 'https://animebbg.net';
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const abs = (value, context = base) => {
    if (!value) return '';
    try { return new URL(value, context).href; } catch { return ''; }
  };
  const document = (html) => parse(html);
  const chapterNumber = (title) => {
    const match = String(title || '').match(/(\d+(?:[.,]\d+)?)/);
    return match ? Number(match[1].replace(',', '.')) : null;
  };
  const sortChapters = (chapters) => chapters
    .filter((chapter, index, list) => chapter.url && list.findIndex((candidate) => candidate.url === chapter.url) === index)
    .sort((a, b) => {
      const left = chapterNumber(a.title);
      const right = chapterNumber(b.title);
      if (left != null && right != null && left !== right) return left - right;
      return String(a.title).localeCompare(String(b.title), 'es', { numeric: true });
    });
  const totalPages = (doc, current) => {
    const pages = [...doc.querySelectorAll('a[href*="page="]')]
      .map((link) => Number(new URL(link.getAttribute('href'), base).searchParams.get('page')))
      .filter((value) => Number.isInteger(value) && value > 0);
    return pages.length ? Math.max(current, ...pages) : current;
  };
  const cardEntries = (doc) => [...doc.querySelectorAll('.abbgBib-row, .search-comic')].map((row) => {
    const link = row.querySelector('.abbgBib-row-title a[href], .search-comic-title a[href]')
      || row.querySelector('a[href*="/obras/"]');
    const cover = row.querySelector('img');
    const coverSrcset = cover?.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset')
      || cover?.getAttribute('srcset')
      || '';
    const bestCover = coverSrcset.split(',').map((candidate) => {
      const [src, descriptor = ''] = candidate.trim().split(/\s+/);
      const width = Number.parseFloat(descriptor);
      return { src, width: descriptor.endsWith('w') ? width : 0 };
    }).sort((a, b) => b.width - a.width)[0]?.src;
    return {
      url: abs(link?.getAttribute('href')),
      title: clean(link?.textContent),
      cover: abs(bestCover || cover?.getAttribute('src')),
      type: clean(row.querySelector('.abbgBib-row-pill-origin')?.textContent),
      lastChapter: ''
    };
  }).filter((item) => item.url && item.title);
  const chapterEntries = (doc, context) => {
    const rows = [...doc.querySelectorAll('li.abbgChRow')];
    const entries = rows.length
      ? rows.map((row) => ({ row, link: row.querySelector('a[href*="/leer/"]') }))
      : [...doc.querySelectorAll('a[href*="/leer/"]')].map((link) => ({ row: null, link }));
    return sortChapters(entries.map(({ row, link }) => {
      const href = abs(link?.getAttribute('href'), context);
      if (!href) return null;
      const rawTitle = clean(row?.querySelector('.abbgChRow-num')?.textContent)
        || clean(link.querySelector('.abbgChRow-num, .abbgReader-menu-main')?.textContent)
        || clean(link.textContent)
        || 'Capítulo';
      const title = rawTitle.replace(/^(?:nuevo|new)\s+/i, '');
      const date = clean((row || link).querySelector('time')?.getAttribute('datetime'));
      return { title, url: href, date, group: '' };
    }).filter(Boolean));
  };

  async function catalog({ q = '', genre = '', page = 1, __cytlexRequestId } = {}) {
    const current = Math.max(1, Number(page) || 1);
    const query = clean(q);
    const url = query
      ? new URL('/obras/buscar/', base)
      : clean(genre)
        ? new URL(`/genero/${encodeURIComponent(clean(genre))}/`, base)
        : new URL('/obras/', base);
    if (query) url.searchParams.set('q', query);
    if (current > 1) url.searchParams.set('page', String(current));
    const doc = document(await fetchText(url.href, __cytlexRequestId));
    return { items: cardEntries(doc), totalPages: totalPages(doc, current) };
  }

  async function detail(mangaUrl, requestId) {
    const url = abs(mangaUrl);
    if (!url) throw new Error('No se pudo identificar la obra de AnimeBbg.');
    const doc = document(await fetchText(url, requestId));
    const title = clean(doc.querySelector('h1.abbgFicha-title')?.textContent);
    const cover = abs(doc.querySelector('.abbgCover-pic img')?.getAttribute('src'), url);
    const sinopsis = clean(doc.querySelector('.abbgFicha-tagline')?.textContent);
    const genres = [...doc.querySelectorAll('a[href^="/genero/"]')]
      .map((link) => clean(link.textContent))
      .filter((value, index, list) => value && list.indexOf(value) === index);
    const status = clean(doc.querySelector('.abbgChip--status')?.textContent);
    const type = doc.querySelector('.abbgFlagWrap')?.getAttribute('title') || 'Manga';
    const author = clean(doc.querySelector('.abbgCredit-name')?.textContent);
    const chapters = chapterEntries(doc, url);
    if (!chapters.length) throw new Error('AnimeBbg no entregó capítulos para esta obra.');
    return {
      title,
      cover,
      altTitles: '',
      genres,
      facts: {
        estado: status,
        status,
        tipo: type,
        autor: author,
        capítulos: String(chapters.length)
      },
      sinopsis,
      chapters
    };
  }

  async function chapter(chapterUrl) {
    const url = new URL(chapterUrl, base);
    const doc = document(await fetchText(url.href));
    const pages = [...doc.querySelectorAll('img.abbgReader-img')]
      .map((image) => abs(image.getAttribute('src'), url.href))
      .filter((src, index, list) => src && list.indexOf(src) === index);
    if (!pages.length) throw new Error('AnimeBbg no entregó páginas legibles para este capítulo.');
    const options = chapterEntries(doc, url.href);
    const index = options.findIndex((option) => {
      try { return new URL(option.url).pathname === url.pathname; } catch { return false; }
    });
    const label = options[index]?.title || clean(doc.querySelector('.abbgReader-sb-select-val')?.textContent) || 'Capítulo';
    const parts = url.pathname.split('/').filter(Boolean);
    const mangaPath = parts.length >= 2 ? `/${parts[0]}/${parts[1]}/` : '';
    return {
      label,
      mangaUrl: mangaPath ? abs(mangaPath) : '',
      imageReferer: url.href,
      pages,
      options,
      prev: index > 0 ? options[index - 1] : null,
      next: index >= 0 && index + 1 < options.length ? options[index + 1] : null
    };
  }

  return { id: 'animebbg', name: 'AnimeBbg', catalog, detail, chapter };
}
