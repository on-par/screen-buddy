// The compositor: raw WebGL2, at most one quad per layer, bottom to top (spec 1.1, Q-C).
// Outputs draw with it full size; the control window draws its previews with the same code.
import type { FrameReport, Snapshot, SnapshotLayer } from '../shared/model'
import { BUILT_IN_STYLE, cssFont, displayLines, fontLoadKey, outlinePx, placeBlock, shadowOf, type ResolvedStyle } from '../shared/style'
import { fitText, slideTextBox } from '../shared/text-fit'
import { backgroundName, fitScale } from '../shared/media'
import { overlayText } from '../shared/overlays'
import type { MediaFrames } from './media-pool'

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

// Aurora: soft teal, blue and violet glows drifting over deep navy. Premultiplied output.
const AURORA = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uOpacity;
uniform float uDim;
in vec2 vUv;
out vec4 o;
vec3 glow(vec2 p, vec2 c, float r, vec3 col) {
  vec2 d = p - c;
  return col * exp(-dot(d, d) / (r * r));
}
void main() {
  float a = uRes.x / uRes.y;
  vec2 p = vec2(vUv.x * a, vUv.y);
  float t = uTime * 0.12;
  vec3 c = vec3(0.035, 0.04, 0.10);
  c += glow(p, vec2(a * (0.24 + 0.05 * sin(t * 1.3)), 0.78 + 0.06 * cos(t)), 0.42, vec3(0.10, 0.52, 0.48));
  c += glow(p, vec2(a * (0.52 + 0.06 * cos(t * 0.9)), 0.86 + 0.04 * sin(t * 1.7)), 0.32, vec3(0.08, 0.30, 0.78));
  c += glow(p, vec2(a * (0.72 + 0.05 * sin(t * 1.1)), 0.22 + 0.06 * cos(t * 1.4)), 0.46, vec3(0.42, 0.20, 0.82));
  c += glow(p, vec2(a * (0.30 + 0.05 * cos(t * 1.6)), 0.16), 0.34, vec3(0.20, 0.14, 0.52));
  o = vec4(c * (1.0 - uDim) * uOpacity, uOpacity);
}`

const TEXTURE = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uOpacity;
uniform float uDim;
uniform vec2 uScale;
in vec2 vUv;
out vec4 o;
void main() {
  vec2 uv = (vUv - 0.5) / uScale + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { o = vec4(0.0, 0.0, 0.0, uOpacity); return; }
  vec4 c = texture(uTex, uv);
  o = vec4(c.rgb * (1.0 - uDim), c.a) * uOpacity;
}`

// A plain color (a color background, or plain dark for a missing file). Premultiplied output.
const SOLID = `#version 300 es
precision mediump float;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uDim;
out vec4 o;
void main() { o = vec4(uColor * (1.0 - uDim) * uOpacity, uOpacity); }`

/** Plain dark (A2): what a background shows when its file is missing or not loaded yet. */
const PLAIN_DARK = '#0b0c10'
const channel = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16) / 255
const rgb = (hex: string): [number, number, number] => [channel(hex, 1), channel(hex, 3), channel(hex, 5)]

function program(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const prog = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) continue
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(prog, shader)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.warn('[screen-buddy] compositor-shader failed code=LINK_FAILED')
  return prog
}

/** Slide text drawn into a 2D canvas at the output's pixel size in its resolved style (A1), fitted to the safe area. */
function textCanvas(lines: string[], style: ResolvedStyle, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    console.warn('[screen-buddy] compositor-text failed code=NO_2D_CONTEXT')
    return canvas
  }
  const box = slideTextBox(width, height)
  const measure = (text: string, size: number): number => {
    ctx.font = cssFont(style.font, size)
    return ctx.measureText(text).width
  }
  const fitted = fitText(displayLines(lines, style.caps), box, (width * style.size) / 100, measure, style.lineSpacing)
  const step = fitted.size * fitted.lineHeight
  const place = placeBlock(style, box, step * fitted.lines.length, height)
  ctx.font = cssFont(style.font, fitted.size)
  ctx.textAlign = place.textAlign
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.width, box.height)
  ctx.clip()
  const shadow = shadowOf(style.shadow, fitted.size)
  const outline = outlinePx(style.outline.width, fitted.size)
  fitted.lines.forEach((line, i) => {
    const y = place.top + step / 2 + i * step
    ctx.shadowColor = shadow?.color ?? 'transparent'
    ctx.shadowBlur = shadow?.blur ?? 0
    ctx.shadowOffsetY = shadow?.offsetY ?? 0
    // The outline is stroked behind the fill, so letters keep their weight.
    if (outline > 0) {
      ctx.strokeStyle = style.outline.color
      ctx.lineWidth = outline * 2
      ctx.strokeText(line, place.x, y)
      ctx.shadowColor = 'transparent'
    }
    ctx.fillStyle = style.color
    ctx.fillText(line, place.x, y)
  })
  ctx.restore()
  return canvas
}

