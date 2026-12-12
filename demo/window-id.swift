// Prints the CGWindowID of the largest on-screen window owned by the process <pid>.
// swift demo/window-id.swift <pid>
import CoreGraphics

let pid = Int(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
let mine = list.filter { ($0[kCGWindowOwnerPID as String] as? Int) == pid && ($0[kCGWindowLayer as String] as? Int) == 0 }
let area = { (w: [String: Any]) -> Double in
  let b = w[kCGWindowBounds as String] as? [String: Double] ?? [:]
  return (b["Width"] ?? 0) * (b["Height"] ?? 0)
}
if let w = mine.max(by: { area($0) < area($1) }), let id = w[kCGWindowNumber as String] as? Int { print(id) } else { exit(1) }
