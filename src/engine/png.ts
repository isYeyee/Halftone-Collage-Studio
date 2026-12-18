/**
 * Small PNG writer. `canvas.toBlob` is queued as idle work and can take seconds on a busy page,
 * and it writes no resolution. This compresses the pixels right away and adds a pHYs chunk.
 */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff
  for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12)
  const v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** @param rgba straight (not premultiplied) pixels, top row first */
export async function encodePng(rgba: Uint8ClampedArray, width: number, height: number, ppi: number): Promise<Blob> {
  const header = new Uint8Array(13)
  const h = new DataView(header.buffer)
  h.setUint32(0, width)
  h.setUint32(4, height)
  header.set([8, 6], 8) // 8 bits per channel, RGBA

  const density = new Uint8Array(9)
  const d = new DataView(density.buffer)
  const perMeter = Math.round(ppi / 0.0254)
  d.setUint32(0, perMeter)
  d.setUint32(4, perMeter)
  density[8] = 1 // unit: meter

  // Each row starts with its filter type; 0 (none) suits flat ink and paper.
  const stride = width * 4
  const rows = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  const packed = new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate')))
  const data = new Uint8Array(await packed.arrayBuffer())

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  return new Blob([signature, chunk('IHDR', header), chunk('pHYs', density), chunk('IDAT', data), chunk('IEND', new Uint8Array())], { type: 'image/png' })
}
