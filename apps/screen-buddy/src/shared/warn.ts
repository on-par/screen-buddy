/** One warn line per caught failure: where it happened and the error code, never the message body. */
export function warn(where: string, error: unknown): void {
  const code = error instanceof Error ? ((error as Error & { code?: string }).code ?? error.name) : typeof error
  console.warn(`[screen-buddy] ${where} failed code=${code}`)
}
