import AppKit
import ApplicationServices

enum Consent {
    private static let key = "visualApprovals"
    static var status: [String:Bool] {
        ["screen":CGPreflightScreenCaptureAccess(), "accessibility":AXIsProcessTrusted()]
    }
    static func approved(_ request: Request) -> Bool {
        guard let grants = UserDefaults.standard.dictionary(forKey:key) as? [String:String],
              request.mode == "read" || request.mode == "control", !request.allowed.isEmpty else { return false }
        return request.allowed.allSatisfy { grants[$0] == "control" || grants[$0] == request.mode }
    }
    @MainActor static func prompt(_ request: Request?) throws -> Object {
        let revoke = request == nil || request?.access == "revoke"
        let screen = request?.access == "screen"
        let control = request?.mode == "control"
        let defaults = UserDefaults.standard
        let french = Locale.preferredLanguages.first?.hasPrefix("fr") == true
        func tr(_ en: String,_ fr: String) -> String { french ? fr : en }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.activate()
        let alert = NSAlert()
        alert.messageText = revoke ? tr("Revoke Kilnshell visual access?", "Retirer les accès visuels de Kilnshell ?")
            : screen ? tr("Kilnshell · Screen Recording","Kilnshell · Enregistrement de l’écran")
            : tr("Kilnshell · Accessibility","Kilnshell · Accessibilité")
        if revoke {
            alert.informativeText = tr("Clear all approved apps. You can also revoke macOS permissions in System Settings.",
                                       "Effacer la liste des apps autorisées. Les droits macOS se retirent aussi dans Réglages Système.")
        } else {
            guard let request, !request.allowed.isEmpty, request.allowed.count <= 32,
                  request.allowed.allSatisfy({ $0.count <= 180 && $0.range(of:"^[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$", options:.regularExpression) != nil }),
                  request.mode == "read" || control,
                  screen || request.access == "accessibility" else { throw Refusal.permission }
            let scope = control ? tr("Inspection, clicks and typing", "Inspection, clics et saisie")
                                : tr("Inspection only", "Inspection uniquement")
            alert.informativeText = tr("Allow these apps for local clients until revoked? Captures can contain private information. No audio is recorded.",
                                       "Autoriser ces apps pour les clients locaux jusqu’à révocation ? Les captures peuvent contenir des informations privées. Aucun son n’est enregistré.")
                + "\n\n" + scope + "\n" + request.allowed.joined(separator:"\n")
        }
        alert.addButton(withTitle:tr("Cancel","Annuler"))
        alert.addButton(withTitle:revoke ? tr("Revoke","Retirer") : tr("Continue","Continuer"))
        guard alert.runModal() == .alertSecondButtonReturn else { throw Refusal.permission }
        if revoke {
            defaults.removeObject(forKey:key)
        } else if let request {
            var grants = defaults.dictionary(forKey:key) as? [String:String] ?? [:]
            for id in request.allowed { grants[id] = request.mode }
            defaults.set(grants,forKey:key)
            if screen && !CGPreflightScreenCaptureAccess() { _ = CGRequestScreenCaptureAccess() }
            if !screen && !AXIsProcessTrusted() {
                let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String:true]
                _ = AXIsProcessTrustedWithOptions(options as CFDictionary)
            }
        }
        return ["ok":true,"access":status]
    }
}