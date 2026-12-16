import AppKit
import ApplicationServices
import ScreenCaptureKit

typealias Object = [String: Any]
enum Refusal: String, Error { case changed, permission, capture, protected, input, focus, unsupported }
struct Request: Decodable {
    let op, mode: String
    let access: String?
    let allowed: [String]
    let window: String?
    let tree, image: Bool?
    let action: Action?
    let expected: Bounds?
}
struct Action: Decodable {
    let kind: String
    let x, y, toX, toY, lines: Int?
    let double: Bool?
    let key, text: String?
}
struct Bounds: Decodable, Equatable {
    let window, app, title: String
    var field: String? = nil
    let left, top, width, height: Int
    var json: Object {
        ["window":window, "app":app, "title":title, "left":left, "top":top, "width":width, "height":height]
    }
    func point(_ x: Int?, _ y: Int?) throws -> CGPoint {
        guard let x, let y, (0..<width).contains(x), (0..<height).contains(y) else { throw Refusal.changed }
        return CGPoint(x: left + x, y: top + y)
    }
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}
func element(_ parent: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(parent, name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}
func rect(_ item: AXUIElement) -> CGRect? {
    var p = CGPoint.zero
    var s = CGSize.zero
    guard let pos = attribute(item, kAXPositionAttribute), let size = attribute(item, kAXSizeAttribute),
          CFGetTypeID(pos) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID(),
          AXValueGetValue(pos as! AXValue, .cgPoint, &p), AXValueGetValue(size as! AXValue, .cgSize, &s)
    else { return nil }
    return CGRect(origin: p, size: s)
}
func secure(_ item: AXUIElement) -> Bool {
    (attribute(item, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole
}
func nodes(_ root: AXUIElement, _ bounds: Bounds) -> [Object] {
    var entries: [Object] = []
    let end = ProcessInfo.processInfo.systemUptime + 2
    func visit(_ item: AXUIElement, depth: Int) {
        guard depth < 16, entries.count < 250, ProcessInfo.processInfo.systemUptime < end else { return }
        guard !secure(item) else { return }
        var node: Object = ["depth":depth, "role":attribute(item, kAXRoleAttribute) as? String ?? ""]
        let label = (attribute(item, kAXTitleAttribute) as? String) ?? (attribute(item, kAXDescriptionAttribute) as? String)
        node["label"] = String((label ?? "").prefix(160))
        if let frame = rect(item) {
            node["bounds"] = [Int(frame.minX) - bounds.left, Int(frame.minY) - bounds.top, Int(frame.width), Int(frame.height)]
        }
        entries.append(node)
        var children: CFArray?
        if AXUIElementCopyAttributeValues(item, kAXChildrenAttribute as CFString, 0, 250, &children) == .success,
           let list = children as? [AXUIElement] {
            for child in list {
                if entries.count >= 250 || ProcessInfo.processInfo.systemUptime >= end { break }
                visit(child, depth: depth + 1)
            }
        }
    }
    visit(root, depth: 0)
    return entries
}

struct Window {
    let pid: pid_t
    let id: CGWindowID
    let bounds: Bounds
    let active: Bool
    var json: Object { bounds.json.merging(["active":active]) { _,new in new } }
    var axApp: AXUIElement { AXUIElementCreateApplication(pid) }
    var axWindow: AXUIElement? {
        guard AXIsProcessTrusted(), let list = attribute(axApp, kAXWindowsAttribute) as? [AXUIElement] else { return nil }
        let matches = list.filter {
            guard let box = rect($0) else { return false }
            return Int(box.minX) == bounds.left && Int(box.minY) == bounds.top &&
                Int(box.width) == bounds.width && Int(box.height) == bounds.height
        }
        return matches.count == 1 ? matches.first : nil
    }
    func inputField() -> (String, AXUIElement)? {
        guard active, AXIsProcessTrusted(), let focused = element(axApp,kAXFocusedUIElementAttribute),
              !secure(focused), let root = axWindow, let win = element(focused,kAXWindowAttribute),
              CFEqual(win,root), let role = attribute(focused,kAXRoleAttribute) as? String,
              [kAXTextFieldRole,kAXTextAreaRole,kAXComboBoxRole].contains(role), let box = rect(focused)
        else { return nil }
        var editable = DarwinBoolean(false)
        guard AXUIElementIsAttributeSettable(focused,kAXValueAttribute as CFString,&editable) == .success,
              editable.boolValue else { return nil }
        let identifier = attribute(focused,kAXIdentifierAttribute) as? String ?? ""
        return ("\(role):\(identifier):\(box)",focused)
    }
    func checkSecureFocus() throws {
        if let field = element(axApp, kAXFocusedUIElementAttribute), secure(field) { throw Refusal.protected }
    }
}
func windows(_ request: Request) -> [Window] {
    guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [Object] else { return [] }
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
    var first = true
    var list: [Window] = []
    for row in info {
        guard row[kCGWindowLayer as String] as? Int == 0,
              let pid = row[kCGWindowOwnerPID as String] as? pid_t,
              let id = row[kCGWindowNumber as String] as? CGWindowID,
              let raw = row[kCGWindowBounds as String] as? Object,
              let box = CGRect(dictionaryRepresentation: raw as CFDictionary),
              box.width >= 1, box.height >= 1 else { continue }
        let active = first && front == pid
        first = false
        guard let app = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier,
              request.allowed.contains(app) else { continue }
        let title = String(((row[kCGWindowName as String] as? String) ?? "").prefix(256))
        let bounds = Bounds(window: "\(pid):\(id)", app: app, title: title, left: Int(box.minX),
                            top: Int(box.minY), width: Int(box.width), height: Int(box.height))
        list.append(Window(pid: pid, id: id, bounds: bounds, active: active))
        if list.count == 128 { break }
    }
    return list
}
func capture(_ window: Window) async throws -> String {
    guard CGPreflightScreenCaptureAccess() else { throw Refusal.permission }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    guard let source = content.windows.first(where: { $0.windowID == window.id && $0.owningApplication?.processID == window.pid }),
          window.bounds.width * window.bounds.height <= 16000000 else { throw Refusal.capture }
    let filter = SCContentFilter(desktopIndependentWindow: source)
    let options = SCStreamConfiguration()
    options.width = window.bounds.width
    options.height = window.bounds.height
    options.capturesAudio = false
    options.showsCursor = false
    options.ignoreShadowsSingleWindow = true
    let shot = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: options)
    guard shot.width == options.width, shot.height == options.height,
          let png = NSBitmapImageRep(cgImage: shot).representation(using: .png, properties: [:]),
          png.count < 11000000 else { throw Refusal.capture }
    return png.base64EncodedString()
}
func perform(_ a: Action, _ window: Window, _ request: Request) throws {
    let b = window.bounds
    func check() throws {
        guard let current = windows(request).first(where: { $0.id == window.id }), current.active,
              current.bounds == b else { throw Refusal.changed }
        try current.checkSecureFocus()
    }
    func mouse(_ type: CGEventType, _ at: CGPoint, _ count: Int = 1) throws {
        guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)
        else { throw Refusal.input }
        event.setIntegerValueField(.mouseEventClickState, value: Int64(count))
        event.postToPid(window.pid)
    }
    let keys: [String:(CGKeyCode,CGEventFlags)] = [
        "enter":(36,[]), "tab":(48,[]), "space":(49,[]), "backspace":(51,[]), "escape":(53,[]),
        "left":(123,[]), "right":(124,[]), "down":(125,[]), "up":(126,[]),
        "select_all":(0,.maskCommand), "undo":(6,.maskCommand), "redo":(6,[.maskCommand,.maskShift])]
    func key(_ code: CGKeyCode, flags: CGEventFlags, text: String? = nil) throws {
        for down in [true,false] {
            guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else { throw Refusal.input }
            event.flags = flags
            if let text {
                let units = Array(text.utf16)
                event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            }
            event.postToPid(window.pid)
        }
    }
    try check()
    switch a.kind {
    case "click", "drag":
        let start = try b.point(a.x,a.y)
        let finish = a.kind == "drag" ? try b.point(a.toX,a.toY) : start
        for count in 1...(a.double == true ? 2 : 1) {
            try check()
            try mouse(.mouseMoved,start)
            try mouse(.leftMouseDown,start,count)
            var cursor = start
            defer { try? mouse(.leftMouseUp,cursor,count) }
            if a.kind == "drag" {
                for step in 1...12 {
                    try check()
                    cursor = CGPoint(x:start.x+(finish.x-start.x)*CGFloat(step)/12, y:start.y+(finish.y-start.y)*CGFloat(step)/12)
                    try mouse(.leftMouseDragged,cursor)
                    usleep(12000)
                }
            }
        }
    case "scroll":
        guard let lines = a.lines, abs(lines) <= 20,
              let event = CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1,
                                  wheel1: -Int32(lines), wheel2: 0, wheel3: 0) else { throw Refusal.input }
        event.location = try b.point(a.x,a.y)
        event.postToPid(window.pid)
    case "key":
        guard let pair = keys[a.key ?? ""] else { throw Refusal.input }
        try key(pair.0, flags:pair.1)
    case "type":
        guard let text = a.text, text.utf16.count <= 1024,
              let (identity, original) = window.inputField(), request.expected?.field == identity
        else { throw Refusal.input }
        for character in text {
            try check()
            guard let focus = element(window.axApp,kAXFocusedUIElementAttribute),
                  CFEqual(focus,original), !secure(focus), String(character).utf16.count <= 20 else { throw Refusal.input }
            try key(0, flags: [], text: String(character))
        }
    default: throw Refusal.unsupported
    }
}
@main struct Visual {
    static func run(_ request: Request) async throws -> Object {
        if request.op == "visual_permissions" { return try await Consent.prompt(request) }
        var access = Consent.status
        access["approved"] = Consent.approved(request)
        guard Consent.approved(request) else {
            if request.op == "visual_windows" { return ["windows":[], "access":access] }
            throw Refusal.permission
        }
        let list = windows(request)
        if request.op == "visual_windows" { return ["windows":list.map(\.json),"access":access] }
        guard let target = list.first(where: { $0.bounds.window == request.window }) else { throw Refusal.changed }
        if request.op == "visual_inspect" {
            var frame = target.json
            frame["field"] = target.inputField()?.0
            var output: Object = ["frame":frame,"access":access]
            if request.tree == true && !AXIsProcessTrusted() && request.image != true { throw Refusal.permission }
            if AXIsProcessTrusted() {
                try target.checkSecureFocus()
                if request.tree == true { output["nodes"] = target.axWindow.map { nodes($0,target.bounds) } ?? [] }
            }
            if request.image == true { output["image"] = try await capture(target) }
            guard windows(request).contains(where: { $0.bounds == target.bounds && $0.active == target.active }) else { throw Refusal.changed }
            return output
        }
        guard request.mode == "control", AXIsProcessTrusted() else { throw Refusal.permission }
        if request.op == "visual_focus" {
            guard let win = target.axWindow, let app = NSRunningApplication(processIdentifier:target.pid),
                  app.activate(options: []), AXUIElementPerformAction(win,kAXRaiseAction as CFString) == .success else { throw Refusal.focus }
            return ["ok":true]
        }
        guard request.op == "visual_action", let action = request.action, let expected = request.expected, NSDictionary(dictionary: expected.json).isEqual(to: target.bounds.json) else { throw Refusal.changed }
        try perform(action,target,request)
        return ["ok":true]
    }
    @MainActor static func main() async {
        guard Bundle.main.bundleIdentifier == "com.soflution.kilnshell.visual", getppid() == 1 else { return }
        if !CommandLine.arguments.contains("--visual") { _ = try? Consent.prompt(nil); return }
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.25)
        let response: Object
        do {
            guard let line = readLine(), line.utf8.count <= 15000 else { throw Refusal.input }
            let input = try JSONDecoder().decode(Request.self,from:Data(line.utf8))
            if input.op != "visual_permissions" {
                DispatchQueue.global().asyncAfter(deadline:.now()+12) { exit(2) }
            }
            response = try await run(input)
        } catch { response = ["error":(error as? Refusal)?.rawValue ?? "capture"] }
        if let bytes = try? JSONSerialization.data(withJSONObject:response) { FileHandle.standardOutput.write(bytes) }
    }
}
