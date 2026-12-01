/**
 * uuid v4 生成器。
 * crypto.randomUUID 需要 iOS 15.4+；为兼容更早的 iPhone Safari，这里自带 polyfill。
 */
export function uuidv4(): string {
  const c: Crypto | undefined = globalThis.crypto

  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID()
    } catch {
      /* 落到下面的兜底实现 */
    }
  }

  const bytes = new Uint8Array(16)
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  // version 4
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  // variant 10xx
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex: string[] = []
  for (let i = 0; i < 16; i++) hex.push(bytes[i].toString(16).padStart(2, '0'))

  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join('')
  ].join('-')
}
