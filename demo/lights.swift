// Exits 1 if a window screenshot's close button is grey (the window wasn't focused when shot).
// swift demo/lights.swift <file.png>
import AppKit

let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL, nil)!
let rep = NSBitmapImageRep(cgImage: CGImageSourceCreateImageAtIndex(src, 0, nil)!)
// The close button's centre in a 2x shot.
let c = rep.colorAt(x: 38, y: 48)!.usingColorSpace(.sRGB)!
exit(c.redComponent - c.greenComponent > 0.25 ? 0 : 1)
