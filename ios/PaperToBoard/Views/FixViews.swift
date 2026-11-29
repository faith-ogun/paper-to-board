/* "Fix it for me" on the iPhone: the button under the safety check, and the "Fixed for you" card with
   the person's own drawing on the left and the fixed circuit on the right, drawn by the web's own
   schematic code (Diagram/diagram.js) in a small web view. The same words as the web app's fixNow and
   renderFixCard in src/main.ts. Plain code makes every change; no model takes part. */
import SwiftUI
import WebKit

// MARK: the button under the safety check

struct FixAllRow: View {
    var busy = false
    var note: String? = nil
    let action: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Rectangle().fill(.clear).frame(height: 1.5)
                .overlay(Line().stroke(Ink.line, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
            Button(action: action) {
                Label("Fix it for me", systemImage: "wrench.adjustable")
                    .font(.subheadline.weight(.heavy))
                    .foregroundStyle(Ink.greenInk)
                    .padding(.horizontal, 16).frame(height: 42)
                    .background(RoundedRectangle(cornerRadius: 10).fill(.white))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.green, lineWidth: 2))
            }
            .buttonStyle(.plain)
            .disabled(busy).opacity(busy ? 0.5 : 1)
            Text("Plain code makes the changes above and draws the fixed circuit beside yours. Your drawing stays as it is.")
                .font(.footnote).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
            if let note { Text(note).font(.footnote.weight(.semibold)).foregroundStyle(Ink.ink) }
        }
    }
}

private struct Line: Shape {
    func path(in r: CGRect) -> Path { Path { p in p.move(to: CGPoint(x: 0, y: r.midY)); p.addLine(to: CGPoint(x: r.maxX, y: r.midY)) } }
}

// MARK: the card

enum FixZoom: String, Identifiable { case drawing, diagram; var id: String { rawValue } }

struct FixCard: View {
    let fix: FixState
    let net: Netlist
    let verdict: NetVerdict
    let unfix: () -> Void
    @State private var zoom: FixZoom? = nil
    @State private var width: CGFloat = 340

    /// The panels' height: a landscape drawing (the usual sheet) needs little; a portrait photo more.
    private var panelHeight: CGFloat {
        let aspect = fix.drawing.map { $0.size.width / max(1, $0.size.height) } ?? 1.6
        return max(170, min(270, (width - 10) * 0.4 / aspect + 56))
    }

    private var after: String {
        switch verdict.level {
        case .go: return "The check passes now, so the board below is ready to build."
        case .warn: return "Nothing dangerous is left. The board below is ready; the safety check lists what is still worth checking."
        default: return "One problem is left that code cannot fix safely, so the board stays locked until you change your drawing."
        }
    }

    var body: some View {
        let left = verdict.findings.filter { $0.level != .go }
        let json = diagramInput(net, added: fix.res.added, changed: fix.res.changed)
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center, spacing: 10) {
                Image(systemName: "wrench.adjustable").font(.system(size: 13, weight: .heavy)).foregroundStyle(.white)
                    .frame(width: 26, height: 26).background(RoundedRectangle(cornerRadius: 7).fill(Ink.green))
                Text("Fixed for you").font(.headline.weight(.black)).lineLimit(1)
                Spacer(minLength: 6)
                Button("Back to my drawing", action: unfix)
                    .font(.footnote.weight(.bold)).buttonStyle(.bordered).tint(Ink.ink).lineLimit(1)
            }
            Text("Plain code made the changes the safety check asked for and drew the circuit again. " + after)
                .font(.subheadline).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
            GeometryReader { g in
                let w = g.size.width - 10
                HStack(spacing: 10) {
                    Button { zoom = .drawing } label: {
                        FixPanel(caption: "Your drawing", fixed: false) { DrawingPicture(image: fix.drawing) }
                    }
                    .buttonStyle(.plain).frame(width: w * 0.4)
                    .accessibilityLabel("Your drawing, tap to open it full screen")
                    Button { zoom = .diagram } label: {
                        FixPanel(caption: "Fixed, drawn by code", fixed: true) { DiagramWebView(json: json).allowsHitTesting(false) }
                    }
                    .buttonStyle(.plain).frame(width: w * 0.6)
                    .accessibilityLabel("The fixed circuit, drawn by code, tap to open it full screen")
                }
            }
            .frame(height: panelHeight)
            Text("Tap either picture to see it full screen.").font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(fix.res.changes.enumerated()), id: \.offset) { _, c in
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: "checkmark").font(.system(size: 11, weight: .black)).foregroundStyle(.white)
                            .frame(width: 24, height: 24).background(Circle().fill(Ink.green)).padding(.top, 1)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.text).font(.subheadline.weight(.bold)).foregroundStyle(Ink.ink)
                            Text("Fixes: " + c.why).font(.footnote).foregroundStyle(Ink.soft)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if left.contains(where: { $0.fix == nil && $0.level == .stop }) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Still yours to fix").font(.subheadline.weight(.heavy))
                    ForEach(Array(left.filter { $0.level == .stop }.enumerated()), id: \.offset) { _, x in Text(x.title).font(.subheadline) }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(RoundedRectangle(cornerRadius: 10).fill(Ink.redSoft))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .card(stroke: Ink.green)
        // The web's 3 px pale-green ring round the card.
        .background(RoundedRectangle(cornerRadius: 19).fill(Ink.greenSoft).padding(-3))
        .fullScreenCover(item: $zoom) { z in
            FixFullScreen(zoom: z, drawing: fix.drawing, json: json)
        }
        #if DEBUG
        .task {
            // Debug builds only: -PTBZoom drawing or diagram opens that panel full screen, for screenshots.
            if let z = UserDefaults.standard.string(forKey: "PTBZoom").flatMap(FixZoom.init(rawValue:)) {
                try? await Task.sleep(for: .milliseconds(900))
                zoom = z
            }
        }
        #endif
    }
}

