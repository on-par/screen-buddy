// The compositor: raw WebGL2, at most one quad per layer, bottom to top (spec 1.1, Q-C).
// Outputs draw with it full size; the control window draws its previews with the same code.
import type { FrameReport, OverlayPicture, Snapshot, SnapshotLayer } from '../shared/model'
import { boxIn, designArea, designFiles, drawnText, fitField, placePicture, textOf, tooLong, type Box, type DesignElement } from '../shared/design'
import { overlayText } from '../shared/overlay'
import { BUILT_IN_STYLE, cssFont, displayLines, fontLoadKey, outlinePx, placeBlock, shadowOf, type ResolvedStyle } from '../shared/style'
import { stageRegions, type StagePart } from '../shared/stage'
import type { Band } from '../shared/stream'
import { fitText, slideTextBox, type FittedText } from '../shared/text-fit'
import { backgroundName, fitScale, type FileRef } from '../shared/media'
import type { MediaFrame, MediaFrames } from './media-pool'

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

function fitSlide(ctx: CanvasRenderingContext2D, lines: string[], style: ResolvedStyle, box: { width: number; height: number }, width: number, smallest?: number): FittedText {
  return fitText(displayLines(lines, style.caps), box, (width * style.size) / 100, measureWith(ctx, style.font), style.lineSpacing, smallest)
}

let ruler: CanvasRenderingContext2D | null = null
function rulerContext(): CanvasRenderingContext2D | null {
  ruler ??= document.createElement('canvas').getContext('2d')
  if (!ruler) console.warn('[screen-buddy] compositor-measure failed code=NO_2D_CONTEXT')
  return ruler
}

/** Whether a slide's text is clipped on a Full HD screen even at its smallest size (Check service). Load its font first. */
export function textTooLong(lines: string[], style: ResolvedStyle): boolean {
  const ctx = rulerContext()
  return ctx !== null && fitSlide(ctx, lines, style, slideTextBox(1920, 1080), 1920).clipped
}

/** Whether some text of a designed slide is cut off by its box (Check service). Load its fonts first. */
export function designTooLong(design: DesignElement[], lines: string[]): boolean {
  const ctx = rulerContext()
  return ctx !== null && tooLong(design, lines, (style) => measureWith(ctx, style.font)).length > 0
}

/** Stage parts share one screen, and a stream's small words one strip, so their words shrink further than the room's (to 40%) before any are cut off. */
const SMALL_SPACE = 0.4

/** Slide text drawn into a 2D canvas at the output's pixel size in its resolved style (A1), fitted to the safe area. */
function textCanvas(lines: string[], style: ResolvedStyle, width: number, height: number, smallest?: number, band?: Band): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    console.warn('[screen-buddy] compositor-text failed code=NO_2D_CONTEXT')
    return canvas
  }
  const box = slideTextBox(width, height, band)
  drawFitted(ctx, fitSlide(ctx, lines, style, box, width, smallest), style, box, height, true)
  return canvas
}

/** Fitted text in its box, with its outline and shadow. */
function drawFitted(ctx: CanvasRenderingContext2D, fitted: FittedText, style: ResolvedStyle, box: Box, height: number, clip: boolean): void {
  const step = fitted.size * fitted.lineHeight
  const place = placeBlock(style, box, step * fitted.lines.length, height)
  ctx.font = cssFont(style.font, fitted.size)
  ctx.textAlign = place.textAlign
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.save()
  if (clip) {
    ctx.beginPath()
    ctx.rect(box.x, box.y, box.width, box.height)
    ctx.clip()
  }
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
}

/** Measures text as the compositor draws it. */
export const measureWith = (ctx: CanvasRenderingContext2D, font: ResolvedStyle['font']) => (text: string, size: number): number => {
  ctx.font = cssFont(font, size)
  return ctx.measureText(text).width
}

