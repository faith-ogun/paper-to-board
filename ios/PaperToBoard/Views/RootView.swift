/* The one screen, top to bottom in the order you work: the drawing, what was read, the safety check,
   the board with its steps, the parts. The same order and words as the web app. */
import SwiftUI
import PhotosUI

struct RootView: View {
    @StateObject private var model = BoardModel()
    @State private var showHow = false

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroller in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        hero
                        Picker("How to give the drawing", selection: $model.mode) {
                            ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        if model.mode == .draw { SketchCard(model: model) } else { PhotoCard(model: model) }
                        // Fix it for me: the drawing beside the fixed circuit, at the top of the results.
                        if let fix = model.fix, let net = model.net, let v = model.netVerdict {
                            FixCard(fix: fix, net: net, verdict: v) { model.unfix() }.id("fix")
                        }
                        ReadCard(model: model).id("read")
                        // Any circuit beyond one plain loop has its own check, board and steps.
                        if let net = model.net, let v = model.netVerdict, let plan = model.netPlan {
                            NetVerdictCard(v: v, live: model.liveLabel(v.level), flip: { model.flip($0) },
                                           offerFix: model.fix == nil, fixBusy: model.reading, fixNote: model.fixNote, fixAll: { model.fixNow() }).id("check")
                            NetBuildCard(model: model, net: net, plan: plan, level: v.level).id("board")
                            // A new identity after the bin, so the parts ticks start again.
                            PartsCard(rows: netPartsList(net)).id(model.fresh)
                        } else {
                            VerdictCard(model: model).id("check")
                            BuildCard(model: model).id("board")
                            PartsCard(rows: partsList(model.circuit)).id(model.fresh)
                        }
                        Button { showHow = true } label: {
                            Label("How the work is split between this iPhone and the cloud", systemImage: "cpu")
                                .font(.subheadline.weight(.semibold))
                        }
                        .padding(.top, 4)
                    }
                    .padding(16)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: model.fixedCount) { _, _ in
                    withAnimation(.easeOut(duration: 0.35)) { scroller.scrollTo("fix", anchor: .top) }
                }
                .onChange(of: model.unfixedCount) { _, _ in
                    withAnimation(.easeOut(duration: 0.35)) { scroller.scrollTo("read", anchor: .top) }
                }
                #if DEBUG
                .task {
                    // Debug builds only: a saved cloud answer, without a cloud call, for screenshots.
                    guard model.loadFixtureIfAsked(), let target = UserDefaults.standard.string(forKey: "PTBScroll") else { return }
                    try? await Task.sleep(for: .milliseconds(300))
                    scroller.scrollTo(target, anchor: .top)
                }
                #endif
            }
            .background(Ink.paper.ignoresSafeArea())
            .toolbar {
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 8) { BrandMark(size: 26); Text("Paper to Board").font(.headline.weight(.black)) }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $showHow) { HowView() }
        }
        .tint(Ink.biro)
        .preferredColorScheme(.light)
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 8) {
            (Text("Draw a circuit.\n").foregroundStyle(Ink.ink) + Text("Watch the board build itself.").foregroundStyle(Ink.biro))
                .font(.system(size: 32, weight: .black)).tracking(-0.8)
            EngineLine(state: model.deviceState, failed: model.deviceFailed)
        }
    }
}

struct EngineLine: View {
    let state: DeviceModelState
    var failed = false
    var body: some View {
        let ready = state.isReady && !failed
        HStack(spacing: 8) {
            Circle().fill(ready ? Ink.biro : Ink.cloud).frame(width: 9, height: 9)
            Text(ready ? "On-device model ready: your sketch is read on this iPhone" : {
                if failed { return "Apple's model on this iPhone could not run: the cloud reads drawings when you ask" }
                if case .unavailable(let why) = state { return why + ": the cloud reads drawings" }
                return "The on-device model cannot see pictures here: the cloud reads drawings"
            }())
            .font(.footnote.weight(.semibold)).foregroundStyle(Ink.soft)
        }
    }
}

// MARK: the paper

