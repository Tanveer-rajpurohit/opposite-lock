/** One mesh as stored: whole numbers only, ready to be turned into vertices. */
export interface Packed {
  base: [number, number, number]
  size: number
  /** x, y, z per corner, 0 to 65535 across `size` */
  position: Uint16Array
  /** x, y, z and an unused fourth per corner */
  normal: Int8Array
  /** Material, shade, picture u and v per corner */
  extra: Uint8Array
  index: Uint16Array
}

/**
 * Undoes pack() in blender/build_cars.py. Neighbouring corners are alike, so the file holds
 * differences, one kind of number after another. That zips five times smaller than plain values.
 */
export function unpack(raw: ArrayBuffer): Packed[] {
  const view = new DataView(raw)
  if (raw.byteLength < 8 || view.getUint32(0, false) !== 0x4f4c4b32) {
    throw new Error('Not a car file')
  }
  const bytes = new Uint8Array(raw)
  let at = 8
  /** Running total of 16-bit differences: all low bytes come first, then all high bytes. */
  const wide = (out: Uint16Array, from: number, step: number, n: number) => {
    let v = 0
    for (let k = 0; k < n; k++) {
      const z = bytes[at + k] | (bytes[at + n + k] << 8)
      v = (v + ((z >>> 1) ^ -(z & 1))) & 65535
      out[from + k * step] = v
    }
    at += n * 2
  }
  const narrow = (out: Uint8Array | Int8Array, from: number, n: number) => {
    let v = 0
    for (let k = 0; k < n; k++) {
      v = (v + bytes[at + k]) & 255
      out[from + k * 4] = v
    }
    at += n
  }
  return Array.from({ length: view.getUint32(4, true) }, () => {
    const n = view.getUint32(at, true)
    const m = view.getUint32(at + 4, true)
    const f = (k: number) => view.getFloat32(at + 8 + k * 4, true)
    const base: Packed['base'] = [f(0), f(1), f(2)]
    const size = f(3)
    at += 24
    const position = new Uint16Array(n * 3)
    for (let c = 0; c < 3; c++) wide(position, c, 3, n)
    const normal = new Int8Array(n * 4)
    for (let c = 0; c < 3; c++) narrow(normal, c, n)
    const extra = new Uint8Array(n * 4)
    for (let c = 0; c < 4; c++) narrow(extra, c, n)
    const index = new Uint16Array(m)
    wide(index, 0, 1, m)
    return { base, size, position, normal, extra, index }
  })
}

export const unzip = (body: ReadableStream<Uint8Array<ArrayBuffer>>) =>
  new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