/** A designed slide (issue 18): its shapes, pictures and text, back to front. A picture that can't be drawn leaves its place empty. */
function designCanvas(elements: DesignElement[], words: string[], width: number, height: number, pictureOf: (file: FileRef) => MediaFrame | null): HTMLCanvasElement {
  const [canvas, ctx] = drawingSurface(width, height)
  if (!ctx) return canvas
  const area = designArea(width, height)
  for (const element of elements) {
    const box = boxIn(area, element.box)
    if (element.kind === 'shape') {
      ctx.fillStyle = element.color
      ctx.beginPath()
      if (element.shape === 'box') ctx.rect(box.x, box.y, box.width, box.height)
      else ctx.ellipse(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (element.kind === 'picture') {
      const picture = element.file && pictureOf(element.file)
      if (!picture) continue
      const { from, to } = placePicture(picture, box, element.fit)
      ctx.drawImage(picture.source, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height)
    } else if (textOf(element, words).length) {
      const fitted = fitField(element, words, box, area.width, measureWith(ctx, element.style.font))
      drawFitted(ctx, fitted, element.style, box, height, fitted.clipped)
    }
  }
  return canvas
}

const SANS = '"Inter Variable", sans-serif'
const MONO = '"Geist Mono Variable", monospace'

function drawingSurface(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) console.warn('[screen-buddy] compositor-text failed code=NO_2D_CONTEXT')
  return [canvas, ctx]
}

function roundedBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h * 0.18)
  ctx.fill()
}

/** The dark behind boxed text: a little see-through, but solid over a key color, which would show through it. */
const boxColor = (opacity: number, solid: boolean): string => `rgba(13, 14, 18, ${solid ? 1 : opacity})`

/** Lower third (spec 13.7): title over subtitle in a dark box, bottom left, inside the safe area. */
function lowerThirdCanvas(title: string, subtitle: string, width: number, height: number, banner: boolean, solid: boolean): HTMLCanvasElement {
  const [canvas, ctx] = drawingSurface(width, height)
  if (!ctx) return canvas
  const titleSize = height * 0.05
  const subSize = height * 0.032
  ctx.font = `600 ${titleSize}px ${SANS}`
  const titleWidth = ctx.measureText(title).width
  ctx.font = `400 ${subSize}px ${SANS}`
  const subWidth = ctx.measureText(subtitle).width
  const pad = height * 0.025
  const boxWidth = Math.min(width * 0.88, Math.max(titleWidth, subWidth) + pad * 3)
  const boxHeight = pad * 2 + (title ? titleSize * 1.2 : 0) + (subtitle ? subSize * 1.3 : 0)
  const x = width * 0.06
  const y = height * (banner ? 0.77 : 0.9) - boxHeight
  roundedBox(ctx, x, y, boxWidth, boxHeight, boxColor(0.86, solid))
  ctx.fillStyle = '#6366F1'
  ctx.fillRect(x, y + pad, pad * 0.3, boxHeight - pad * 2)
  ctx.textBaseline = 'top'
  let line = y + pad
  if (title) {
    ctx.font = `600 ${titleSize}px ${SANS}`
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(title, x + pad * 1.5, line, boxWidth - pad * 2)
    line += titleSize * 1.2
  }
  if (subtitle) {
    ctx.font = `400 ${subSize}px ${SANS}`
    ctx.fillStyle = '#C7CAD6'
    ctx.fillText(subtitle, x + pad * 1.5, line, boxWidth - pad * 2)
  }
  return canvas
}

/**
 * Overlay (spec 13.7): a chip at top right (countdown, clock, a chip message) or a banner along the bottom.
 * `strip` draws it right-aligned in a Stage screen's clock strip, beside the clock (AC 37).
 */