/// A white rounded panel with its caption bar, as the web's .fix-cmp figure; the fixed one in green.
private struct FixPanel<Content: View>: View {
    let caption: String
    let fixed: Bool
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Text(caption).font(.caption.weight(.heavy)).foregroundStyle(fixed ? Ink.greenInk : Ink.soft)
                    .lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
                Image(systemName: "arrow.up.left.and.arrow.down.right").font(.system(size: 10, weight: .bold))
                    .foregroundStyle(fixed ? Ink.greenInk : Ink.soft)
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(fixed ? Ink.greenSoft : Ink.cream)
            Rectangle().fill(fixed ? Ink.green : Ink.line).frame(height: 1.5)
            content()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(6)
                .background(.white)
        }
        .background(.white)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(fixed ? Ink.green : Ink.line, lineWidth: 1.5))
        .contentShape(RoundedRectangle(cornerRadius: 12))
    }
}

private struct DrawingPicture: View {
    let image: UIImage?
    var body: some View {
        if let image {
            Image(uiImage: image).resizable().scaledToFit()
        } else {
            Text("Typed in by hand").font(.footnote).foregroundStyle(Ink.soft).multilineTextAlignment(.center)
        }
    }
}

// MARK: full screen

private struct FixFullScreen: View {
    let zoom: FixZoom
    let drawing: UIImage?
    let json: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                switch zoom {
                case .drawing:
                    if let drawing { ZoomableImage(image: drawing) } else { DrawingPicture(image: nil) }
                case .diagram:
                    DiagramWebView(json: json, zoomable: true)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.white.ignoresSafeArea())
            .safeAreaInset(edge: .bottom) {
                Text(zoom == .diagram ? "Added and changed parts are in green. Pinch to zoom." : "Pinch to zoom.")
                    .font(.footnote.weight(.semibold)).foregroundStyle(Ink.soft)
                    .frame(maxWidth: .infinity).padding(.vertical, 10).background(.white)
            }
            .navigationTitle(zoom == .diagram ? "Fixed, drawn by code" : "Your drawing")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Close") { dismiss() }.font(.body.weight(.bold)) }
            }
        }
        .tint(Ink.biro)
    }
}

/// A picture that can be pinched and panned.
private struct ZoomableImage: UIViewRepresentable {
    let image: UIImage

