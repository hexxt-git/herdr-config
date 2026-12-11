// Renders a font's sample sheet and glyph grid to a PNG with CoreText and prints facts about it as JSON.
// font-sheet <font> <out.png> <#rrggbb text color> <width pt> <scale> <face index>
import CoreGraphics
import CoreText
import Foundation
import ImageIO

func fail(_ message: String) -> Never {
  print(String(data: try! JSONSerialization.data(withJSONObject: ["error": message]), encoding: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
if args.count < 7 { fail("usage: font-sheet font out.png color width scale face") }
let url = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[2])
let hex = args[3].trimmingCharacters(in: CharacterSet(charactersIn: "#"))
let width = CGFloat(Double(args[4]) ?? 900)
let scale = CGFloat(Double(args[5]) ?? 2)
let faceIndex = Int(args[6]) ?? 0

guard let descs = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor], !descs.isEmpty else {
  fail("macOS can't read this font")
}
let desc = descs[min(max(faceIndex, 0), descs.count - 1)]
func font(_ size: CGFloat) -> CTFont { CTFontCreateWithFontDescriptor(desc, size, nil) }
let base = font(24)

var rgb: UInt64 = 0
Scanner(string: hex).scanHexInt64(&rgb)
let ink = CGColor(srgbRed: CGFloat((rgb >> 16) & 255) / 255, green: CGFloat((rgb >> 8) & 255) / 255, blue: CGFloat(rgb & 255) / 255, alpha: 1)
let faint = ink.copy(alpha: 0.45)!
let rule = ink.copy(alpha: 0.12)!
let label = CTFontCreateUIFontForLanguage(.system, 11, nil)!

// Text the font can draw: the pangram when it covers Latin, else its own first characters.
let charset = CTFontCopyCharacterSet(base) as CharacterSet
func covered(_ s: String) -> Bool { s.unicodeScalars.allSatisfy { $0 == " " || charset.contains($0) } }
var own: [String] = []
for plane in 0...2 where own.count < 120 {
  for v in (plane << 16)..<((plane + 1) << 16) where own.count < 120 {
    if let u = Unicode.Scalar(v), charset.contains(u), !CharacterSet.whitespacesAndNewlines.contains(u), !CharacterSet.controlCharacters.contains(u) {
      own.append(String(Character(u)))
    }
  }
}
let latin = covered("The quick brown fox jumps over the lazy dog")
let sample = latin ? "The quick brown fox jumps over the lazy dog" : own.prefix(40).joined()
var rows: [String] = latin
  ? ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789 .,:;!?&@#%*+=-()[]{}"].map { String($0.filter { covered(String($0)) }) }
  : stride(from: 0, to: own.count, by: 30).map { own[$0..<min($0 + 30, own.count)].joined() }
if covered("مرحبا بالعالم") { rows.append("أبجد هوز حطي كلمن سعفص قرشت") }

func line(_ text: String, _ f: CTFont, _ color: CGColor) -> CTLine {
  let attrs: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String): f, NSAttributedString.Key(kCTForegroundColorAttributeName as String): color]
  return CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attrs))
}

enum Item { case text(CTLine, CGFloat, CGFloat), gap(CGFloat), rule, glyphs([CGGlyph], CGFloat) }
var items: [Item] = []
// Drops words (or characters, for text without spaces) until the line fits the width.
func add(_ text: String, _ f: CTFont, _ color: CGColor) {
  var t = text
  var l = line(t, f, color)
  while CTLineGetTypographicBounds(l, nil, nil, nil) > Double(width - 48) && t.count > 1 {
    if let space = t.lastIndex(of: " ") { t = String(t[..<space]) } else { t.removeLast() }
    l = line(t, f, color)
  }
  items.append(.text(l, CTFontGetAscent(f), CTFontGetDescent(f) + CTFontGetLeading(f)))
}

