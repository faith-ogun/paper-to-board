/* Photos become a modest JPEG before the model sees them: the on-device model takes JPEG and PNG only,
   phone photos are far bigger than a drawing needs, and this also applies the camera's rotation. */

export async function fileToJpeg(file: Blob, max = 1024): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k));
    cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d');
    if (!g) throw new Error('No canvas');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not convert the picture'))), 'image/jpeg', 0.92));
  } finally {
    bmp.close();
  }
}
