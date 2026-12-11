// image-diff <before|-> <after|-> <out dir> <scale>
// Draws both versions of an image (anything NSImage reads: PNG, JPEG, GIF, WebP, HEIC, TIFF, SVG, PDF…)
// onto one canvas, top-left aligned, and writes into <out dir>:
//   before.png, after.png  the two versions on that canvas (transparent where one is smaller)
//   heat.png               the after version dimmed to grey, changed pixels painted yellow to red by how much
// "-" stands for a side that doesn't exist (an added or a deleted image). Vector images are drawn at <scale>
// (0: with their long side at 1024 pixels).
// Prints one JSON line: {"width","height","before":[w,h]|null,"after":[w,h]|null,"changed","total","box"}
// or {"error"}.
import AppKit

func fail(_ message: String) -> Never {
  print("{\"error\":\"\(message.replacingOccurrences(of: "\"", with: "'"))\"}")
  exit(0)
}

let args = CommandLine.arguments
guard args.count >= 5 else { fail("usage: image-diff before after outdir scale") }
let scale = Double(args[4]) ?? 0
let outDir = args[3]

func load(_ path: String) -> NSImage? {
  if path == "-" { return nil }
  guard let image = NSImage(contentsOfFile: path) else { fail("Can't read \((path as NSString).lastPathComponent)") }
  return image
}

// Pixel size: a bitmap's own pixels, a vector image's points times the scale.
func pixels(_ image: NSImage) -> (Int, Int) {
  if let rep = image.representations.compactMap({ $0 as? NSBitmapImageRep }).first, rep.pixelsWide > 0 {
    return (rep.pixelsWide, rep.pixelsHigh)
  }
  // A scale of 0 means "large enough to inspect": the long side at 1024 pixels.
  let s = scale > 0 ? scale : 1024 / max(1, max(image.size.width, image.size.height))
  return (max(1, Int((image.size.width * s).rounded())), max(1, Int((image.size.height * s).rounded())))
}

let before = load(args[1]), after = load(args[2])
if before == nil && after == nil { fail("Nothing to compare") }
let sizeA = before.map(pixels), sizeB = after.map(pixels)
let width = max(sizeA?.0 ?? 0, sizeB?.0 ?? 0), height = max(sizeA?.1 ?? 0, sizeB?.1 ?? 0)
if width * height > 40_000_000 { fail("Too large to compare (\(width) × \(height))") }

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let info = CGImageAlphaInfo.premultipliedLast.rawValue

func canvas() -> CGContext {
  CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space, bitmapInfo: info)!
}

// The image drawn at its pixel size in the canvas's top-left corner.
func draw(_ image: NSImage?, _ size: (Int, Int)?) -> CGContext {
  let ctx = canvas()
  guard let image = image, let (w, h) = size else { return ctx }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
  image.draw(in: NSRect(x: 0, y: height - h, width: w, height: h), from: .zero, operation: .copy, fraction: 1)
  NSGraphicsContext.restoreGraphicsState()
  return ctx
}

func write(_ ctx: CGContext, _ name: String) {
  let url = URL(fileURLWithPath: "\(outDir)/\(name)") as CFURL
  guard let image = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(url, "public.png" as CFString, 1, nil) else { fail("Can't write \(name)") }
  CGImageDestinationAddImage(dest, image, nil)
  if !CGImageDestinationFinalize(dest) { fail("Can't write \(name)") }
}

let a = draw(before, sizeA), b = draw(after, sizeB)
write(a, "before.png")
write(b, "after.png")

let pa = a.data!.bindMemory(to: UInt8.self, capacity: width * height * 4)
let pb = b.data!.bindMemory(to: UInt8.self, capacity: width * height * 4)
let heat = canvas()
let ph = heat.data!.bindMemory(to: UInt8.self, capacity: width * height * 4)
var changed = 0, minX = width, minY = height, maxX = -1, maxY = -1
// A change smaller than this (out of 255 on any channel) is compression noise, not an edit.
let threshold = 6

for y in 0..<height {
  for x in 0..<width {
    let i = (y * width + x) * 4
    var delta = 0
    for c in 0..<4 { delta = max(delta, abs(Int(pa[i + c]) - Int(pb[i + c]))) }
    // The base: the newer version (else the older one) as dim grey, so the change has a context.
    let src = after != nil ? pb : pa
    let alpha = Double(src[i + 3]) / 255
    let lum = alpha > 0 ? (0.299 * Double(src[i]) + 0.587 * Double(src[i + 1]) + 0.114 * Double(src[i + 2])) / alpha : 0
    var r = 16 + lum * 0.22 * alpha, g = r, bl = r
    if delta > threshold {
      changed += 1
      minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
      let t = Double(delta) / 255, mix = 0.45 + 0.55 * t
      // Yellow for a slight change, red for a large one.
      let (cr, cg, cb) = (255.0, 214.0 - 174.0 * t, 40.0 * (1 - t))
      r = r * (1 - mix) + cr * mix; g = g * (1 - mix) + cg * mix; bl = bl * (1 - mix) + cb * mix
    }
    ph[i] = UInt8(min(255, r)); ph[i + 1] = UInt8(min(255, g)); ph[i + 2] = UInt8(min(255, bl)); ph[i + 3] = 255
  }
}
write(heat, "heat.png")

func pair(_ s: (Int, Int)?) -> String { s.map { "[\($0.0),\($0.1)]" } ?? "null" }
let box = maxX < 0 ? "null" : "[\(minX),\(minY),\(maxX + 1),\(maxY + 1)]"
print("{\"width\":\(width),\"height\":\(height),\"before\":\(pair(sizeA)),\"after\":\(pair(sizeB)),\"changed\":\(changed),\"total\":\(width * height),\"box\":\(box)}")