for size in [12, 18, 24, 36, 56] as [CGFloat] {
  add("\(Int(size))", label, faint)
  items.append(.gap(4))
  add(sample, font(size), ink)
  items.append(.gap(14))
}
items.append(.rule)
items.append(.gap(16))
for r in rows where !r.isEmpty {
  add(r, font(28), ink)
  items.append(.gap(8))
}
items.append(.gap(8))
items.append(.rule)
items.append(.gap(16))
let count = CTFontGetGlyphCount(base)
let shown = min(count - 1, 480)
add("Glyphs · \(count) in this font\(shown < count - 1 ? ", first \(shown) shown" : "")", label, faint)
items.append(.gap(10))
let cell: CGFloat = 52
let perRow = max(1, Int((width - 48) / cell))
let glyphs = (1...max(1, shown)).map { CGGlyph($0) }
items.append(.glyphs(glyphs, cell))
items.append(.gap(24))

func height(_ item: Item) -> CGFloat {
  switch item {
  case .text(_, let a, let d): return ceil(a + d)
  case .gap(let g): return g
  case .rule: return 1
  case .glyphs(let g, let c): return CGFloat((g.count + perRow - 1) / perRow) * c
  }
}
let total = items.reduce(24) { $0 + height($1) }
let pw = Int(width * scale), ph = Int(total * scale)
guard let ctx = CGContext(data: nil, width: pw, height: ph, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
  fail("Couldn't make the picture")
}
ctx.scaleBy(x: scale, y: scale)
var top: CGFloat = 24
let glyphFont = font(30)
for item in items {
  let h = height(item)
  switch item {
  case .text(let l, let a, _):
    ctx.textPosition = CGPoint(x: 24, y: total - top - a)
    CTLineDraw(l, ctx)
  case .rule:
    ctx.setFillColor(rule)
    ctx.fill(CGRect(x: 24, y: total - top - 1, width: width - 48, height: 1))
  case .glyphs(let g, let c):
    // Glyph positions are offset by the text position the last line left behind.
    ctx.textMatrix = .identity
    ctx.textPosition = .zero
    ctx.setFillColor(ink)
    for (i, glyph) in g.enumerated() {
      let col = i % perRow, row = i / perRow
      var gl = glyph
      var box = CGRect.zero
      CTFontGetBoundingRectsForGlyphs(glyphFont, .default, &gl, &box, 1)
      var adv = CGSize.zero
      CTFontGetAdvancesForGlyphs(glyphFont, .default, &gl, &adv, 1)
      let x = 24 + CGFloat(col) * c + (c - adv.width) / 2
      let y = total - top - CGFloat(row + 1) * c + (c - CTFontGetAscent(glyphFont) + CTFontGetDescent(glyphFont)) / 2
      var pos = CGPoint(x: x, y: y)
      CTFontDrawGlyphs(glyphFont, &gl, &pos, 1, ctx)
    }
  case .gap: break
  }
  top += h
}
guard let img = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(out as CFURL, "public.png" as CFString, 1, nil) else { fail("Couldn't write the picture") }
CGImageDestinationAddImage(dest, img, nil)
if !CGImageDestinationFinalize(dest) { fail("Couldn't write the picture") }

func name(_ key: CFString) -> String { (CTFontCopyName(base, key) as String?) ?? "" }
let faces = descs.map { d -> String in
  let f = CTFontCreateWithFontDescriptor(d, 12, nil)
  return (CTFontCopyName(f, kCTFontStyleNameKey) as String?) ?? (CTFontCopyFullName(f) as String)
}
let info: [String: Any] = [
  "family": CTFontCopyFamilyName(base) as String, "style": name(kCTFontStyleNameKey), "full": CTFontCopyFullName(base) as String,
  "version": name(kCTFontVersionNameKey), "glyphs": count, "faces": faces, "width": pw, "height": ph,
]
print(String(data: try! JSONSerialization.data(withJSONObject: info), encoding: .utf8)!)