struct SketchCard: View {
    @ObservedObject var model: BoardModel
    @State private var pendingPoint: CGPoint? = nil
    @State private var labelText = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                toolButton("Pen", "pencil.tip", .pen)
                toolButton("Label", "textformat", .label)
                toolButton("Rubber", "eraser", .eraser)
                Spacer()
                iconButton("arrow.uturn.backward", "Undo") { model.undo() }
                iconButton("trash", "Clear the paper") { model.clear() }
            }
            ZStack {
                RuledPaper()
                SketchCanvas(drawing: $model.drawing, revision: model.drawingRevision, tool: model.tool) { model.strokesChanged() }
                ForEach(model.labels) { l in
                    Text(l.text).font(.custom("Noteworthy-Bold", size: BoardModel.labelPointSize)).foregroundStyle(Ink.biro)
                        .fixedSize().position(l.point).allowsHitTesting(false)
                }
                if model.tool == .label {
                    Color.clear.contentShape(Rectangle())
                        .onTapGesture(coordinateSpace: .local) { p in pendingPoint = p; labelText = "" }
                }
                if model.reading {
                    VStack { LinearGradient(colors: [.clear, Ink.biro, .clear], startPoint: .leading, endPoint: .trailing).frame(height: 4); Spacer() }
                }
            }
            .aspectRatio(1000 / 640, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Ink.line, lineWidth: 1.5))
            .background(GeometryReader { g in Color.clear.onAppear { model.canvasSize = g.size }.onChange(of: g.size) { _, s in model.canvasSize = s } })
            HStack(alignment: .top, spacing: 8) {
                Circle().fill(model.reading ? Ink.biro : (model.source?.source == .cloud ? Ink.cloud : Ink.biro)).frame(width: 9, height: 9).padding(.top, 5)
                Text(model.strip).font(.footnote.weight(.semibold)).foregroundStyle(Ink.soft)
            }
            HStack(spacing: 6) {
                chip("\(model.tally.device) on this iPhone")
                chip("\(model.tally.cloud) in the cloud")
                if model.tally.last > 0 { chip("last " + num(model.tally.last, 1) + " s") }
                Spacer(minLength: 0)
            }
            if !model.blank {
                Button { Task { await model.readInCloud() } } label: {
                    Label("Read it in the cloud", systemImage: "cloud")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity).frame(height: 40)
                        .foregroundStyle(Ink.cloud)
                        .background(RoundedRectangle(cornerRadius: 10).fill(.white))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.cloud.opacity(0.5), lineWidth: 1.5))
                }
                .buttonStyle(.plain).disabled(model.reading).opacity(model.reading ? 0.5 : 1)
            }
        }
        .card()
        .alert("Write a label", isPresented: Binding(get: { pendingPoint != nil }, set: { if !$0 { pendingPoint = nil } })) {
            TextField("390, 9V or red LED", text: $labelText)
            Button("Add") { if let p = pendingPoint { model.addLabel(labelText, at: p) }; pendingPoint = nil }
            Button("Cancel", role: .cancel) { pendingPoint = nil }
        } message: { Text("It goes on the paper where you tapped, in handwriting the model can read.") }
    }

    private func toolButton(_ title: String, _ icon: String, _ t: SketchTool) -> some View {
        let on = model.tool == t
        return Button { model.tool = t } label: {
            Image(systemName: icon).font(.body.weight(.semibold))
                .frame(width: 44, height: 36)
                .foregroundStyle(on ? .white : Ink.ink)
                .background(RoundedRectangle(cornerRadius: 10).fill(on ? Ink.ink : .white))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Ink.ink : Ink.line, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func iconButton(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(Ink.ink)
                .frame(width: 40, height: 36)
                .background(RoundedRectangle(cornerRadius: 10).fill(.white))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func chip(_ s: String) -> some View {
        Text(s).font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(Ink.soft)
            .lineLimit(1).fixedSize()
            .padding(.horizontal, 9).padding(.vertical, 3)
            .overlay(Capsule().stroke(Ink.line, lineWidth: 1.5))
    }
}

// MARK: photos

struct PhotoCard: View {
    @ObservedObject var model: BoardModel
    @State private var item: PhotosPickerItem? = nil
    @State private var showCamera = false
    private let examples = [("biro", "Biro sketch"), ("whiteboard", "Whiteboard"), ("textbook", "Textbook figure"), ("screen", "Forum screenshot")]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button { showCamera = true } label: { Label("Take a photo", systemImage: "camera") }.buttonStyle(.borderedProminent)
                }
                PhotosPicker(selection: $item, matching: .images) { Label("Choose a photo", systemImage: "photo").lineLimit(1).minimumScaleFactor(0.7) }.buttonStyle(.bordered)
            }
            Text("A photo is read whole by Gemini in the cloud. With no connection, the phone's model reads it.")
                .font(.footnote).foregroundStyle(Ink.soft)
            Text("Or try one of these drawings:").font(.footnote.weight(.semibold)).foregroundStyle(Ink.soft)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(examples, id: \.0) { ex in
                        Button { Task { await model.readExample(ex.0) } } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                if let url = Bundle.main.url(forResource: ex.0, withExtension: "png"), let ui = UIImage(contentsOfFile: url.path) {
                                    Image(uiImage: ui).resizable().scaledToFit().frame(width: 132).clipShape(RoundedRectangle(cornerRadius: 8))
                                }
                                Text(ex.1).font(.caption.weight(.bold)).foregroundStyle(Ink.ink)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            // While Fix it for me shows this photo beside the fixed circuit, it moves there (as the web hides its sheet).
            if let photo = model.photo, model.fix?.drawing !== photo {
                Image(uiImage: photo).resizable().scaledToFit().frame(maxHeight: 260)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(alignment: .top) { if model.reading { LinearGradient(colors: [.clear, Ink.biro, .clear], startPoint: .leading, endPoint: .trailing).frame(height: 4) } }
            }
            if model.reading { ProgressView("Reading the drawing").font(.footnote) }
            if model.photo != nil && !model.reading {
                Button { Task { await model.readInCloud() } } label: {
                    Label("Read it in the cloud", systemImage: "cloud").font(.subheadline.weight(.bold))
                }
                .buttonStyle(.bordered).tint(Ink.cloud)
            }
            if let h = model.handoff { Text(h).font(.footnote).padding(10).background(RoundedRectangle(cornerRadius: 10).fill(Ink.biroSoft)) }
        }
        .card()
        .onChange(of: item) { _, newItem in
            guard let newItem else { return }
            Task {
                if let data = try? await newItem.loadTransferable(type: Data.self), let ui = UIImage(data: data) { await model.readPhoto(ui) }
            }
        }
        .sheet(isPresented: $showCamera) { CameraPicker { ui in Task { await model.readPhoto(ui) } }.ignoresSafeArea() }
    }
}

