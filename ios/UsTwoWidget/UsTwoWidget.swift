import SwiftUI
import WidgetKit
import AppIntents

/**
 * UsTwo — Native iOS Home Screen & Lock Screen Widget (WidgetKit + SwiftUI).
 *
 * Supported families:
 * - Home Screen: .systemSmall, .systemMedium
 * - Lock Screen: .accessoryCircular, .accessoryRectangular, .accessoryInline
 *
 * Platform honesty notes:
 * - iOS Lock Screen widgets use monochrome accessory rendering and cannot show full-color drawings.
 * - Full freehand drawing remains inside the UsTwo app; tapping opens `ustwo://little-space`.
 * - Interactive Love You & Miss You buttons require iOS 17+ App Intents.
 * - Background timeline reloads are scheduled by WidgetKit and push hints are best-effort.
 */

struct UsTwoWidgetEntry: TimelineEntry {
    let date: Date
    let partnerName: String
    let activityText: String
    let lastInteraction: String
    let relationshipStatus: String
    let showPreviewOnLock: Bool
    let showNameOnLock: Bool
    let previewData: Data?
    let feedbackMessage: String?
}

struct UsTwoTimelineProvider: TimelineProvider {
    static let appGroup = "group.app.ustwo.private"

    func placeholder(in context: Context) -> UsTwoWidgetEntry {
        UsTwoWidgetEntry(
            date: Date(),
            partnerName: "Your partner",
            activityText: "Tap to draw together",
            lastInteraction: "Just now",
            relationshipStatus: "Paired",
            showPreviewOnLock: false,
            showNameOnLock: false,
            previewData: nil,
            feedbackMessage: nil
        )
    }

    func getSnapshot(in context: Context, completion: @escaping (UsTwoWidgetEntry) -> Void) {
        completion(loadEntry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<UsTwoWidgetEntry>) -> Void) {
        let entry = loadEntry()
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }

    private func loadEntry() -> UsTwoWidgetEntry {
        let defaults = UserDefaults(suiteName: Self.appGroup)
        let partnerName = defaults?.string(forKey: "partner_name") ?? "Your partner"
        let activityText = defaults?.string(forKey: "last_activity") ?? "Our Little Space"
        let lastInteraction = defaults?.string(forKey: "last_interaction") ?? "Today"
        let status = defaults?.string(forKey: "relationship_status") ?? "Private space"
        let showPreviewOnLock = defaults?.bool(forKey: "show_preview_on_lockscreen") ?? false
        let showNameOnLock = defaults?.bool(forKey: "show_partner_name_on_lockscreen") ?? false
        let feedbackUntil = defaults?.double(forKey: "quick_action_feedback_until") ?? 0
        let feedbackMessage = Date().timeIntervalSince1970 < feedbackUntil
            ? defaults?.string(forKey: "quick_action_feedback")
            : nil

        var previewData: Data? = nil
        if let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup) {
            let fileURL = container.appendingPathComponent("latest_little_space.png")
            previewData = try? Data(contentsOf: fileURL)
        }

        return UsTwoWidgetEntry(
            date: Date(),
            partnerName: partnerName,
            activityText: activityText,
            lastInteraction: lastInteraction,
            relationshipStatus: status,
            showPreviewOnLock: showPreviewOnLock,
            showNameOnLock: showNameOnLock,
            previewData: previewData,
            feedbackMessage: feedbackMessage
        )
    }
}

