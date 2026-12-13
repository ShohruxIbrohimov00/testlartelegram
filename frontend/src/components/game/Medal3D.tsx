import { useEffect, useRef } from "react"
import * as THREE from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js"
import type { BadgeTier } from "@/lib/types"
import { SHAPES, TIER } from "./Badge"
import { faceCanvas, metalOf, type MedalSpec } from "./medalArt"

/**
 * 3D nishon (three.js). Korpus — daraja shaklidagi silliqlangan metall; old tomonda emal, bo'rtma metall ikon va raqam
 * (rang + bo'rtma + metallik xaritalari bitta chizmadan), orqasida yozuv. Hammasi qurilmada chiziladi:
 * rasm yoki model yuklanmaydi, serverga yuk yo'q.
 */
export interface Medal3DProps extends MedalSpec {
  caption?: string
  className?: string
}

const DEPTH = 0.16
const S = 1 / 46 // SVG (100x100) -> three.js birligi
const BEVEL_T = 4
const R = 0.68 // old yuz radiusi

// Korpus geometriyasi daraja bo'yicha bitta (bir necha medalga umumiy)
const bodyCache = new Map<BadgeTier, THREE.BufferGeometry>()
function bodyGeometry(tier: BadgeTier) {
  let g = bodyCache.get(tier)
  if (!g) {
    const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${SHAPES[tier]}"/></svg>`)
    const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p))
    g = new THREE.ExtrudeGeometry(shapes, {
      depth: DEPTH / S,
      bevelEnabled: true,
      bevelThickness: BEVEL_T,
      bevelSize: 3.2,
      bevelSegments: 10,
      curveSegments: 72,
    })
    g.translate(-50, -50, -DEPTH / S / 2)
    g.scale(S, S, S)
    g.rotateX(Math.PI) // SVG'da Y pastga
    g.computeVertexNormals()
    bodyCache.set(tier, g)
  }
  return g
}
const discGeo = new THREE.CircleGeometry(R, 128)
const ringGeo = new THREE.TorusGeometry(R, 0.028, 24, 160)

function tex(cv: HTMLCanvasElement, color: boolean) {
  const t = new THREE.CanvasTexture(cv)
  if (color) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function backCanvas(b: MedalSpec, caption: string, size: number) {
  const [light, base, dark] = metalOf(b)
  const cv = document.createElement("canvas")
  cv.width = cv.height = size
  const c = cv.getContext("2d")!
  const s = size
  const m = s / 2
  const g = c.createLinearGradient(0, 0, s, s)
  g.addColorStop(0, light)
  g.addColorStop(0.5, base)
  g.addColorStop(1, dark)
  c.fillStyle = g
  c.fillRect(0, 0, s, s)
  c.globalAlpha = 0.07
  c.strokeStyle = "#000"
  for (let r = 3; r < m; r += 4) {
    c.beginPath()
    c.arc(m, m, r, 0, Math.PI * 2)
    c.stroke()
  }
  c.globalAlpha = 1
  c.textAlign = "center"
  c.textBaseline = "middle"
  const font = `system-ui,-apple-system,"Segoe UI",sans-serif`
  c.fillStyle = "rgba(20,20,30,0.7)"
  c.font = `900 ${Math.round(s * 0.07)}px ${font}`
  c.fillText("TestAI", m, m - s * 0.22)
  c.fillStyle = "rgba(20,20,30,0.85)"
  c.font = `800 ${Math.round(s * 0.058)}px ${font}`
  const title = b.hidden ? "Maxfiy nishon" : b.title
  const lines: string[] = []
  let cur = ""
  for (const w of title.split(" ")) {
    if ((cur + " " + w).trim().length > 15) {
      lines.push(cur.trim())
      cur = w
    } else cur = `${cur} ${w}`
  }
  if (cur.trim()) lines.push(cur.trim())
  lines.slice(0, 3).forEach((l, i) => c.fillText(l, m, m - s * 0.06 + i * s * 0.072))
  c.fillStyle = "rgba(20,20,30,0.6)"
  c.font = `600 ${Math.round(s * 0.04)}px ${font}`
  c.fillText(caption, m, m + s * 0.24)
  c.fillText(TIER[b.tier].name.toUpperCase(), m, m + s * 0.31)
  return cv
}

/** Medalni yig'ish. Qaytaradi: guruh va tozalash funksiyasi */
function buildMedal(b: MedalSpec, opts: { size: number; caption?: string; back?: boolean }) {
  const own: { dispose: () => void }[] = []
  const keep = <T extends { dispose: () => void }>(x: T) => (own.push(x), x)
  const metal = metalOf(b)
  const group = new THREE.Group()

  const bodyMat = keep(
    new THREE.MeshPhysicalMaterial({
      color: metal[1],
      metalness: 1,
      roughness: b.locked ? 0.45 : 0.22,
      clearcoat: b.locked ? 0 : 0.5,
      clearcoatRoughness: 0.1,
      iridescence: b.locked ? 0 : b.tier === "legend" ? 0.9 : b.tier === "diamond" ? 0.6 : 0,
      iridescenceIOR: 1.5,
    }),
  )
  group.add(new THREE.Mesh(bodyGeometry(b.tier), bodyMat))

  const face = DEPTH / 2 + BEVEL_T * S + 0.003
  const mr = keep(tex(faceCanvas(b, opts.size, "mr"), false))
  const front = new THREE.Mesh(
    discGeo,
    keep(
      new THREE.MeshPhysicalMaterial({
        map: keep(tex(faceCanvas(b, opts.size, "color"), true)),
        bumpMap: keep(tex(faceCanvas(b, opts.size, "bump"), false)),
        bumpScale: 0.03,
        metalnessMap: mr,
        roughnessMap: mr,
        metalness: 1,
        roughness: 1,
        clearcoat: 0.6,
        clearcoatRoughness: 0.08,
      }),
    ),
  )
  front.position.z = face
  group.add(front)

  const ringMat = keep(new THREE.MeshPhysicalMaterial({ color: metal[0], metalness: 1, roughness: 0.14, clearcoat: 1 }))
  const ring = new THREE.Mesh(ringGeo, ringMat)
  ring.position.z = face
  group.add(ring)

  if (opts.back) {
    const back = new THREE.Mesh(
      discGeo,
      keep(
        new THREE.MeshPhysicalMaterial({
          map: keep(tex(backCanvas(b, opts.caption ?? "", opts.size), true)),
          metalness: 0.9,
          roughness: 0.3,
          clearcoat: 0.4,
        }),
      ),
    )
    back.position.z = -face
    back.rotation.y = Math.PI
    group.add(back)
    const ring2 = new THREE.Mesh(ringGeo, ringMat)
    ring2.position.z = -face
    group.add(ring2)
  }
  return { group, dispose: () => own.forEach((d) => d.dispose()) }
}

function stage(renderer: THREE.WebGLRenderer, tier: BadgeTier, locked: boolean) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, 0.035).texture
  room.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    ;(m.material as THREE.Material | undefined)?.dispose?.()
  })
  pmrem.dispose()
  scene.environment = env
  const key = new THREE.DirectionalLight(0xffffff, 2.4)
  key.position.set(2.5, 3, 4)
  scene.add(key)
  const rim = new THREE.DirectionalLight(new THREE.Color(locked ? "#ffffff" : TIER[tier].c[0]), 1.4)
  rim.position.set(-3, -1, -2)
  scene.add(rim, new THREE.AmbientLight(0xffffff, 0.2))
  return { scene, dispose: () => env.dispose() }
}