struct CameraPicker: UIViewControllerRepresentable {
    var onPhoto: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let p = UIImagePickerController(); p.sourceType = .camera; p.delegate = context.coordinator; return p
    }
    func updateUIViewController(_ vc: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ p: CameraPicker) { parent = p }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let ui = info[.originalImage] as? UIImage { parent.onPhoto(ui) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

// MARK: what was read

struct ReadCard: View {
    @ObservedObject var model: BoardModel
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack { SectionTitle(n: 2, title: "What I read"); Spacer() }
            sourceLine
            if let net = model.net {
                NetReadContent(model: model, net: net)
            } else {
                FlowLayout(spacing: 6) {
                    chipText("+ " + fmtV(model.circuit.volts), dark: true)
                    ForEach(Array(model.circuit.chain.enumerated()), id: \.offset) { _, p in
                        Text("→").foregroundStyle(Ink.soft).font(.footnote.weight(.black))
                        partChip(p)
                    }
                    Text("→").foregroundStyle(Ink.soft).font(.footnote.weight(.black))
                    chipText("− back", dark: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private var sourceLine: some View {
        let s = model.source
        let text: String = {
            guard let s else { return "Nothing read yet" }
            let byCode = s.fixed ? " · fixed by code" : ""
            if s.saved { return "A saved answer from Gemini in the cloud (\(s.model)), loaded for testing" + (s.edited ? " · fixed by you" : "") + byCode }
            let base = s.source == .device ? "Read on this iPhone by Apple's on-device model in " + num(s.seconds, 1) + " s" : "Read by Gemini in the cloud (\(s.model)) in " + num(s.seconds, 1) + " s"
            return base + (s.edited ? " · fixed by you" : "") + byCode
        }()
        return HStack(spacing: 7) {
            Circle().fill(s == nil ? Ink.line : (s!.source == .device ? Ink.biro : Ink.cloud)).frame(width: 9, height: 9)
            Text(text).font(.footnote.weight(.semibold)).foregroundStyle(Ink.soft)
        }
    }

    private func chipText(_ s: String, dark: Bool) -> some View {
        Text(s).font(.subheadline.weight(.bold)).foregroundStyle(dark ? .white : Ink.ink)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(Capsule().fill(dark ? Ink.ink : .white))
            .overlay(Capsule().stroke(dark ? Ink.ink : Ink.line, lineWidth: 1.5))
    }

    @ViewBuilder private func partChip(_ p: Part) -> some View {
        switch p {
        case .resistor(let o, let chosen):
            HStack(spacing: 6) {
                HStack(spacing: 2) { ForEach(Array((bands(o) ?? []).enumerated()), id: \.offset) { _, b in Rectangle().fill(Color(hex: bandHex[b] ?? 0)).frame(width: 3) } }
                    .padding(.horizontal, 4).frame(height: 10).background(Capsule().fill(Color(hex: 0xE7D3A6)))
                Text(fmtOhms(o)).font(.subheadline.weight(.bold))
                // No value was written, so the code chose this one.
                if chosen { ChosenTag() }
            }
            .padding(.horizontal, 11).padding(.vertical, 6).background(Capsule().fill(.white)).overlay(Capsule().stroke(Ink.line, lineWidth: 1.5))
        case .led(let c, let f):
            HStack(spacing: 6) {
                Circle().fill(Color(hex: ledHex[c] ?? 0xFF3B30)).frame(width: 12, height: 12).overlay(Circle().stroke(.black.opacity(0.3)))
                Text(capitalised(c.rawValue) + " LED").font(.subheadline.weight(.bold))
                Text(f ? "▶ forward" : "◀ backwards").font(.caption.weight(.bold)).foregroundStyle(f ? Ink.soft : Ink.redInk)
            }
            .padding(.horizontal, 11).padding(.vertical, 6).background(Capsule().fill(f ? .white : Ink.redSoft)).overlay(Capsule().stroke(f ? Ink.line : Ink.red, lineWidth: 1.5))
        case .button:
            chipText("Push button", dark: false)
        }
    }
}

/// The small tag on a resistor whose value the code chose because none was written.
struct ChosenTag: View {
    var body: some View {
        Text("chosen").font(.caption2.weight(.bold)).foregroundStyle(Ink.amberInk)
            .padding(.horizontal, 7).padding(.vertical, 2)
            .background(Capsule().fill(Ink.amberSoft))
    }
}

/// Under the verdict while you draw: this is the live read, and the cloud gives the final verdict.
struct LiveNote: View {
    let text: String
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Circle().fill(Ink.biro).frame(width: 8, height: 8).padding(.top, 5)
            Text(text).font(.footnote.weight(.bold)).foregroundStyle(Ink.biro).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Ink.biroSoft))
    }
}

struct SectionTitle: View {
    let n: Int
    let title: String
    var body: some View {
        HStack(spacing: 10) {
            Text("\(n)").font(.footnote.weight(.black)).foregroundStyle(.white).frame(width: 26, height: 26).background(RoundedRectangle(cornerRadius: 7).fill(Ink.biro))
            Text(title).font(.headline.weight(.black))
        }
    }
}

// MARK: the safety check

struct VerdictCard: View {
    @ObservedObject var model: BoardModel
    private var colours: (fill: Color, stroke: Color, word: Color) {
        switch model.verdict.level {
        case .go: return (Ink.greenSoft, Ink.green, Ink.greenInk)
        case .stop: return (Ink.redSoft, Ink.red, Ink.redInk)
        case .warn: return (Ink.amberSoft, Ink.amber, Ink.amberInk)
        case .wait: return (.white, Ink.line, Ink.soft)
        }
    }
    var body: some View {
        let v = model.verdict
        let waitingOnPaper = v.level == .wait && model.mode == .draw && model.circuit.chain.isEmpty
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(n: 3, title: "Safety check")
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(v.shownWord).font(.system(size: 36, weight: .black)).foregroundStyle(colours.word)
                Text(waitingOnPaper ? "Waiting for your drawing" : v.title).font(.headline.weight(.black))
            }
            if let live = model.liveLabel(v.level) { LiveNote(text: live) }
            Text(waitingOnPaper ? "Draw the battery (two plates, the longer one is +), then the parts along the loop: a zigzag for a resistor, a triangle with a bar for an LED. Write values beside them with the Label tool." : v.detail)
                .font(.subheadline)
            ForEach(v.notes, id: \.self) { Text($0).font(.subheadline) }
            if !v.nums.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                    ForEach(v.nums, id: \.0) { n in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(n.1).font(.title3.weight(.black).monospacedDigit())
                            Text(n.0).font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).padding(10)
                        .background(RoundedRectangle(cornerRadius: 10).fill(.white)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1.5))
                    }
                }
            }
            if !v.maths.isEmpty {
                VStack(alignment: .leading, spacing: 2) { ForEach(v.maths, id: \.self) { Text($0).font(.footnote.monospaced()) } }
                    .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 10).fill(.white)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1.5))
            }
            if let fix = v.fix { Button(fix.label) { model.applyFix() }.buttonStyle(.borderedProminent).font(.subheadline.weight(.bold)) }
            if v.level != .wait {
                Text("Checked with Ohm's law by plain code. The AI only reads the drawing; it never decides whether a circuit is safe.")
                    .font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(fill: colours.fill, stroke: colours.stroke)
        .animation(.easeOut(duration: 0.25), value: v.level)
    }
}