    func makeUIView(context: Context) -> UIScrollView {
        let s = UIScrollView()
        s.backgroundColor = .white
        s.minimumZoomScale = 1; s.maximumZoomScale = 6
        s.bouncesZoom = true; s.bounces = false
        s.showsHorizontalScrollIndicator = false; s.showsVerticalScrollIndicator = false
        s.delegate = context.coordinator
        let v = UIImageView(image: image)
        v.contentMode = .scaleAspectFit
        v.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(v)
        NSLayoutConstraint.activate([
            v.leadingAnchor.constraint(equalTo: s.contentLayoutGuide.leadingAnchor),
            v.trailingAnchor.constraint(equalTo: s.contentLayoutGuide.trailingAnchor),
            v.topAnchor.constraint(equalTo: s.contentLayoutGuide.topAnchor),
            v.bottomAnchor.constraint(equalTo: s.contentLayoutGuide.bottomAnchor),
            v.widthAnchor.constraint(equalTo: s.frameLayoutGuide.widthAnchor),
            v.heightAnchor.constraint(equalTo: s.frameLayoutGuide.heightAnchor),
        ])
        context.coordinator.view = v
        return s
    }
    func updateUIView(_ s: UIScrollView, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator: NSObject, UIScrollViewDelegate {
        weak var view: UIView?
        func viewForZooming(in scrollView: UIScrollView) -> UIView? { view }
    }
}

// MARK: the diagram, drawn by the web's own code

/// Loads Diagram/diagram.html and calls drawFixed(json) once it has loaded, so the fixed circuit is
/// laid out and drawn by exactly the code the web page uses (src/ui/schematic.ts).
struct DiagramWebView: View {
    let json: String
    var zoomable = false
    @State private var state: DiagramState = .drawing

    var body: some View {
        DiagramWeb(json: json, zoomable: zoomable) { state = $0 }
            .overlay {
                switch state {
                case .drawing: Text("Drawing the fixed circuit").font(.footnote).foregroundStyle(Ink.soft).allowsHitTesting(false)
                case .failed(let why):
                    Text("The diagram could not be drawn here (" + why + "). The changes are listed below, and the board uses them.")
                        .font(.footnote).foregroundStyle(Ink.soft).multilineTextAlignment(.center).padding(8)
                        .frame(maxWidth: .infinity, maxHeight: .infinity).background(.white)
                case .drawn: EmptyView()
                }
            }
    }
}

enum DiagramState: Equatable { case drawing, drawn, failed(String) }

private struct DiagramWeb: UIViewRepresentable {
    let json: String
    let zoomable: Bool
    let onState: (DiagramState) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onState: onState) }

    func makeUIView(context: Context) -> WKWebView {
        let w = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        w.isOpaque = true
        w.backgroundColor = .white
        w.scrollView.backgroundColor = .white
        w.scrollView.bounces = false
        w.scrollView.bouncesZoom = false
        w.scrollView.isScrollEnabled = zoomable
        w.scrollView.contentInsetAdjustmentBehavior = .never
        w.scrollView.showsHorizontalScrollIndicator = false
        w.scrollView.showsVerticalScrollIndicator = false
        w.navigationDelegate = context.coordinator
        let c = context.coordinator
        c.json = json; c.zoomable = zoomable
        if let url = Bundle.main.url(forResource: "diagram", withExtension: "html", subdirectory: "Diagram") {
            w.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            onStateLater(c, .failed("the diagram files are missing"))
        }
        return w
    }

    func updateUIView(_ w: WKWebView, context: Context) {
        let c = context.coordinator
        c.onState = onState
        if c.json != json { c.json = json; if c.loaded { c.draw(w) } }
    }

    private func onStateLater(_ c: Coordinator, _ s: DiagramState) { Task { @MainActor in c.onState(s) } }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate {
        var json = ""
        var zoomable = false
        var loaded = false
        var onState: (DiagramState) -> Void
        init(onState: @escaping (DiagramState) -> Void) { self.onState = onState }

        func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) {
            loaded = true
            if zoomable {
                // diagram.html stops pinch zoom for the small panel; full screen allows it.
                w.evaluateJavaScript("document.querySelector('meta[name=viewport]').setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=6')")
            }
            draw(w)
        }

        func webView(_ w: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { onState(.failed(error.localizedDescription)) }
        func webView(_ w: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { onState(.failed(error.localizedDescription)) }

        func draw(_ w: WKWebView) {
            onState(.drawing)
            let sent = json
            w.callAsyncJavaScript("return await drawFixed(j)", arguments: ["j": sent], in: nil, in: .page) { [weak self] result in
                guard let self, sent == self.json else { return }
                switch result {
                case .success: self.onState(.drawn)
                case .failure(let e): self.onState(.failed(e.localizedDescription))
                }
            }
        }
    }
}
