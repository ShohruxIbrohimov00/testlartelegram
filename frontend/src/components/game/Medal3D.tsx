import { useEffect, useRef } from "react"
import * as THREE from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js"
import type { BadgeTier } from "@/lib/types"
import { SHAPES, TIER } from "./Badge"

/**
 * 3D nishon (three.js): har daraja o'z shaklida — metall korpus (qirralari silliqlangan), old tomonda emal va belgi,
 * orqasida yozuv. Markazda sekin aylanadi, barmoq bilan aylantiriladi (inersiya bilan).
 * Hammasi qurilmada chiziladi: rasm yoki model yuklanmaydi, serverga yuk yo'q.
 */
export interface Medal3DProps {
  icon: string
  title: string
  tier: BadgeTier
  locked?: boolean
  /** Kategoriya — emal rangi shunga qarab (har nishon o'ziga xos) */
  category?: string
  /** Orqa tomondagi sana/izoh */
  caption?: string
  className?: string
}

// Korpus metali (daraja bo'yicha)
const METAL: Record<BadgeTier, { color: string; rough: number; irid?: number; sheen?: string }> = {
  bronze: { color: "#c47a42", rough: 0.32 },
  silver: { color: "#d4dbe5", rough: 0.22 },
  gold: { color: "#f3bd2a", rough: 0.2 },
  diamond: { color: "#a9dcff", rough: 0.12, irid: 0.8 },
  legend: { color: "#c38bff", rough: 0.16, irid: 1, sheen: "#ffd6f5" },
}

// Emal ranglari kategoriya bo'yicha: [yorug', asosiy, to'q]
const ENAMEL: Record<string, [string, string, string]> = {
  streak: ["#ffd08a", "#ff7a1a", "#b8300c"],
  tests: ["#9fd0ff", "#2f7cf6", "#16358f"],
  mastery: ["#d6c4ff", "#7b5cff", "#3a1f9e"],
  live: ["#ffb3b3", "#ef3e4a", "#8c1022"],
  practice: ["#b6f5d0", "#21b573", "#0b6a40"],
  cards: ["#ffe3a3", "#f0a400", "#9a5800"],
  team: ["#a8eef0", "#13a8b5", "#0a5c66"],
  level: ["#e5d1b8", "#a97b4f", "#5c3a1c"],
  friends: ["#ffc6e2", "#ec4c9a", "#8c1957"],
  course: ["#c3f0a9", "#5fb52f", "#2c6412"],
  exam: ["#bfe0ff", "#1f5fd1", "#0d2470"],
  growth: ["#b9f3ea", "#17a38a", "#0a5446"],
  special: ["#5a5a72", "#22222f", "#08080c"],
}

const EMOJI_FONT = `"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif`

