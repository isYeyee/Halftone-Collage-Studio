/** Browsers write no resolution into PNGs, so insert a pHYs chunk after IHDR. */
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

export async function withPpi(png: Blob, ppi: number): Promise<Blob> {
  const bytes = new Uint8Array(await png.arrayBuffer())
  const chunk = new Uint8Array(21)
  const v = new DataView(chunk.buffer)
  const perMeter = Math.round(ppi / 0.0254)
  v.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4) // "pHYs"
  v.setUint32(8, perMeter)
  v.setUint32(12, perMeter)
  chunk[16] = 1 // unit: meter
  v.setUint32(17, crc32(chunk.subarray(4, 17)))
  const at = 8 + 25 // signature + IHDR
  return new Blob([bytes.subarray(0, at), chunk, bytes.subarray(at)], { type: 'image/png' })
}