struct UsTwoWidgetEntryView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var colorScheme
    let entry: UsTwoWidgetEntry

    private var burgundy: Color { Color(red: 0.56, green: 0.18, blue: 0.29) }
    private var blush: Color { Color(red: 0.90, green: 0.63, blue: 0.70) }
    private var surface: LinearGradient {
        colorScheme == .dark
            ? LinearGradient(colors: [Color(red: 0.12, green: 0.06, blue: 0.09), Color(red: 0.20, green: 0.09, blue: 0.14)], startPoint: .topLeading, endPoint: .bottomTrailing)
            : LinearGradient(colors: [Color(red: 0.99, green: 0.96, blue: 0.95), Color(red: 0.96, green: 0.90, blue: 0.92)], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "heart.fill")
                    .font(.system(size: 18, weight: .semibold))
            }
            .widgetURL(URL(string: "ustwo://home"))

        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.showNameOnLock ? entry.partnerName : "UsTwo")
                    .font(.headline)
                    .widgetAccentable()
                Text(entry.showNameOnLock ? entry.activityText : "Private reminder waiting")
                    .font(.caption)
                    .lineLimit(2)
            }
            .widgetURL(URL(string: "ustwo://home"))

        case .accessoryInline:
            Label(
                entry.showNameOnLock ? "\(entry.partnerName) · \(entry.lastInteraction)" : "UsTwo · Open space",
                systemImage: "heart.fill"
            )
            .widgetURL(URL(string: "ustwo://home"))

        case .systemSmall:
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(entry.partnerName)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Spacer()
                    Image(systemName: "heart.fill")
                        .foregroundStyle(blush)
                }
                if let data = entry.previewData, let uiImage = UIImage(data: data) {
                    Image(uiImage: uiImage)
                        .resizable()
                        .aspectRatio(contentMode: .fill)
                        .frame(height: 54)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                } else {
                    Text(entry.feedbackMessage ?? entry.activityText)
                        .font(.caption)
                        .opacity(0.85)
                        .lineLimit(2)
                }
                Spacer()
                Text(entry.lastInteraction)
                    .font(.caption2)
                    .opacity(0.65)
            }
            .padding(14)
            .foregroundStyle(colorScheme == .dark ? Color.white : Color(red: 0.18, green: 0.09, blue: 0.13))
            .containerBackground(for: .widget) { surface }
            .widgetURL(URL(string: "ustwo://little-space"))

        default: // .systemMedium
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(entry.partnerName)
                            .font(.headline)
                            .lineLimit(1)
                        Text(entry.feedbackMessage ?? entry.activityText)
                            .font(.caption)
                            .foregroundStyle(colorScheme == .dark ? blush : burgundy)
                            .lineLimit(1)
                        Text("\(entry.relationshipStatus) · \(entry.lastInteraction)")
                            .font(.caption2)
                            .opacity(0.65)
                            .lineLimit(1)
                    }
                    Spacer()
                    if let data = entry.previewData, let uiImage = UIImage(data: data) {
                        Image(uiImage: uiImage)
                            .resizable()
                            .aspectRatio(contentMode: .fill)
                            .frame(width: 58, height: 58)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                    }
                }

                if #available(iOS 17.0, *) {
                    HStack(spacing: 8) {
                        Button(intent: LoveYouIntent()) {
                            Label("Love You", systemImage: "heart.fill")
                                .font(.caption.weight(.semibold))
                                .frame(maxWidth: .infinity, minHeight: 36)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(burgundy)

                        Button(intent: MissYouIntent()) {
                            Label("Miss You", systemImage: "sparkles")
                                .font(.caption.weight(.semibold))
                                .frame(maxWidth: .infinity, minHeight: 36)
                        }
                        .buttonStyle(.bordered)
                        .tint(blush)
                    }
                } else {
                    Text("Tap to send Love You or Miss You in UsTwo")
                        .font(.caption2)
                        .opacity(0.75)
                }
            }
            .padding(14)
            .foregroundStyle(colorScheme == .dark ? Color.white : Color(red: 0.18, green: 0.09, blue: 0.13))
            .containerBackground(for: .widget) { surface }
            .widgetURL(URL(string: "ustwo://little-space"))
        }
    }
}

@main
struct UsTwoWidgetBundle: WidgetBundle {
    var body: some Widget {
        UsTwoWidget()
    }
}

struct UsTwoWidget: Widget {
    let kind: String = "UsTwoWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: UsTwoTimelineProvider()) { entry in
            UsTwoWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("UsTwo")
        .description("See your partner's latest activity, drawing preview, and send Love You or Miss You.")
        .supportedFamilies([
            .systemSmall,
            .systemMedium,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline
        ])
    }
}
