import AppIntents
import Foundation
import UIKit
import WidgetKit

/**
 * Interactive iOS 17+ App Intents for Love You & Miss You widget quick actions.
 * Authenticates using the user's synced Firebase ID token stored inside the encrypted
 * App Group keychain/defaults, applies a 20s duplicate debounce, triggers light haptics,
 * and calls the `sendQuickAction` HTTPS callable endpoint.
 */
@available(iOS 17.0, *)
struct LoveYouIntent: AppIntent {
    static var title: LocalizedStringResource = "Send Love You"
    static var description = IntentDescription("Send a Love You reminder to your partner.")

    func perform() async throws -> some IntentResult {
        await QuickActionDispatcher.send(kind: "love_you")
        return .result()
    }
}

@available(iOS 17.0, *)
struct MissYouIntent: AppIntent {
    static var title: LocalizedStringResource = "Send Miss You"
    static var description = IntentDescription("Send a Miss You reminder to your partner.")

    func perform() async throws -> some IntentResult {
        await QuickActionDispatcher.send(kind: "miss_you")
        return .result()
    }
}

enum QuickActionDispatcher {
    static let appGroup = "group.app.ustwo.private"

    static func send(kind: String) async {
        let defaults = UserDefaults(suiteName: appGroup)
        let cooldownKey = "cooldown_\(kind)"
        let now = Date().timeIntervalSince1970

        if let nextAllowed = defaults?.double(forKey: cooldownKey), now < nextAllowed {
            defaults?.set("Sent a moment ago", forKey: "quick_action_feedback")
            defaults?.set(now + 4, forKey: "quick_action_feedback_until")
            WidgetCenter.shared.reloadTimelines(ofKind: "UsTwoWidget")
            return
        }

        defaults?.set(now + 20, forKey: cooldownKey)
        let label = kind == "love_you" ? "Love You sent ❤️" : "Miss You sent 🥺"
        defaults?.set(label, forKey: "quick_action_feedback")
        defaults?.set(now + 5, forKey: "quick_action_feedback_until")

        if defaults?.bool(forKey: "haptics_enabled") ?? true {
            await MainActor.run {
                let generator = UIImpactFeedbackGenerator(style: .soft)
                generator.impactOccurred()
            }
        }

        // Read endpoint & relationship context provisioned by the main app into the App Group.
        // Never embed APNs private keys, service accounts, or secrets inside the widget extension.
        if let endpoint = defaults?.string(forKey: "quick_action_endpoint"),
           let relationshipId = defaults?.string(forKey: "relationship_id"),
           let idToken = defaults?.string(forKey: "firebase_id_token"),
           let url = URL(string: endpoint) {
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer \(idToken)", forHTTPHeaderField: "Authorization")
            let body: [String: Any] = ["data": ["relationshipId": relationshipId, "kind": kind]]
            request.httpBody = try? JSONSerialization.data(withJSONObject: body)
            _ = try? await URLSession.shared.data(for: request)
        }

        WidgetCenter.shared.reloadTimelines(ofKind: "UsTwoWidget")
    }
}