function canvasTex(draw: (c: CanvasRenderingContext2D, s: number) => void, size = 1024) {
  const cv = document.createElement("canvas")
  cv.width = cv.height = size
  const c = cv.getContext("2d")!
  draw(c, size)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Matnni aylana bo'ylab yozish (pastki yoy) */
function arcText(c: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number, bottom: boolean) {
  const chars = [...text.toUpperCase()]
  const step = Math.min(0.13, 2.4 / Math.max(chars.length, 1))
  const start = bottom ? Math.PI / 2 + (step * (chars.length - 1)) / 2 : -Math.PI / 2 - (step * (chars.length - 1)) / 2
  chars.forEach((ch, i) => {
    const a = bottom ? start - i * step : start + i * step
    c.save()
    c.translate(cx + r * Math.cos(a), cy + r * Math.sin(a))
    c.rotate(bottom ? a - Math.PI / 2 : a + Math.PI / 2)
    c.fillText(ch, 0, 0)
    c.restore()
  })
}

function frontTexture(icon: string, title: string, tier: BadgeTier, category: string, locked: boolean) {
  const [light, base, dark] = ENAMEL[category] ?? TIER[tier].c
  return canvasTex((c, s) => {
    const m = s / 2
    // Emal: markazdan yorug'
    const g = c.createRadialGradient(m * 0.8, m * 0.7, s * 0.05, m, m, m)
    g.addColorStop(0, light)
    g.addColorStop(0.45, base)
    g.addColorStop(1, dark)
    c.fillStyle = g
    c.fillRect(0, 0, s, s)
    // Gilyosh naqshi (o'yma chiziqlar)
    c.globalAlpha = 0.13
    c.strokeStyle = "#ffffff"
    c.lineWidth = 2
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2
      c.beginPath()
      c.moveTo(m + Math.cos(a) * s * 0.18, m + Math.sin(a) * s * 0.18)
      c.lineTo(m + Math.cos(a) * s * 0.48, m + Math.sin(a) * s * 0.48)
      c.stroke()
    }
    for (let r = s * 0.2; r < s * 0.5; r += s * 0.035) {
      c.beginPath()
      c.arc(m, m, r, 0, Math.PI * 2)
      c.stroke()
    }
    c.globalAlpha = 1
    // Ichki halqa
    c.strokeStyle = "rgba(255,255,255,0.55)"
    c.lineWidth = s * 0.012
    c.beginPath()
    c.arc(m, m, s * 0.355, 0, Math.PI * 2)
    c.stroke()
    // Belgi
    c.textAlign = "center"
    c.textBaseline = "middle"
    c.shadowColor = "rgba(0,0,0,0.35)"
    c.shadowBlur = s * 0.03
    c.shadowOffsetY = s * 0.015
    c.font = `${Math.round(s * 0.36)}px ${EMOJI_FONT}`
    if (locked) c.globalAlpha = 0.6
    c.fillText(icon, m, m + s * 0.02)
    c.globalAlpha = 1
    c.shadowColor = "transparent"
    // Nomi — pastki yoy bo'ylab
    c.fillStyle = "rgba(255,255,255,0.92)"
    c.font = `800 ${Math.round(s * 0.05)}px system-ui,-apple-system,"Segoe UI",sans-serif`
    arcText(c, title, m, m, s * 0.42, true)
    // Yuqorida yulduzchalar
    c.font = `${Math.round(s * 0.045)}px system-ui`
    arcText(c, "★ ★ ★", m, m, s * 0.42, false)
    if (locked) {
      // Olinmagan: hammasi kulrang (Safari'da ctx.filter yo'q — "saturation" aralashmasi hamma joyda ishlaydi)
      c.globalCompositeOperation = "saturation"
      c.fillStyle = "#808080"
      c.fillRect(0, 0, s, s)
      c.globalCompositeOperation = "source-over"
    }
  })
}

function backTexture(title: string, tier: BadgeTier, caption: string, locked: boolean) {
  const [light, base, dark] = locked ? ["#e6e9ef", "#a7afbd", "#5d6573"] : TIER[tier].c
  return canvasTex((c, s) => {
    const m = s / 2
    const g = c.createLinearGradient(0, 0, s, s)
    g.addColorStop(0, light)
    g.addColorStop(0.5, base)
    g.addColorStop(1, dark)
    c.fillStyle = g
    c.fillRect(0, 0, s, s)
    // Silliqlangan metall: konsentrik chiziqlar
    c.globalAlpha = 0.08
    c.strokeStyle = "#000"
    for (let r = 4; r < m; r += 5) {
      c.beginPath()
      c.arc(m, m, r, 0, Math.PI * 2)
      c.stroke()
    }
    c.globalAlpha = 1
    c.textAlign = "center"
    c.textBaseline = "middle"
    c.fillStyle = "rgba(20,20,30,0.75)"
    c.font = `900 ${Math.round(s * 0.075)}px system-ui,-apple-system,sans-serif`
    c.fillText("TestAI", m, m - s * 0.2)
    c.fillStyle = "rgba(20,20,30,0.85)"
    c.font = `800 ${Math.round(s * 0.06)}px system-ui,-apple-system,sans-serif`
    const words = title.split(" ")
    const lines: string[] = []
    let cur = ""
    for (const w of words) {
      if ((cur + " " + w).trim().length > 16) {
        lines.push(cur.trim())
        cur = w
      } else cur = `${cur} ${w}`
    }
    if (cur.trim()) lines.push(cur.trim())
    lines.slice(0, 3).forEach((l, i) => c.fillText(l, m, m - s * 0.03 + i * s * 0.075))
    c.fillStyle = "rgba(20,20,30,0.6)"
    c.font = `600 ${Math.round(s * 0.042)}px system-ui,-apple-system,sans-serif`
    c.fillText(caption, m, m + s * 0.27)
    c.fillText(TIER[tier].name.toUpperCase(), m, m + s * 0.34)
  })
}

