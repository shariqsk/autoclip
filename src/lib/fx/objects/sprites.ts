// The drawings that flying things are made of, on one sheet. They're drawn light grey so any colour can
// be laid over them, and hinged pieces (wings, feathers) grow from the left edge of their square.

export const SPRITES = [
  'butterfly',
  'moth',
  'body',
  'feather',
  'petal',
  'glow',
  'ring',
  'ray',
  'crow',
  'crowBody',
  'flame',
  'star',
  'streak',
] as const
export type Sprite = (typeof SPRITES)[number]

const CELL = 256
const COLUMNS = 4
export const SHEET = { width: COLUMNS * CELL, height: Math.ceil(SPRITES.length / COLUMNS) * CELL }

/** Where a sprite is on the sheet: left, top, right, bottom, 0–1. */
export function cellOf(sprite: Sprite): [number, number, number, number] {
  const i = SPRITES.indexOf(sprite)
  const x = i % COLUMNS
  const y = Math.floor(i / COLUMNS)
  const inset = 1
  return [
    (x * CELL + inset) / SHEET.width,
    (y * CELL + inset) / SHEET.height,
    ((x + 1) * CELL - inset) / SHEET.width,
    ((y + 1) * CELL - inset) / SHEET.height,
  ]
}

type Ctx = OffscreenCanvasRenderingContext2D

const grey = (v: number, a = 1) => `rgba(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)},${a})`