function overlayCanvas(overlay: OverlayPicture, text: string, width: number, height: number, strip: boolean, solid: boolean): HTMLCanvasElement {
  const [canvas, ctx] = drawingSurface(width, height)
  if (!ctx) return canvas
  const timer = overlay.type !== 'message'
  const label = overlay.type === 'countdown' ? overlay.title.toUpperCase() : ''
  ctx.textBaseline = 'middle'
  if (overlay.type === 'message' && overlay.placement === 'banner' && !strip) {
    const h = height * 0.11
    ctx.fillStyle = boxColor(0.88, solid)
    ctx.fillRect(0, height - h, width, h)
    ctx.font = `600 ${h * 0.42}px ${SANS}`
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    ctx.fillText(text, width / 2, height - h / 2, width * 0.9)
    return canvas
  }
  const size = strip ? height * 0.42 : height * 0.045
  const labelSize = size * 0.55
  ctx.font = `600 ${size}px ${timer ? MONO : SANS}`
  const textWidth = ctx.measureText(text).width
  ctx.font = `600 ${labelSize}px ${SANS}`
  const labelWidth = label ? ctx.measureText(label).width + size * 0.6 : 0
  const pad = size * 0.5
  const boxWidth = Math.min(width * 0.6, textWidth + labelWidth + pad * 2)
  const boxHeight = size * 1.7
  const x = width - boxWidth - (strip ? width * 0.05 : width * 0.04)
  const y = strip ? (height - boxHeight) / 2 : height * 0.05
  if (!strip) roundedBox(ctx, x, y, boxWidth, boxHeight, boxColor(0.82, solid))
  if (label) {
    ctx.fillStyle = '#A5B4FC'
    ctx.fillText(label, x + pad, y + boxHeight / 2, labelWidth)
  }
  ctx.font = `600 ${size}px ${timer ? MONO : SANS}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(text, x + pad + labelWidth, y + boxHeight / 2, boxWidth - pad * 2 - labelWidth)
  return canvas
}

export interface Compositor {
  /** Draws `snapshot` at `width`×`height` device pixels at time `seconds`, and says what it drew. */
  draw(snapshot: Snapshot, width: number, height: number, seconds: number): FrameReport
  readonly canvas: HTMLCanvasElement
}

const report = (now: number) => (layer: SnapshotLayer): FrameReport['layers'][number] => {
  switch (layer.kind) {
    case 'slide':
      if (layer.design) return { kind: 'slide', text: drawnText(layer.design, layer.lines).join('\n'), opacity: layer.opacity }
      return { kind: 'slide', text: displayLines(layer.lines, layer.style.caps).join('\n'), font: layer.style.font.family, color: layer.style.color, opacity: layer.opacity }
    case 'media':
      return { kind: 'media', media: layer.media.name, opacity: layer.opacity }
    case 'lowerThird':
      return { kind: 'lowerThird', text: [layer.title, layer.subtitle].filter(Boolean).join('\n'), opacity: layer.opacity }
    case 'overlay':
      return { kind: 'overlay', text: overlayText(layer.overlay, now), opacity: layer.opacity }
    default:
      return { kind: 'background', media: backgroundName(layer.media), opacity: layer.opacity }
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
      const now = Date.now() + (snapshot.clockOffset ?? 0)
      const keyed = snapshot.key !== undefined
      const overlayTexture = (layer: Extract<SnapshotLayer, { kind: 'overlay' }>, w: number, h: number, strip: boolean) => {
        const text = overlayText(layer.overlay, now)
        return textureFor(JSON.stringify([w, h, strip, keyed, layer.overlay, text]), () => overlayCanvas(layer.overlay, text, w, h, strip, keyed))
      }
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
      gl.clearColor(...rgb(snapshot.key ?? '#000000'), 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (snapshot.stage) {
        const stage = snapshot.stage
        const opacity = stage.opacity ?? 1
        const overlay = snapshot.layers.some((l) => l.kind === 'overlay')
        const shown = new Set<StagePart>()
        if (stage.message) shown.add('message')
        if (stage.next) shown.add('next')
        if (stage.nextItem) shown.add('nextItem')
        if (stage.notes) shown.add('notes')
        if (stage.clock || overlay) shown.add('strip')
        const words = (lines: string[], size: number, color: string, h: number, alpha: number) => {
          if (!lines.length || !alpha || !fontReady(BUILT_IN_STYLE.font)) return
          const style = { ...BUILT_IN_STYLE, size, color, align: 'left' as const }
          const key = JSON.stringify([width, h, style, lines, SMALL_SPACE])
          const texture = textureFor(key, () => textCanvas(lines, style, width, h, SMALL_SPACE))
          drawTexture(texture, alpha, 0, { x: 1, y: 1 })
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        }
        const fill = (color: string) => {
          drawSolid(color, opacity, 0)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        }
        const drawPart: Record<StagePart, (h: number) => void> = {
          message: (h) => {
            fill('#B45309')
            words([stage.message ?? ''], 3.4, '#FFFFFF', h, opacity)
          },
          current: (h) => {
            let hasCurrent = false
            for (const layer of snapshot.layers) {
              if (layer.kind !== 'slide') continue
              if (layer.lines.length === stage.current.length && layer.lines.every((line, i) => line === stage.current[i])) hasCurrent = true
              words(layer.lines, 5, '#FFFFFF', h, layer.opacity)
            }
            if (!hasCurrent) words(stage.current, 5, '#FFFFFF', h, opacity * (stage.currentOpacity ?? 1))
          },
          next: (h) => {
            fill('#16161d')
            words(stage.next ?? [], 3.6, '#A5B4FC', h, opacity)
          },
          nextItem: (h) => {
            fill('#16161d')
            words(['Up next: ' + (stage.nextItem ?? '')], 2.2, '#C7CAD6', h, opacity)
          },
          notes: (h) => words(stage.notes ?? [], 2.8, '#FDE68A', h, opacity),
          strip: (h) => {
            if (stage.clock) {
              drawTexture(clockTexture(width), opacity, 0, { x: 1, y: 1 })
              gl.drawArrays(gl.TRIANGLES, 0, 3)
            }
            for (const layer of snapshot.layers) {
              if (layer.kind !== 'overlay') continue
              drawTexture(overlayTexture(layer, width, h, true), layer.opacity, 0, { x: 1, y: 1 })
              gl.drawArrays(gl.TRIANGLES, 0, 3)
            }
          },
        }
        for (const region of stageRegions(shown, height)) {
          gl.viewport(0, height - region.top - region.height, width, region.height)
          drawPart[region.part](region.height)
        }
        const { next, notes, nextItem, message } = stage
        return { layers: snapshot.layers.map(report(now)), stage: { next, ...(notes && { notes }), ...(nextItem && { nextItem }), ...(message && { message }) } }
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
        } else if (layer.kind === 'lowerThird') {
          const { title, subtitle } = layer
          const banner = snapshot.layers.some(l => l.kind === 'overlay' && l.overlay.type === 'message' && l.overlay.placement === 'banner')
          drawTexture(textureFor(JSON.stringify([width, height, 'lowerThird', title, subtitle, banner, keyed]), () => lowerThirdCanvas(title, subtitle, width, height, banner, keyed)), layer.opacity, 0, { x: 1, y: 1 })
        } else if (layer.kind === 'overlay') {
          drawTexture(overlayTexture(layer, width, height, false), layer.opacity, 0, { x: 1, y: 1 })
        } else if (layer.design) {
          const { design, lines } = layer
          // Every font is asked for at once; until all have settled the slide is not drawn, so no text jumps.
          const fontsReady = design.map((e) => e.kind !== 'text' || fontReady(e.style.font))
          if (fontsReady.includes(false)) continue
          const pictureOf = (file: FileRef) => media?.frame(file, 'cue') ?? null
          const key = JSON.stringify([width, height, design, lines, designFiles(design).map((file) => pictureOf(file) !== null)])
          drawTexture(textureFor(key, () => designCanvas(design, lines, width, height, pictureOf)), layer.opacity, 0, { x: 1, y: 1 })
        } else {
          if (!fontReady(layer.style.font)) continue
          const key = JSON.stringify([width, height, layer.style, layer.lines, layer.band])
          const texture = textureFor(key, () => textCanvas(layer.lines, layer.style, width, height, layer.band && SMALL_SPACE, layer.band))
          drawTexture(texture, layer.opacity, 0, { x: 1, y: 1 })
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      return { layers: snapshot.layers.map(report(now)), ...(snapshot.key && { key: snapshot.key }) }
    },
  }
}