function sparkTexture() {
  return canvasTex((c, s) => {
    const m = s / 2
    const g = c.createRadialGradient(m, m, 0, m, m, m)
    g.addColorStop(0, "rgba(255,255,255,1)")
    g.addColorStop(0.25, "rgba(255,255,255,0.7)")
    g.addColorStop(1, "rgba(255,255,255,0)")
    c.fillStyle = g
    c.fillRect(0, 0, s, s)
  }, 64)
}

/** SVG shakl (100x100) -> markazlangan, radiusi ~1 bo'lgan three.js shakllar */
function medalShapes(tier: BadgeTier) {
  const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${SHAPES[tier]}"/></svg>`)
  return data.paths.flatMap((p) => SVGLoader.createShapes(p))
}

export default function Medal3D({ icon, title, tier, category = "", locked = false, caption = "", className }: Medal3DProps) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)
    renderer.domElement.style.touchAction = "none"
    renderer.domElement.style.cursor = "grab"

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const envTex = pmrem.fromScene(room, 0.035).texture
    room.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      ;(m.material as THREE.Material | undefined)?.dispose?.()
    })
    scene.environment = envTex

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
    camera.position.set(0, 0, 5.8)

    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(2.5, 3, 4)
    scene.add(key)
    const rim = new THREE.DirectionalLight(new THREE.Color(TIER[tier].c[0]), 1.4)
    rim.position.set(-3, -1, -2)
    scene.add(rim)
    scene.add(new THREE.AmbientLight(0xffffff, 0.25))

    const disposables: { dispose: () => void }[] = [envTex, pmrem]
    const keep = <T extends { dispose: () => void }>(x: T) => {
      disposables.push(x)
      return x
    }

    // ---- Korpus ----
    const DEPTH = 0.16
    const S = 1 / 46
    const shapes = medalShapes(tier)
    const bodyGeo = keep(
      new THREE.ExtrudeGeometry(shapes, {
        depth: DEPTH / S,
        bevelEnabled: true,
        bevelThickness: 4,
        bevelSize: 3.2,
        bevelSegments: 8,
        curveSegments: 64,
      }),
    )
    bodyGeo.translate(-50, -50, -DEPTH / S / 2)
    bodyGeo.scale(S, S, S)
    bodyGeo.rotateX(Math.PI) // SVG Y pastga -> three.js Y yuqoriga
    bodyGeo.computeVertexNormals()
    const mt = METAL[tier]
    const bodyMat = keep(
      new THREE.MeshPhysicalMaterial({
        color: locked ? "#9aa2b1" : mt.color,
        metalness: locked ? 0.55 : 1,
        roughness: locked ? 0.55 : mt.rough,
        clearcoat: locked ? 0 : 0.6,
        clearcoatRoughness: 0.12,
        iridescence: locked ? 0 : (mt.irid ?? 0),
        iridescenceIOR: 1.6,
        sheen: mt.sheen && !locked ? 0.6 : 0,
        sheenColor: new THREE.Color(mt.sheen ?? "#ffffff"),
      }),
    )
    const medal = new THREE.Group()
    medal.add(new THREE.Mesh(bodyGeo, bodyMat))

    const face = DEPTH / 2 + 4 * S + 0.004
    const R = 0.6
    // Old tomon: emal disk va silliq halqa
    const frontTex = keep(frontTexture(icon, title, tier, category, locked))
    const discGeo = keep(new THREE.CircleGeometry(R, 96))
    const front = new THREE.Mesh(
      discGeo,
      keep(new THREE.MeshPhysicalMaterial({ map: frontTex, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 })),
    )
    front.position.z = face
    medal.add(front)
    const ringGeo = keep(new THREE.TorusGeometry(R + 0.012, 0.03, 24, 128))
    const ringMat = keep(new THREE.MeshPhysicalMaterial({ color: locked ? "#b9c0cc" : mt.color, metalness: 1, roughness: 0.15, clearcoat: 1 }))
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.position.z = face
    medal.add(ring)
    // Orqa tomon
    const backTex = keep(backTexture(title, tier, caption, locked))
    const back = new THREE.Mesh(discGeo, keep(new THREE.MeshPhysicalMaterial({ map: backTex, metalness: 0.85, roughness: 0.28, clearcoat: 0.5 })))
    back.position.z = -face
    back.rotation.y = Math.PI
    medal.add(back)
    const ring2 = new THREE.Mesh(ringGeo, ringMat)
    ring2.position.z = -face
    medal.add(ring2)
    scene.add(medal)

    // ---- Uchqunlar (olingan nishon) ----
    let sparks: THREE.Points | null = null
    if (!locked) {
      const n = tier === "legend" || tier === "diamond" ? 70 : tier === "gold" ? 50 : 30
      const pos = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2
        const r = 1.12 + Math.random() * 0.3
        pos[i * 3] = Math.cos(a) * r
        pos[i * 3 + 1] = Math.sin(a) * r
        pos[i * 3 + 2] = (Math.random() - 0.5) * 0.8
      }
      const sg = keep(new THREE.BufferGeometry())
      sg.setAttribute("position", new THREE.BufferAttribute(pos, 3))
      const sm = keep(
        new THREE.PointsMaterial({
          size: 0.07,
          map: keep(sparkTexture()),
          color: new THREE.Color(TIER[tier].c[0]),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      sparks = new THREE.Points(sg, sm)
      scene.add(sparks)
    }

    // ---- O'lcham ----
    const resize = () => {
      const w = el.clientWidth || 300
      const h = el.clientHeight || w
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = "100%"
      renderer.domElement.style.height = "100%"
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    // ---- Aylantirish: suring, qo'yib yuboring — inersiya, keyin sekin aylanish ----
    const AUTO = 0.55
    let rotY = -0.6
    let velY = 13 // kirishda tez aylanib, sekinlashadi
    let tiltX = 0
    let dragging = false
    let lastX = 0
    let lastY = 0
    let lastT = 0
    let scale = 0.35
    const down = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      lastT = performance.now()
      velY = 0
      renderer.domElement.setPointerCapture(e.pointerId)
      renderer.domElement.style.cursor = "grabbing"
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
      renderer.domElement.style.cursor = "grab"
      try {
        renderer.domElement.releasePointerCapture(e.pointerId)
      } catch {
        /* */
      }
      if (performance.now() - lastT > 80) velY = 0 // to'xtab qo'yib yuborsa — inersiya yo'q
      velY = Math.max(-25, Math.min(25, velY))
    }
    const cv = renderer.domElement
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
      scale += (1 - scale) * Math.min(1, dt * 5)
      medal.rotation.set(tiltX + Math.sin(t * 0.9) * 0.04, rotY, 0)
      medal.position.y = Math.sin(t * 1.3) * 0.03
      medal.scale.setScalar(scale)
      if (sparks) {
        sparks.rotation.z = t * 0.08
        ;(sparks.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(t * 2.4) * 0.35
      }
      renderer.render(scene, camera)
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
      disposables.forEach((d) => d.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
      cv.remove()
    }
  }, [icon, title, tier, category, locked, caption])

  return <div ref={host} className={className} />
}
