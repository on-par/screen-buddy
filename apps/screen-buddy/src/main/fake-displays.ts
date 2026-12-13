import type { DisplayInfo, DisplayProvider, Rect } from './displays'

/** In-memory display provider for behaviour tests. Each change notifies listeners like a real plug or unplug. */
export class FakeDisplays implements DisplayProvider {
  private displays: DisplayInfo[]
  private readonly listeners = new Set<() => void>()

  constructor(displays: DisplayInfo[]) {
    this.displays = [...displays]
  }

  list(): DisplayInfo[] {
    return [...this.displays]
  }

  /** The display that holds the centre of `bounds`, or '' when none does. */
  displayAt({ x, y, width, height }: Rect): string {
    const cx = x + width / 2
    const cy = y + height / 2
    const hit = this.displays.find(({ bounds: b }) => cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height)
    return hit?.id ?? ''
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Plugs one or more displays at once. Like macOS, a newly plugged display may be listed before the ones already there. */
  plug(...displays: DisplayInfo[]): void {
    this.displays.unshift(...displays)
    this.emit()
  }

  unplug(id: string): void {
    this.displays = this.displays.filter((d) => d.id !== id)
    this.emit()
  }

  resize(id: string, bounds: Rect): void {
    this.displays = this.displays.map((d) => (d.id === id ? { ...d, bounds } : d))
    this.emit()
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}
