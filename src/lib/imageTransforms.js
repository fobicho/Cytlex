export async function unscramble4x4(blob) {
  if (typeof createImageBitmap !== 'function') return blob;
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) return blob;
    context.drawImage(bitmap, 0, 0);

    const permutation = [11, 6, 13, 0, 14, 3, 8, 5, 1, 15, 4, 10, 9, 2, 7, 12];
    const cellWidth = 8 * Math.floor(bitmap.width / 32);
    const cellHeight = 8 * Math.floor(bitmap.height / 32);
    if (!cellWidth || !cellHeight) return blob;
    for (let index = 0; index < permutation.length; index += 1) {
      const sourceX = (index % 4) * cellWidth;
      const sourceY = Math.floor(index / 4) * cellHeight;
      const targetIndex = permutation[index];
      const targetX = (targetIndex % 4) * cellWidth;
      const targetY = Math.floor(targetIndex / 4) * cellHeight;
      context.drawImage(bitmap, sourceX, sourceY, cellWidth, cellHeight, targetX, targetY, cellWidth, cellHeight);
    }
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png')) || blob;
  } catch {
    return blob;
  } finally {
    bitmap?.close();
  }
}

export async function decryptMangaPlusImage(blob, transform) {
  const keyHex = String(transform || '').replace(/^xor:/, '');
  if (!/^(?:[\da-f]{2})+$/i.test(keyHex)) return blob;
  const key = Uint8Array.from(keyHex.match(/.{2}/g), (byte) => Number.parseInt(byte, 16));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  for (let index = 0; index < bytes.length; index += 1) bytes[index] ^= key[index % key.length];
  return new Blob([bytes], { type: blob.type || 'image/webp' });
}