/** A pair of butterfly wings on one side of its body, forewing above hindwing. */
function butterfly(ctx: Ctx, tail: number) {
  const fore = new Path2D('M6 128 C 40 70, 120 14, 214 20 C 246 24, 244 62, 226 92 C 206 126, 150 146, 96 142 C 60 140, 30 134, 6 128 Z')
  const hind = new Path2D(
    `M6 130 C 50 136, 120 136, 160 150 C 196 164, 200 200, 176 222 C 160 236, 140 ${226 + tail}, 122 ${240 + tail} C 104 ${232 + tail}, 96 214, 74 196 C 44 172, 22 152, 6 130 Z`,
  )
  for (const wing of [hind, fore]) {
    const fill = ctx.createRadialGradient(20, 128, 8, 60, 120, 210)
    fill.addColorStop(0, grey(0.98))
    fill.addColorStop(0.45, grey(0.8))
    fill.addColorStop(0.8, grey(0.5))
    fill.addColorStop(1, grey(0.2))
    ctx.fillStyle = fill
    ctx.fill(wing)
    ctx.save()
    ctx.clip(wing)
    // Veins fan out from the hinge.
    ctx.strokeStyle = grey(0.12, 0.75)
    ctx.lineWidth = 2.6
    for (let i = 0; i < 11; i++) {
      const a = -1.05 + i * 0.2
      ctx.beginPath()
      ctx.moveTo(8, 128)
      ctx.quadraticCurveTo(90 * Math.cos(a) + 10, 128 + 80 * Math.sin(a), 260 * Math.cos(a), 128 + 250 * Math.sin(a) * 0.85)
      ctx.stroke()
    }
    // A dark border with pale spots along it.
    ctx.strokeStyle = grey(0.05, 0.95)
    ctx.lineWidth = 34
    ctx.stroke(wing)
    ctx.restore()
  }
  ctx.fillStyle = grey(1)
  for (const [x, y, r] of [
    [222, 40, 5],
    [226, 62, 4.5],
    [214, 84, 4.5],
    [198, 103, 4],
    [200, 30, 4],
    [180, 178, 4.5],
    [182, 198, 4.5],
    [168, 214, 4.5],
    [150, 224, 4],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function feather(ctx: Ctx) {
  const vane = new Path2D(
    'M4 128 C 40 96, 150 84, 214 100 C 240 108, 252 122, 252 130 C 236 150, 180 166, 120 164 C 66 162, 30 146, 4 128 Z',
  )
  const fill = ctx.createLinearGradient(0, 84, 0, 168)
  fill.addColorStop(0, grey(1))
  fill.addColorStop(0.5, grey(0.86))
  fill.addColorStop(1, grey(0.55))
  ctx.fillStyle = fill
  ctx.fill(vane)
  ctx.save()
  ctx.clip(vane)
  // Barbs sweep back from the shaft, with a few splits where they've parted.
  for (let i = 0; i < 64; i++) {
    const x = 10 + i * 3.9
    ctx.strokeStyle = grey(i % 9 === 4 ? 0.3 : 0.62, i % 9 === 4 ? 0.65 : 0.4)
    ctx.lineWidth = i % 9 === 4 ? 2 : 1.1
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(x, 128)
      ctx.quadraticCurveTo(x + 14, 128 + side * 16, x + 38, 128 + side * 46)
      ctx.stroke()
    }
  }
  ctx.restore()
  ctx.strokeStyle = grey(0.95)
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(2, 128)
  ctx.quadraticCurveTo(130, 120, 248, 129)
  ctx.stroke()
}

function petal(ctx: Ctx) {
  const shape = new Path2D(
    'M20 128 C 40 60, 130 34, 214 74 C 226 86, 214 104, 204 118 C 222 128, 232 150, 216 166 C 150 216, 50 200, 20 128 Z',
  )
  const fill = ctx.createLinearGradient(20, 128, 226, 120)
  fill.addColorStop(0, grey(0.62))
  fill.addColorStop(0.4, grey(0.88))
  fill.addColorStop(1, grey(1))
  ctx.fillStyle = fill
  ctx.fill(shape)
  ctx.save()
  ctx.clip(shape)
  ctx.strokeStyle = grey(0.7, 0.4)
  ctx.lineWidth = 2
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath()
    ctx.moveTo(24, 128)
    ctx.quadraticCurveTo(120, 128 + i * 16, 214, 122 + i * 22)
    ctx.stroke()
  }
  ctx.restore()
}

/** A crow's wing: a solid arm with fingers of feather spread along its end. */
function crow(ctx: Ctx) {
  ctx.fillStyle = grey(0.55)
  ctx.beginPath()
  ctx.moveTo(0, 100)
  ctx.bezierCurveTo(40, 66, 90, 60, 140, 66)
  ctx.lineTo(196, 70)
  for (const [x, y] of [
    [252, 92],
    [212, 100],
    [246, 124],
    [200, 122],
    [230, 154],
    [182, 142],
    [204, 180],
    [160, 156],
    [172, 196],
    [136, 164],
    [132, 196],
    [104, 164],
    [90, 188],
    [70, 158],
    [46, 172],
    [34, 146],
  ])
    ctx.lineTo(x, y)
  ctx.quadraticCurveTo(10, 146, 0, 140)
  ctx.closePath()
  ctx.fill()
  // A cold sheen along the leading edge, so it reads against the dark.
  const sheen = ctx.createLinearGradient(0, 60, 0, 150)
  sheen.addColorStop(0, grey(1, 0.9))
  sheen.addColorStop(0.35, grey(0.6, 0.35))
  sheen.addColorStop(1, grey(0.2, 0))
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, CELL, CELL)
  ctx.strokeStyle = grey(0.15, 0.7)
  ctx.lineWidth = 2.5
  for (let i = 0; i < 9; i++) {
    ctx.beginPath()
    ctx.moveTo(30 + i * 17, 88)
    ctx.lineTo(60 + i * 23, 190)
    ctx.stroke()
  }
}

