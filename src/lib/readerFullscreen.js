let readerFullscreenRequested = false;
let readerFullscreenPromise = null;

export function enterReaderFullscreen() {
  if (typeof document === 'undefined'
    || !window.matchMedia?.('(pointer: coarse)').matches
    || document.fullscreenElement
    || !document.documentElement.requestFullscreen) return;

  readerFullscreenRequested = true;
  try {
    readerFullscreenPromise = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    Promise.resolve(readerFullscreenPromise).catch(() => {
      readerFullscreenRequested = false;
      readerFullscreenPromise = null;
    });
  } catch {
    readerFullscreenRequested = false;
    readerFullscreenPromise = null;
  }
}

export function exitReaderFullscreen() {
  if (!readerFullscreenRequested) return;
  readerFullscreenRequested = false;

  const exit = () => {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    readerFullscreenPromise = null;
  };

  if (document.fullscreenElement) exit();
  else readerFullscreenPromise?.then(exit).catch(() => { readerFullscreenPromise = null; });
}
