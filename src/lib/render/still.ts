/**
 * A photo, decoded and ready for the compositor. It goes through a canvas because WebGL ignores the
 * flip setting for an ImageBitmap, which would draw it upside down.
 */
export async function openStill(file: Blob): Promise<OffscreenCanvas> {
  const bitmap = await createImageBitmap(file)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas
}
