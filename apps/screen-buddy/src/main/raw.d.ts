/** A file's text, bundled at build time (Vite `?raw`). */
declare module '*?raw' {
  const text: string
  export default text
}