export interface Compositor {
  /** Draws `snapshot` at `width`×`height` device pixels at time `seconds`, and says what it drew. */
  draw(snapshot: Snapshot, width: number, height: number, seconds: number): FrameReport
  readonly canvas: HTMLCanvasElement
}

type Graphic = Extract<SnapshotLayer, { kind: 'lowerThird' | 'overlay' }>

function graphicText(layer: Graphic, now: number): string {
  return layer.kind === 'overlay' ? overlayText(layer.content, now)
    : [layer.content.title, layer.content.subtitle].filter(Boolean).join('\n')
}

const isBanner = (layer: SnapshotLayer): boolean =>
  layer.kind === 'overlay' && layer.content.type === 'message' && layer.content.placement === 'banner'

/** Render just the horizontal strip occupied by a graphic, so ticking clocks do not cache whole frames. */
function graphicStrip(width: number, height: number, text: string, lower: boolean, banner: boolean) {
  const surface = document.createElement('canvas')
  surface.width = width
  surface.height = height
  const ctx = surface.getContext('2d')
  if (!ctx) {
    console.warn('[screen-buddy] graphic failed code=NO_2D_CONTEXT')
    return surface
  }
  const [title = '', subtitle] = lower ? text.split('\n') : [text]
  const font = (fraction: number) => '650 ' + Math.min(height * fraction, width * 0.055) + 'px "Inter Variable", sans-serif'
  ctx.font = font(lower ? 0.36 : 0.5)
  const pad = width * 0.02
  const box = banner ? width : lower ? width * 0.56 : Math.min(width * 0.9, ctx.measureText(title).width + 2 * pad)
  const x = banner ? 0 : lower ? 0.05 * width : width * 0.95 - box
  ctx.fillStyle = 'rgba(12,16,28,0.92)'
  ctx.fillRect(x, 0, box, height)
  ctx.textBaseline = 'middle'
  ctx.textAlign = lower ? 'left' : 'center'
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(title, x + (lower ? pad : box / 2), height * (subtitle ? 0.34 : 0.5), box - 2 * pad)
  if (subtitle) {
    ctx.font = font(0.25)
    ctx.fillStyle = '#DBEAFE'
    ctx.fillText(subtitle, x + pad, height * 0.73, box - 2 * pad)
  }
  return surface
}

function report(layer: SnapshotLayer, now: number): FrameReport['layers'][number] {
  const { kind, opacity } = layer
  switch (kind) {
    case 'slide':
      return { kind, text: displayLines(layer.lines, layer.style.caps).join('\n'), font: layer.style.font.family, color: layer.style.color, opacity }
    case 'media': return { kind, media: layer.media.name, opacity }
    case 'background': return { kind, media: backgroundName(layer.media), opacity }
    default: return { kind, text: graphicText(layer, now), opacity }
  }
}