// MARK: the board

struct BuildCard: View {
    @ObservedObject var model: BoardModel
    var body: some View {
        let items = model.plan.items, locked = model.locked
        VStack(alignment: .leading, spacing: 12) {
            HStack { SectionTitle(n: 4, title: "Build it"); Spacer(); Toggle("Finished board", isOn: $model.showAll).font(.caption.weight(.semibold)).fixedSize() }
            ZStack {
                BoardView(plan: model.plan, circuit: model.circuit, step: model.step, showAll: model.showAll, locked: locked)
                if locked {
                    VStack(spacing: 4) {
                        Text(model.verdict.level == .wait ? (model.mode == .draw ? "Draw the circuit first" : "Add the parts first") : "Fix the drawing first").font(.headline.weight(.black))
                        Text("Nothing goes on the board until the check passes.").font(.caption).foregroundStyle(Ink.soft)
                    }
                }
            }
            .background(RoundedRectangle(cornerRadius: 12).fill(Ink.cream))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            Text(locked ? "Not yet" : "Step \(model.step + 1) of \(items.count)")
                .font(.caption.weight(.bold)).foregroundStyle(.white).padding(.horizontal, 10).padding(.vertical, 3).background(Capsule().fill(Ink.biro))
            Group {
                if locked {
                    Text(model.verdict.level == .wait ? "Draw the circuit on the paper. The steps appear here as the model reads it." : "The safety check found a problem with the drawing. Fix it above and the steps appear here.")
                } else if let md = try? AttributedString(markdown: stepText(items[model.step], model.circuit)) {
                    Text(md)
                }
            }
            .font(.body)
            .frame(minHeight: 72, alignment: .topLeading)
            HStack(spacing: 10) {
                Button("Back") { model.go(model.step - 1) }.buttonStyle(.bordered).disabled(locked || model.step == 0)
                Button(model.step >= items.count - 2 && !locked ? "Last step" : "Next step") { model.go(model.step + 1) }
                    .buttonStyle(.borderedProminent).disabled(locked || model.step >= items.count - 1)
            }
        }
        .card()
    }
}

struct PartsCard: View {
    let rows: [String]
    @State private var ticked = Set<Int>()
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(n: 5, title: "Parts you need")
            ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                Button { if ticked.contains(i) { ticked.remove(i) } else { ticked.insert(i) } } label: {
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: ticked.contains(i) ? "checkmark.square.fill" : "square").foregroundStyle(ticked.contains(i) ? Ink.biro : Ink.soft)
                        Text(r).foregroundStyle(Ink.ink).multilineTextAlignment(.leading)
                    }
                }
                .buttonStyle(.plain)
            }
            Text(ticked.count == rows.count ? "You have everything. Start at step 1." : "Tick what you have: \(ticked.count) of \(rows.count).")
                .font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .onChange(of: rows) { _, _ in ticked = [] }
    }
}
