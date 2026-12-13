import type { LaunchFrame } from '../../../shared/contracts'

// This entry owns the transferred buffer and converts native premultiplied BGRA
// to ImageData's straight RGBA in place, outside the renderer's animation thread.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<LaunchFrame>) => void) | null
  postMessage(message: { bitmap: ImageBitmap | null }, transfer?: Transferable[]): void
}

scope.onmessage = async ({ data: frame }) => {
  let bitmap: ImageBitmap | null = null
  try {
    const { width, height, pixels, format } = frame
    if (format !== 'bgra8' || !Number.isInteger(width) || !Number.isInteger(height)
      || width <= 0 || height <= 0 || width > 4096 || height > 4096 || width * height > 16_000_000
      || !(pixels instanceof Uint8Array) || !(pixels.buffer instanceof ArrayBuffer)
      || pixels.byteLength !== width * height * 4) throw Error('Invalid launch frame')
    const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength)
    for (let i = 0; i < rgba.length; i += 4) {
      const blue = rgba[i], red = rgba[i + 2], alpha = rgba[i + 3]
      if (alpha === 255) { rgba[i] = red; rgba[i + 2] = blue }
      else if (alpha) {
        rgba[i] = Math.round(red * 255 / alpha)
        rgba[i + 1] = Math.round(rgba[i + 1] * 255 / alpha)
        rgba[i + 2] = Math.round(blue * 255 / alpha)
      } else { rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0 }
    }
    bitmap = await createImageBitmap(new ImageData(rgba, width, height), {
      premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    })
    scope.postMessage({ bitmap }, [bitmap])
    bitmap = null // Ownership transferred to the renderer; it closes the bitmap.
  } catch {
    bitmap?.close()
    scope.postMessage({ bitmap: null })
  }
}
