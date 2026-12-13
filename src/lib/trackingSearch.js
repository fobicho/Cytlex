const coverLoads = new Map();

function preloadCover(url) {
  if (!url || typeof Image === 'undefined') return Promise.resolve();
  if (coverLoads.has(url)) return coverLoads.get(url);

  const load = new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(image.naturalWidth > 0);
    };
    const timeout = setTimeout(finish, 12_000);
    const confirmDecoded = () => {
      if (typeof image.decode === 'function' && image.naturalWidth > 0) {
        image.decode().catch(() => {}).then(finish);
      } else {
        finish();
      }
    };
    image.referrerPolicy = 'no-referrer';
    image.onload = confirmDecoded;
    image.onerror = finish;
    image.src = url;
    if (image.complete) confirmDecoded();
  }).then((loaded) => {
    if (!loaded) coverLoads.delete(url);
  });
  coverLoads.set(url, load);
  return load;
}

export async function waitForCoverImages(items, getCover) {
  await Promise.all(items.map((item) => preloadCover(getCover(item))));
  return items;
}
