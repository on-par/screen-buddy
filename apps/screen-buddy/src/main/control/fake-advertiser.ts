import type { Advertiser } from './advertise'

/** Says what would be advertised, for tests. */
export class FakeAdvertiser implements Advertiser {
  host: { id: string; name: string } | null = null
  start(host: { id: string; name: string }): void {
    this.host = host
  }
  stop(): void {
    this.host = null
  }
  running(): boolean {
    return this.host !== null
  }
}
