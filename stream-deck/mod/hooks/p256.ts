// Checks a signature of the person's Claude Deck app (ECDSA, P-256, SHA-256). A mod's own `crypto` can only
// hash, so the curve is worked out here; public values alone go in, so it need not hide its timing.
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn
export const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn
type Point = readonly [bigint, bigint] | null
export const G: Point = [0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n]

export type DeckKey = { x: string; y: string }

const mod = (a: bigint, m: bigint) => ((a % m) + m) % m
export function inverse(a: bigint, m: bigint) {
  let [r, s, x, y] = [mod(a, m), m, 1n, 0n]
  while (s !== 0n) {
    const q = r / s
    ;[r, s, x, y] = [s, r - q * s, y, x - q * y]
  }
  return mod(x, m)
}
function add(a: Point, b: Point): Point {
  if (!a) return b
  if (!b) return a
  if (a[0] === b[0] && mod(a[1] + b[1], P) === 0n) return null
  const slope = a[0] === b[0] ? (3n * a[0] * a[0] - 3n) * inverse(2n * a[1], P) : (b[1] - a[1]) * inverse(b[0] - a[0], P)
  const x = mod(slope * slope - a[0] - b[0], P)
  return [x, mod(slope * (a[0] - x) - a[1], P)]
}
export function times(k: bigint, point: Point): Point {
  let sum: Point = null
  for (let p = point, n = k; n > 0n; n >>= 1n, p = add(p, p)) if (n & 1n) sum = add(sum, p)
  return sum
}

const toNumber = (bytes: Uint8Array) => bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n)
function fromBase64(text: string) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}

export async function isSigned(text: string, signature: string, key: DeckKey): Promise<boolean> {
  try {
    const raw = fromBase64(signature)
    const [x, y] = [toNumber(fromBase64(key.x)), toNumber(fromBase64(key.y))]
    if (raw.length !== 64 || x >= P || y >= P || mod(y * y - x * x * x + 3n * x - B, P) !== 0n) return false
    const [r, s] = [toNumber(raw.slice(0, 32)), toNumber(raw.slice(32))]
    if (r <= 0n || r >= N || s <= 0n || s >= N) return false
    const hash = toNumber(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
    const w = inverse(s, N)
    const point = add(times(mod(hash * w, N), G), times(mod(r * w, N), [x, y]))
    return point !== null && mod(point[0], N) === r
  } catch {
    return false
  }
}