const DRAW: Record<Sprite, (ctx: Ctx) => void> = {
  butterfly: (ctx) => butterfly(ctx, 0),
  moth: (ctx) => butterfly(ctx, 12),
  body(ctx) {
    ctx.fillStyle = grey(0.22)
    ctx.beginPath()
    ctx.ellipse(128, 136, 9, 62, 0, 0, Math.PI * 2)
    ctx.ellipse(128, 70, 10, 13, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = grey(0.3)
    ctx.lineWidth = 3
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(128 + 4 * s, 62)
      ctx.quadraticCurveTo(128 + 12 * s, 28, 128 + 36 * s, 14)
      ctx.stroke()
    }
  },
  feather,
  petal,
  glow(ctx) {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 126)
    for (const [at, a] of [
      [0, 1],
      [0.12, 0.62],
      [0.3, 0.26],
      [0.55, 0.08],
      [1, 0],
    ])
      g.addColorStop(at, grey(1, a))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, CELL, CELL)
  },
  ring(ctx) {
    ctx.strokeStyle = grey(1)
    ctx.shadowColor = grey(1)
    for (const [r, w, blur] of [
      [96, 7, 26],
      [96, 5, 8],
      [80, 1.6, 4],
      [108, 1.4, 4],
    ]) {
      ctx.lineWidth = w
      ctx.shadowBlur = blur
      ctx.beginPath()
      ctx.arc(128, 128, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.shadowBlur = 5
    ctx.lineWidth = 2.4
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2
      const [from, to] = i % 3 ? [84, 89] : [83, 104]
      ctx.beginPath()
      ctx.moveTo(128 + Math.cos(a) * from, 128 + Math.sin(a) * from)
      ctx.lineTo(128 + Math.cos(a) * to, 128 + Math.sin(a) * to)
      ctx.stroke()
    }
  },
  ray(ctx) {
    const g = ctx.createLinearGradient(0, 0, CELL, 0)
    g.addColorStop(0, grey(1, 0.9))
    g.addColorStop(1, grey(1, 0))
    ctx.fillStyle = g
    ctx.filter = 'blur(3px)'
    ctx.beginPath()
    ctx.moveTo(4, 128)
    ctx.lineTo(252, 104)
    ctx.lineTo(252, 152)
    ctx.closePath()
    ctx.fill()
  },
  crow,
  crowBody(ctx) {
    ctx.fillStyle = grey(0.5)
    ctx.beginPath()
    ctx.ellipse(128, 140, 24, 58, 0, 0, Math.PI * 2)
    ctx.ellipse(128, 78, 18, 20, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(116, 66)
    ctx.lineTo(128, 30)
    ctx.lineTo(140, 66)
    ctx.moveTo(110, 184)
    ctx.lineTo(94, 246)
    ctx.lineTo(128, 236)
    ctx.lineTo(162, 246)
    ctx.lineTo(146, 184)
    ctx.fill()
  },
  flame(ctx) {
    ctx.filter = 'blur(9px)'
    const g = ctx.createRadialGradient(128, 158, 4, 128, 150, 92)
    g.addColorStop(0, grey(1, 1))
    g.addColorStop(0.5, grey(0.85, 0.75))
    g.addColorStop(1, grey(0.5, 0))
    ctx.fillStyle = g
    ctx.fill(
      new Path2D(
        'M128 22 C 150 74, 206 110, 200 168 C 194 216, 160 236, 128 236 C 96 236, 58 214, 56 166 C 54 126, 92 104, 100 76 C 108 96, 116 60, 128 22 Z',
      ),
    )
  },
  star(ctx) {
    DRAW.glow(ctx)
    ctx.fillStyle = grey(1)
    ctx.filter = 'blur(1.5px)'
    for (const [rx, ry] of [
      [116, 3.5],
      [3.5, 116],
    ]) {
      ctx.beginPath()
      ctx.ellipse(128, 128, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  },
  streak(ctx) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(0, grey(1, 1))
    g.addColorStop(0.25, grey(1, 0.4))
    g.addColorStop(1, grey(1, 0))
    ctx.fillStyle = g
    ctx.translate(128, 128)
    ctx.scale(126, 16)
    ctx.fillRect(-1, -1, 2, 2)
  },
}

/** Draw the whole sheet. */
export function drawSheet(): OffscreenCanvas {
  const sheet = new OffscreenCanvas(SHEET.width, SHEET.height)
  const ctx = sheet.getContext('2d')!
  SPRITES.forEach((sprite, i) => {
    ctx.save()
    ctx.translate((i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL)
    ctx.beginPath()
    ctx.rect(0, 0, CELL, CELL)
    ctx.clip()
    DRAW[sprite](ctx)
    ctx.restore()
  })
  return sheet
}
