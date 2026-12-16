// Exercise a private, non-activating window. Do not select or inspect any other application.
import AppKit
@main struct Fixture {
    static func main() throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let panel = NSWindow(contentRect: NSRect(x: 40,y: 40,width: 240,height: 100),
                             styleMask: [.titled], backing: .buffered, defer: false)
        panel.title = "Kilnshell fixture"
        panel.contentView?.addSubview(NSTextField(labelWithString: "Visual test"))
        panel.orderBack(nil)
        if !panel.isVisible { panel.order(.below, relativeTo: 0) }
        panel.display()
        let identity = "dev.soflution.kilnshell.fixture"
        let target = "\(ProcessInfo.processInfo.processIdentifier):\(panel.windowNumber)"
        DispatchQueue.global().async {
            func query(_ op: String) throws -> [String:Any] {
                let p = Process()
                p.executableURL = URL(fileURLWithPath:CommandLine.arguments[1])
                p.arguments = ["--input-type=module","-e",
                    "import {macVisual} from './dist/handlers/visual-mac.js'; process.stdout.write(JSON.stringify(await macVisual(JSON.parse(process.argv[1]))))"]
                let args: [String:Any] = ["op":op,"allowed":[identity],"mode":"read","window":target,"image":true,"tree":true]
                p.arguments?.append(String(decoding: try JSONSerialization.data(withJSONObject:args),as:UTF8.self))
                let output = Pipe()
                p.standardOutput = output
                try p.run()
                let bytes = output.fileHandleForReading.readDataToEndOfFile()
                p.waitUntilExit()
                return try JSONSerialization.jsonObject(with:bytes) as? [String:Any] ?? [:]
            }
            do {
                let status = try query("visual_windows")
                let access = status["access"] as? [String:Bool] ?? [:]
                if access["approved"] == false {
                    let denied = try query("visual_inspect")
                    guard denied["error"] as? String == "permission", denied["image"] == nil else { exit(2) }
                    print("Kilnshell app identity active. Unapproved fixture denied.")
                    exit(0)
                }
                guard let frames = status["windows"] as? [[String:Any]],
                      frames.contains(where: { $0["window"] as? String == target }) else { print("Fixture window missing"); exit(1) }
                let captured = try query("visual_inspect")
                if access["screen"] == true {
                    guard let png = captured["image"] as? String, let bytes = Data(base64Encoded:png),
                          let image = NSBitmapImageRep(data:bytes), image.pixelsWide == 240,
                          image.pixelsHigh >= 100 else { print("Image failed",captured["error"] ?? "size"); exit(3) }
                    print("Isolated PNG verified", image.pixelsWide,image.pixelsHigh)
                } else {
                    guard captured["error"] as? String == "permission" else { exit(4) }
                    print("Screen recording unavailable, access denied as expected")
                }
                exit(0)
            } catch { print(error); exit(5) }
        }
        Timer.scheduledTimer(withTimeInterval: 22, repeats:false) { _ in exit(6) }
        app.run()
    }
}
