import * as api from "@/lib/api"

/**
 * Kitob yuklash: PDF shu brauzerda (pdf.js) sahifa-rasmga aylantiriladi va serverga sahifama-sahifa
 * yuboriladi. Asl PDF hech qayerga yuborilmaydi — o'quvchi faqat suv belgili rasmlarni ko'radi.
 */

export type BookSource = { kind: "pdf"; file: File } | { kind: "images"; files: File[] }

/** Sahifa kengligi (px): telefonda ham, kompyuterda ham tiniq, hajmi ~200–500 KB */
const PAGE_W = 1400
const MAX_SIDE = 3800
const MAX_BYTES = 1_800_000

type PdfTask = ReturnType<typeof import("pdfjs-dist").getDocument>
type PdfDoc = Awaited<PdfTask["promise"]>

/** Ochilgan PDF va uni yopish (pdf.js 6: destroy yuklash vazifasida) */
async function openPdf(file: File): Promise<{ doc: PdfDoc; close: () => Promise<void> }> {
  const pdfjs = await import("pdfjs-dist")
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    // ?worker — Vite oddiy .js fayl chiqaradi (.mjs ni ba'zi serverlar noto'g'ri turda beradi)
    const PdfWorker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?worker")).default
    pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker()
  }
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
    const doc = await task.promise
    return { doc, close: () => task.destroy() }
  } catch (e) {
    const name = (e as { name?: string })?.name
    if (name === "PasswordException") throw new Error("PDF parol bilan himoyalangan — parolsiz nusxasini yuklang")
    throw new Error("PDF faylni ochib bo'lmadi")
  }
}

export function sourceFromFiles(files: File[]): BookSource | string {
  if (files.length === 0) return "Fayl tanlang"
  const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name))
  if (pdfs.length > 0) {
    if (files.length > 1) return "Bitta PDF yoki bir nechta rasm tanlang"
    return { kind: "pdf", file: pdfs[0] }
  }
  const imgs = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type))
  if (imgs.length !== files.length) return "Faqat PDF yoki rasm (jpg, png, webp)"
  // Telefon kamerasi nomlari tartib bo'yicha: IMG_001, IMG_002 ...
  imgs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return { kind: "images", files: imgs }
}

export function suggestTitle(src: BookSource): string {
  const name = src.kind === "pdf" ? src.file.name : ""
  return name
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
}

export async function countPages(src: BookSource): Promise<number> {
  if (src.kind === "images") return src.files.length
  const { doc, close } = await openPdf(src.file)
  const n = doc.numPages
  await close()
  return n
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Sahifani rasmga aylantirib bo'lmadi"))), "image/jpeg", quality),
  )
}

async function canvasToPage(canvas: HTMLCanvasElement): Promise<Blob> {
  let blob = await toJpeg(canvas, 0.82)
  if (blob.size > MAX_BYTES) blob = await toJpeg(canvas, 0.6)
  return blob
}

function whiteCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, w, h)
  return { canvas, ctx }
}

async function renderPdfPage(doc: PdfDoc, n: number): Promise<Blob> {
  const page = await doc.getPage(n)
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(PAGE_W / base.width, MAX_SIDE / base.height, 4)
  const viewport = page.getViewport({ scale })
  const { canvas, ctx } = whiteCanvas(Math.round(viewport.width), Math.round(viewport.height))
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  page.cleanup()
  const blob = await canvasToPage(canvas)
  canvas.width = canvas.height = 0
  return blob
}

async function renderImage(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / bmp.width, MAX_SIDE / bmp.height)
  const { canvas, ctx } = whiteCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale))
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await canvasToPage(canvas)
  canvas.width = canvas.height = 0
  return blob
}

async function uploadWithRetry(bookId: string, n: number, blob: Blob, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError")
    try {
      return await api.uploadBookPage(bookId, n, blob)
    } catch (e) {
      const status = (e as api.ApiError)?.status
      if (attempt >= 3 || (status && status >= 400 && status < 500)) throw e
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt))
    }
  }
}

/**
 * Sahifalarni chizib yuklaydi. `skip` — allaqachon yuklangan sahifalar (to'xtab qolgan yuklashni davom ettirish).
 * Keyingi sahifa chizilayotganda oldingisi yuklanadi.
 */
export async function uploadBookPages(
  bookId: string,
  src: BookSource,
  opts: { skip?: Set<number>; signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<void> {
  const pdf = src.kind === "pdf" ? await openPdf(src.file) : null
  const doc = pdf?.doc
  const total = doc ? doc.numPages : src.kind === "images" ? src.files.length : 0
  const todo = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !opts.skip?.has(n))
  let done = total - todo.length
  opts.onProgress?.(done, total)
  let pending: Promise<unknown> | null = null
  try {
    for (const n of todo) {
      if (opts.signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError")
      const blob = doc ? await renderPdfPage(doc, n) : await renderImage((src as { files: File[] }).files[n - 1])
      if (pending) await pending
      pending = uploadWithRetry(bookId, n, blob, opts.signal).then(() => opts.onProgress?.(++done, total))
    }
    if (pending) await pending
  } finally {
    await pdf?.close()
  }
}
