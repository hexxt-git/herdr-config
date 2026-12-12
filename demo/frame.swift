// Gives a window screenshot a light border, as macOS draws around dark windows: every visible
// pixel within 2 px of a transparent one (or of the image's edge) is lightened. Overwrites the file.
// swift demo/frame.swift <file.png>
import AppKit

let url = URL(fileURLWithPath: CommandLine.arguments[1])
let src = CGImageSourceCreateWithURL(url as CFURL, nil)!
let image = CGImageSourceCreateImageAtIndex(src, 0, nil)!
let w = image.width, h = image.height
var px = [UInt8](repeating: 0, count: w * h * 4)
let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))

let alpha = { (x: Int, y: Int) -> UInt8 in x < 0 || y < 0 || x >= w || y >= h ? 0 : px[(y * w + x) * 4 + 3] }
let band = 2, strength = 0.22
var out = px
for y in 0..<h {
  // Only the rows near the top and bottom, and the columns near the sides, can be near the edge.
  let rows = y < 64 || y >= h - 64
  for x in 0..<w where rows || x < band + 1 || x >= w - band - 1 {
    let i = (y * w + x) * 4, a = px[i + 3]
    if a == 0 { continue }
    var near = false
    for dy in -band...band where !near { for dx in -band...band where alpha(x + dx, y + dy) < 128 { near = true; break } }
    if !near { continue }
    for c in 0..<3 {
      let v = Double(px[i + c])
      out[i + c] = UInt8(min(Double(a), v + (Double(a) - v) * strength))
    }
  }
}

let outCtx = CGContext(data: &out, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
let rep = NSBitmapImageRep(cgImage: outCtx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: url)
