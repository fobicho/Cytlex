export default function createSource({ fetchText }) {
  const site = 'https://mangaplus.shueisha.co.jp';
  const api = 'https://jumpg-webapi.tokyo-cdn.com/api';
  const pageSize = 40;
  let titlesCache = null;
  let titlesCacheAt = 0;
  let lastRequestAt = 0;
  let requestQueue = Promise.resolve();
  const sessionToken = createSessionToken();

  function createSessionToken() {
    const random = new Uint8Array(8);
    globalThis.crypto?.getRandomValues?.(random);
    const timestamp = BigInt(Date.now()) * 10000n + 0x01b21dd213814000n;
    const timeLow = Number(timestamp & 0xffffffffn).toString(16).padStart(8, '0');
    const timeMid = Number((timestamp >> 32n) & 0xffffn).toString(16).padStart(4, '0');
    const timeHigh = (Number((timestamp >> 48n) & 0x0fffn) | 0x1000).toString(16).padStart(4, '0');
    const clockSequence = (((random[0] << 8) | random[1]) & 0x3fff) | 0x8000;
    random[2] |= 1;
    const node = Array.from(random.slice(2, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${timeLow}-${timeMid}-${timeHigh}-${clockSequence.toString(16).padStart(4, '0')}-${node}`;
  }

  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const safeUrl = (value) => {
    try {
      const url = new URL(value, site);
      return url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  };

  async function request(path, requestId) {
    const pending = requestQueue.then(async () => {
      const wait = Math.max(0, 1000 - (Date.now() - lastRequestAt));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      lastRequestAt = Date.now();
      const response = await fetchText(`${api}${path}`, requestId, {
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          Origin: site,
          Referer: `${site}/`,
          'Session-Token': sessionToken
        }
      });
      let data;
      try { data = typeof response === 'string' ? JSON.parse(response) : response; }
      catch { throw new Error('MANGA Plus devolvió una respuesta no válida.'); }
      if (data?.error || !data?.success) {
        const message = clean(data?.error?.englishPopup?.body || data?.error?.englishPopup?.subject || data?.error?.message);
        throw new Error(message || 'MANGA Plus no pudo completar la solicitud.');
      }
      return data.success;
    });
    requestQueue = pending.catch(() => {});
    return pending;
  }

  async function getTitles(requestId) {
    if (titlesCache && Date.now() - titlesCacheAt < 5 * 60 * 1000) return titlesCache;
    const result = await request('/title_list/allV2?lang=spa&clang=spa', requestId);
    const groups = result.allTitlesViewV2?.allTitlesGroup || result.allTitlesView?.allTitlesGroup || [];
    const titles = groups.map((group) => {
      const editions = (group.titles || []).map((entry) => entry.title || entry);
      return editions.find((title) => Number(title.language) === 1)
        || editions.find((title) => Number(title.language) === 0)
        || editions[0];
    })
      .filter((title) => title?.titleId && title?.name);
    titlesCache = [...new Map(titles.map((title) => [String(title.titleId), title])).values()];
    titlesCacheAt = Date.now();
    return titlesCache;
  }

  function titleResult(title) {
    const id = String(title.titleId);
    const cover = safeUrl(title.portraitImageUrl || title.favoriteImageUrl || title.landscapeImageUrl);
    return {
      url: `${site}/titles/${encodeURIComponent(id)}`,
      title: clean(title.name),
      cover,
      author: clean(title.author),
      type: 'Manga',
      lastChapter: ''
    };
  }

  async function catalog({ q = '', page = 1, __cytlexRequestId } = {}) {
    const titles = await getTitles(__cytlexRequestId);
    const query = clean(q).toLocaleLowerCase('es');
    const matches = query
      ? titles.filter((title) => `${title.name || ''} ${title.author || ''}`.toLocaleLowerCase('es').includes(query))
      : titles;
    const currentPage = Math.max(1, Number(page) || 1);
    const start = (currentPage - 1) * pageSize;
    return {
      items: matches.slice(start, start + pageSize).map(titleResult),
      totalPages: Math.max(1, Math.ceil(matches.length / pageSize)),
      totalText: String(matches.length)
    };
  }

  function titleIdFromUrl(value) {
    const match = new URL(value, site).pathname.match(/\/titles\/(\d+)/);
    return match?.[1] || '';
  }

  function chapterResult(chapter, titleId) {
    const id = String(chapter.chapterId || '');
    if (!id) return null;
    const name = clean(chapter.name || chapter.chapterNumber);
    const subtitle = clean(chapter.subTitle);
    const label = name && subtitle ? `${name} — ${subtitle}` : name || subtitle || id;
    return {
      title: label.toLocaleLowerCase('es').startsWith('cap') ? label : `Capítulo ${label}`,
      url: `${site}/viewer/${encodeURIComponent(titleId)}/${encodeURIComponent(id)}`,
      date: chapter.startTimeStamp ? new Date(Number(chapter.startTimeStamp) * 1000).toISOString() : ''
    };
  }

  async function detail(url) {
    const id = titleIdFromUrl(url);
    if (!id) throw new Error('No se pudo identificar el manga de MANGA Plus.');
    const result = await request(`/title_detailV3?title_id=${encodeURIComponent(id)}&lang=spa&clang=spa`);
    const view = result.titleDetailView;
    const title = view?.title;
    if (!title) throw new Error('MANGA Plus no encontró los datos de este manga.');
    const chapters = (view.chapterListV2 || view.chapterList || [])
      .map((chapter) => chapterResult(chapter, id))
      .filter(Boolean);
    if (!chapters.length) {
      for (const group of view.chapterListGroup || []) {
        for (const chapter of [...(group.firstChapterList || []), ...(group.lastChapterList || [])]) {
          const item = chapterResult(chapter, id);
          if (item) chapters.push(item);
        }
      }
    }
    const uniqueChapters = [...new Map(chapters.map((chapter) => [chapter.url, chapter])).values()];
    return {
      title: clean(title.name),
      cover: safeUrl(view.titleImageUrl || title.portraitImageUrl || title.favoriteImageUrl),
      altTitles: '',
      genres: [],
      facts: {
        autor: clean(title.author),
        tipo: 'Manga',
        idioma: 'Español',
        estado: clean(typeof title.titleUpdateStatus === 'string' ? title.titleUpdateStatus : view.label?.name),
        'capítulos disponibles': String(uniqueChapters.length)
      },
      sinopsis: clean(view.overview),
      chapters: uniqueChapters
    };
  }

  async function chapter(url) {
    const parsed = new URL(url, site);
    const match = parsed.pathname.match(/\/viewer\/(\d+)\/(\d+)/);
    if (!match) throw new Error('No se pudo identificar el capítulo de MANGA Plus.');
    const [, titleId, chapterId] = match;
    const result = await request(`/manga_viewer_v3?format=json&chapter_id=${encodeURIComponent(chapterId)}&split=no&img_quality=low&lang=spa&clang=spa`);
    const viewer = result.mangaViewer;
    if (!viewer?.pages?.length) throw new Error('Este capítulo no está disponible para lectura en la web de MANGA Plus.');
    const token = clean(viewer.viewToken);
    const pages = [];
    const pageTransforms = [];
    for (const item of viewer.pages) {
      const page = item?.mangaPage;
      const image = safeUrl(page?.imageUrl);
      if (!image) continue;
      const imageUrl = new URL(image);
      if (token) imageUrl.searchParams.set('_cytlex_view_token', token);
      pages.push(imageUrl.href);
      const key = clean(page.encryptionKey);
      pageTransforms.push(/^(?:[\da-f]{2})+$/i.test(key) ? `xor:${key}` : '');
    }
    return {
      title: clean(viewer.titleName),
      chapter: clean(viewer.chapterName),
      mangaUrl: `${site}/titles/${encodeURIComponent(titleId)}`,
      pages,
      pageTransforms,
      direction: viewer.startFromRight ? 'rtl' : 'ltr',
      vertical: !!viewer.isVerticalOnly
    };
  }

  return { id: 'mangaplus', name: 'MANGA Plus', catalog, detail, chapter };
}