function sparkTexture() {
  const cv = document.createElement("canvas")
  cv.width = cv.height = 64
  const c = cv.getContext("2d")!
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, "rgba(255,255,255,1)")
  g.addColorStop(0.25, "rgba(255,255,255,0.7)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  c.fillStyle = g
  c.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(cv)
}

// ===================== Kichik rasm (grid uchun) =====================
// Bitta umumiy WebGL konteksti: har nishon bir marta chiziladi, natija (PNG) xotirada saqlanadi.
let snap: { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera } | null = null
// Kuchsiz qurilmada WebGL konteksti uzilsa, undan keyingi rasmlar bo'sh chiqadi: 3D surat to'xtatiladi, 2D ishlaydi
let snapDead = false
const snapCache = new Map<string, Promise<string>>()
let chain: Promise<unknown> = Promise.resolve()
const idle = () =>
  new Promise<void>((r) => ("requestIdleCallback" in window ? window.requestIdleCallback(() => r(), { timeout: 120 }) : setTimeout(r, 16)))

export function snapshotMedal(b: MedalSpec, px: number): Promise<string> {
  const key = `${b.id}|${b.tier}|${b.locked ? 1 : 0}|${b.hidden ? 1 : 0}|${px}`
  const hit = snapCache.get(key)
  if (hit) return hit
  const p = chain.then(idle).then(() => {
    if (snapDead) throw new Error("webgl")
    if (!snap) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
      camera.position.set(0, 0, 4.35)
      snap = { renderer, camera }
    }
    const { renderer, camera } = snap
    renderer.setPixelRatio(1)
    renderer.setSize(px, px, false)
    renderer.setClearColor(0x000000, 0)
    const st = stage(renderer, b.tier, !!b.locked)
    const m = buildMedal(b, { size: Math.min(1024, Math.max(256, px * 2)) })
    m.group.rotation.set(0.1, -0.3, 0)
    st.scene.add(m.group)
    renderer.render(st.scene, camera)
    const url = renderer.domElement.toDataURL("image/png")
    // Uzilish ba'zan kech bildiriladi: medal rasmi hech qachon bunchalik kichik bo'lmaydi
    const lost = renderer.getContext().isContextLost() || url.length < 1200
    m.dispose()
    st.dispose()
    if (lost) {
      snapDead = true
      snap = null
      renderer.dispose()
      throw new Error("webgl")
    }
    return url
  })
  chain = p.catch(() => undefined)
  snapCache.set(key, p)
  p.catch(() => snapCache.delete(key))
  return p
}