/** `onFontLoaded` runs after a lyric font settles, so still pictures can be drawn again with their text. */
export function createCompositor(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false,
  media?: MediaFrames,
  onFontLoaded: () => void = () => undefined,
): Compositor | null {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: false, preserveDrawingBuffer })
  if (!gl) {
    console.warn('[screen-buddy] compositor-webgl2 failed code=NO_WEBGL2')
    return null
  }
  const aurora = program(gl, AURORA)
  const textured = program(gl, TEXTURE)
  const solid = program(gl, SOLID)
  const textures = new Map<string, WebGLTexture>()
  // One texture per media element; a frame is uploaded only when the element has a new one (Q-X 3: none after 'ended').
  const mediaTextures = new WeakMap<object, { texture: WebGLTexture; version: number }>()

  const mediaTexture = (frame: NonNullable<ReturnType<MediaFrames['frame']>> | { source: HTMLCanvasElement; version: number }): WebGLTexture => {
    let entry = mediaTextures.get(frame.source)
    if (!entry) {
      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      entry = { texture, version: -1 }
      mediaTextures.set(frame.source, entry)
    }
    gl.bindTexture(gl.TEXTURE_2D, entry.texture)
    if (entry.version !== frame.version) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.source)
      entry.version = frame.version
    }
    return entry.texture
  }

  const drawSolid = (hex: string, opacity: number, dim: number): void => {
    gl.useProgram(solid)
    gl.uniform3f(gl.getUniformLocation(solid, 'uColor'), ...rgb(hex))
    gl.uniform1f(gl.getUniformLocation(solid, 'uOpacity'), opacity)
    gl.uniform1f(gl.getUniformLocation(solid, 'uDim'), dim)
  }

  const drawTexture = (texture: WebGLTexture, opacity: number, dim: number, scale: { x: number; y: number }): void => {
    gl.useProgram(textured)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(gl.getUniformLocation(textured, 'uTex'), 0)
    gl.uniform1f(gl.getUniformLocation(textured, 'uOpacity'), opacity)
    gl.uniform1f(gl.getUniformLocation(textured, 'uDim'), dim)
    gl.uniform2f(gl.getUniformLocation(textured, 'uScale'), scale.x, scale.y)
  }
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)

  // Q-U: before a family is first drawn, load it (bundled @font-face or a font on this Mac) and wait; a family that
  // is not there draws in Inter, the fallback in cssFont. Until the load settles that slide's text is not drawn.
  const fonts = new Map<string, boolean>()
  const fontReady = (font: ResolvedStyle['font']): boolean => {
    const key = fontLoadKey(font)
    const ready = fonts.get(key)
    if (ready !== undefined) return ready
    fonts.set(key, false)
    const settle = () => {
      fonts.set(key, true)
      for (const texture of textures.values()) gl.deleteTexture(texture)
      textures.clear()
      onFontLoaded()
    }
    document.fonts.load(key).then(settle, (error: unknown) => {
      console.warn(`[screen-buddy] compositor-font failed code=${error instanceof Error ? error.name : 'unknown'}`)
      settle()
    })
    return false
  }

  const textureFor = (key: string, draw: () => HTMLCanvasElement): WebGLTexture => {
    const cached = textures.get(key)
    if (cached) return cached
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, draw())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    textures.set(key, texture)
    const oldest = textures.size > 32 ? textures.keys().next().value : undefined
    if (oldest !== undefined) {
      gl.deleteTexture(textures.get(oldest) ?? null)
      textures.delete(oldest)
    }
    return texture
  }

  // A single clock strip shared by Stage previews. Grow to the largest width and upload at most once per tick.
  const clock = { source: document.createElement('canvas'), version: 0 }
  let lastSecond = -1
  const clockTexture = (width: number) => {
    const second = Math.floor(Date.now() / 1000)
    const surface = clock.source
    if (lastSecond !== second || width > surface.width) {
      lastSecond = second
      clock.version++
      if (clock.version === 1 || width > surface.width) {
        surface.width = width
        surface.height = Math.ceil(width * 0.15 * 9 / 16)
      }
      const ctx = surface.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, surface.width, surface.height)
        ctx.font = '600 ' + surface.width * 0.037 + 'px "Geist Mono Variable", monospace'
        ctx.fillStyle = '#FFFFFF'
        const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })
        ctx.fillText(time, surface.width * 0.05, surface.height * 2 / 3)
      } else console.warn('[screen-buddy] stage failed code=NO_2D_CONTEXT')
    }
    return mediaTexture(clock)
  }

  return {
    canvas,
    draw(snapshot, width, height, seconds) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const now = Date.now() + (snapshot.clockOffset ?? 0)
      const drawGraphic = (layer: Graphic) => {
        const lower = layer.kind === 'lowerThird'
        const banner = isBanner(layer)
        const text = graphicText(layer, now)
        const h = Math.max(1, Math.round(height * (lower ? 0.16 : 0.1)))
        const bottom = lower ? (snapshot.layers.some(isBanner) ? 0.19 : 0.06) : banner ? 0.05 : snapshot.stage ? 0.025 : 0.85
        const key = JSON.stringify(['graphic', width, h, text, lower, banner])
        const texture = textureFor(key, () => graphicStrip(width, h, text, lower, banner))
        gl.viewport(0, Math.round(height * bottom), width, h)
        drawTexture(texture, layer.opacity, 0, { x: 1, y: 1 })
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.viewport(0, 0, width, height)
      }
      if (snapshot.stage) {
        const stage = snapshot.stage
        const opacity = stage.opacity ?? 1
        const clockHeight = Math.round(height * 0.15)
        const currentHeight = Math.round(height * 0.5)
        const nextHeight = height - currentHeight - clockHeight
        const words = (lines: string[], size: number, color: string, h: number, alpha: number) => {
          if (!lines.length || !alpha) return
          const style = { ...BUILT_IN_STYLE, size, color, align: 'left' as const }
          const key = JSON.stringify([width, h, style, lines])
          const texture = textureFor(key, () => textCanvas(lines, style, width, h))
          drawTexture(texture, alpha, 0, { x: 1, y: 1 })
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        }
        gl.viewport(0, height - currentHeight, width, currentHeight)
        let hasCurrent = false
        for (const layer of snapshot.layers) {
          if (layer.kind !== 'slide') continue
          if (layer.lines.length === stage.current.length && layer.lines.every((line, i) => line === stage.current[i])) hasCurrent = true
          words(layer.lines, 5, '#FFFFFF', currentHeight, layer.opacity)
        }
        if (!hasCurrent) words(stage.current, 5, '#FFFFFF', currentHeight, opacity * (stage.currentOpacity ?? 1))
        gl.viewport(0, clockHeight, width, nextHeight)
        drawSolid('#16161d', opacity, 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        words(stage.next, 3.6, '#A5B4FC', nextHeight, opacity)
        gl.viewport(0, 0, width, clockHeight)
        drawTexture(clockTexture(width), opacity, 0, { x: 1, y: 1 })
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        for (const layer of snapshot.layers) {
          if (layer.kind === 'overlay' && layer.content.type === 'countdown') drawGraphic(layer)
        }
        return { layers: snapshot.layers.map(layer => report(layer, now)) }
      }
      const frameSize = { width, height }
      for (const layer of snapshot.layers) {
        if (layer.kind === 'background') {
          const bg = layer.media
          if (bg.type === 'color') {
            drawSolid(bg.value, layer.opacity, layer.dim)
          } else if (bg.ref.type === 'builtin') {
            gl.useProgram(aurora)
            gl.uniform2f(gl.getUniformLocation(aurora, 'uRes'), width, height)
            gl.uniform1f(gl.getUniformLocation(aurora, 'uTime'), seconds)
            gl.uniform1f(gl.getUniformLocation(aurora, 'uOpacity'), layer.opacity)
            gl.uniform1f(gl.getUniformLocation(aurora, 'uDim'), layer.dim)
          } else {
            // A background file covers the screen; until it has a frame (or when it is missing) it is plain dark.
            const frame = media?.frame(bg.ref, 'background')
            if (frame) drawTexture(mediaTexture(frame), layer.opacity, layer.dim, fitScale(frame, frameSize, 'fill'))
            else drawSolid(PLAIN_DARK, layer.opacity, layer.dim)
          }
        } else if (layer.kind === 'media') {
          const frame = media?.frame(layer.media, 'cue')
          if (!frame) continue
          drawTexture(mediaTexture(frame), layer.opacity, 0, fitScale(frame, frameSize, layer.fit ?? 'fit'))
        } else if (layer.kind === 'overlay' || layer.kind === 'lowerThird') {
          drawGraphic(layer)
          continue
        } else {
          if (!fontReady(layer.style.font)) continue
          const key = JSON.stringify([width, height, layer.style, layer.lines])
          const texture = textureFor(key, () => textCanvas(layer.lines, layer.style, width, height))
          drawTexture(texture, layer.opacity, 0, { x: 1, y: 1 })
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      return { layers: snapshot.layers.map(layer => report(layer, now)) }
    },
  }
}
