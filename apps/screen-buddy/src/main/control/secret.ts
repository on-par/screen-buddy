import { createHash, timingSafeEqual } from 'node:crypto'

export const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

/** Compares in constant time, whatever the lengths: neither side can be guessed from how long a wrong answer takes. */
export const sameSecret = (given: string, secret: string): boolean => timingSafeEqual(sha256(given), sha256(secret))