// ===================== Katta ko'rinish (aylanuvchi) =====================
export default function Medal3D({ caption = "", className, ...b }: Medal3DProps) {
  const host = useRef<HTMLDivElement>(null)
  const { id, title, tier, category, locked, hidden, goal, scale } = b

  useEffect(() => {
    const el = host.current
    if (!el) return
    const spec: MedalSpec = { id, title, tier, category, locked, hidden, goal, scale }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    el.appendChild(renderer.domElement)
    const cv = renderer.domElement
    cv.style.touchAction = "none"
    cv.style.cursor = "grab"

    const st = stage(renderer, tier, !!locked)
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
    camera.position.set(0, 0, 5.6)
    const medal = buildMedal(spec, { size: 1024, caption, back: true })
    st.scene.add(medal.group)

    // Uchqunlar
    let sparks: THREE.Points | null = null
    const extra: { dispose: () => void }[] = []
    if (!locked) {
      const n = tier === "legend" || tier === "diamond" ? 70 : tier === "gold" ? 50 : 30
      const pos = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2
        const r = 1.15 + Math.random() * 0.3
        pos[i * 3] = Math.cos(a) * r
        pos[i * 3 + 1] = Math.sin(a) * r
        pos[i * 3 + 2] = (Math.random() - 0.5) * 0.8
      }
      const sg = new THREE.BufferGeometry()
      sg.setAttribute("position", new THREE.BufferAttribute(pos, 3))
      const map = sparkTexture()
      const sm = new THREE.PointsMaterial({
        size: 0.07,
        map,
        color: new THREE.Color(TIER[tier].c[0]),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
      extra.push(sg, sm, map)
      sparks = new THREE.Points(sg, sm)
      st.scene.add(sparks)
    }

    const resize = () => {
      const w = el.clientWidth || 300
      const h = el.clientHeight || w
      renderer.setSize(w, h, false)
      cv.style.width = "100%"
      cv.style.height = "100%"
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    // Aylantirish: suring — inersiya, keyin yana sekin aylanish
    const AUTO = 0.55
    let rotY = -0.6
    let velY = 13
    let tiltX = 0
    let dragging = false
    let lastX = 0
    let lastY = 0
    let lastT = 0
    let sc = 0.35
    const down = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      lastT = performance.now()
      velY = 0
      cv.setPointerCapture(e.pointerId)
      cv.style.cursor = "grabbing"
    }
    const move = (e: PointerEvent) => {
      if (!dragging) return
      const now = performance.now()
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      const dt = Math.max(1, now - lastT) / 1000
      const k = 4.2 / Math.max(el.clientWidth, 200)
      rotY += dx * k
      velY = velY * 0.4 + ((dx * k) / dt) * 0.6
      tiltX = Math.max(-0.55, Math.min(0.55, tiltX + dy * k * 0.6))
      lastX = e.clientX
      lastY = e.clientY
      lastT = now
    }
    const up = (e: PointerEvent) => {
      dragging = false
      cv.style.cursor = "grab"
      try {
        cv.releasePointerCapture(e.pointerId)
      } catch {
        /* */
      }
      if (performance.now() - lastT > 80) velY = 0
      velY = Math.max(-25, Math.min(25, velY))
    }
    cv.addEventListener("pointerdown", down)
    cv.addEventListener("pointermove", move)
    cv.addEventListener("pointerup", up)
    cv.addEventListener("pointercancel", up)

    let raf = 0
    let prev = performance.now()
    const t0 = prev
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      const t = (now - t0) / 1000
      if (!dragging) {
        velY += (AUTO - velY) * Math.min(1, dt * 1.6)
        rotY += velY * dt
        tiltX += (0 - tiltX) * Math.min(1, dt * 4)
      }
      sc += (1 - sc) * Math.min(1, dt * 5)
      const g = medal.group
      g.rotation.set(tiltX + Math.sin(t * 0.9) * 0.04, rotY, 0)
      g.position.y = Math.sin(t * 1.3) * 0.03
      g.scale.setScalar(sc)
      if (sparks) {
        sparks.rotation.z = t * 0.08
        ;(sparks.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(t * 2.4) * 0.35
      }
      renderer.render(st.scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      cv.removeEventListener("pointerdown", down)
      cv.removeEventListener("pointermove", move)
      cv.removeEventListener("pointerup", up)
      cv.removeEventListener("pointercancel", up)
      medal.dispose()
      extra.forEach((d) => d.dispose())
      st.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      cv.remove()
    }
  }, [id, title, tier, category, locked, hidden, goal, scale, caption])

  return <div ref={host} className={className} />
}
