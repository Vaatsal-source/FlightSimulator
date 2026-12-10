/** Profile pictures: a chosen image is cropped to a square and shrunk to 128 px (a small JPEG data URL, a few KB) before it is stored. */

export const AVATAR_SIZE = 128

export async function imageToAvatar(file: File): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file')
  if (file.size > 8 * 1024 * 1024) throw new Error('That image is too large (8 MB at most)')
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = AVATAR_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Cannot process images in this browser')
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}
