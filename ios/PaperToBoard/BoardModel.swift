/* The screen's state and the live loop, the iPhone counterpart of src/main.ts and src/live.ts.
   Draw, pause for 0.9 s, and the sketch is read on the phone; one read at a time; a stroke made
   during a read causes exactly one more read 0.4 s after it ends; a read of a sketch that changed
   meanwhile is counted but not applied. Reads start on their own only when the phone's model is
   ready, because only then are they free and private enough to repeat.

   The screen holds either the one-loop circuit (the chain) or, for anything more, the whole circuit
   as a netlist with its own check, layout and steps, as src/main.ts does with setCircuit and setNet. */
import SwiftUI
import PencilKit
import UIKit

enum Mode: String, CaseIterable, Identifiable { case draw = "Draw it here", photo = "Photograph it"; var id: String { rawValue } }
enum SketchTool { case pen, label, eraser }

struct SketchLabel: Identifiable, Equatable { let id = UUID(); var text: String; var point: CGPoint }

struct SourceInfo {
    let source: ReadSource
    let model: String
    let seconds: Double
    var edited = false
    var escalated = false
    /// A saved cloud answer loaded for testing (Debug builds only), not a read made just now.
    var saved = false
    /// A read of the sketch on the paper (the live loop, the cloud check or the cloud button), not of a photo.
    var live = false
    /// Fix it for me changed the reading.
    var fixed = false
}

/// Fix it for me: the reading as it was, what plain code changed, and the person's own drawing for the
/// left of the comparison.
struct FixState {
    let orig: Netlist
    let src: SourceInfo?
    let res: Fixed
    let drawing: UIImage?
}

struct Tally { var device = 0; var cloud = 0; var last: Double = 0 }

@MainActor
final class BoardModel: ObservableObject {
    @Published private(set) var circuit = Circuit.empty
    @Published private(set) var verdict = check(.empty)
    @Published private(set) var plan = place(.empty)
    /// Any circuit beyond one plain loop, with its check, layout and steps; nil on the one-loop path.
    @Published private(set) var net: Netlist? = nil
    @Published private(set) var netVerdict: NetVerdict? = nil
    @Published private(set) var netPlan: NetPlan? = nil
    @Published private(set) var netStepTexts: [String] = []
    /// The part being edited on the netlist path.
    @Published var selectedPart: Int? = nil
    @Published var step = 0
    @Published var showAll = false
    @Published var mode: Mode = .draw { didSet { if oldValue != mode { modeChanged() } } }
    @Published var tool: SketchTool = .pen
    @Published var drawing = PKDrawing()
    @Published private(set) var drawingRevision = 0
    @Published private(set) var labels: [SketchLabel] = []
    @Published private(set) var source: SourceInfo? = nil
    @Published private(set) var strip = ""
    @Published private(set) var reading = false
    @Published private(set) var tally = Tally()
    @Published private(set) var deviceState = HybridReader.deviceState()
    @Published private(set) var photo: UIImage? = nil
    @Published private(set) var handoff: String? = nil
    /// Goes up each time the bin starts the page again, so views with their own state (the parts
    /// ticks) start again too.
    @Published private(set) var fresh = 0
    /// Fix it for me, while the screen shows the fixed circuit; nil otherwise.
    @Published private(set) var fix: FixState? = nil
    /// Said under the button when Fix it for me found nothing it could change.
    @Published private(set) var fixNote: String? = nil
    /// Go up when the fix is made or undone, so the screen scrolls to the fixed card or back to the reading.
    @Published private(set) var fixedCount = 0
    @Published private(set) var unfixedCount = 0

    var canvasSize: CGSize = .zero
    private var actions: [Bool] = []   // true for a label, false for a stroke, in the order made
    private var strokeCount = 0
    private var version = 0, taken = -1
    private var debounce: Task<Void, Never>? = nil
    /// The cloud check of a finished sketch, waiting for the pen to rest.
    private var checkTask: Task<Void, Never>? = nil
    private var checkedAt: ContinuousClock.Instant? = nil
    /// The check waits this long after a read on the phone, and runs at most once in this many seconds.
    private static let checkQuiet = 3.0, checkGap = 15.0
    @Published private(set) var deviceFailed = false
    let reader = HybridReader()

    var autoRead: Bool { mode == .draw && deviceState.isReady && !deviceFailed }
    var blank: Bool { drawing.strokes.isEmpty && labels.isEmpty }
    var level: Level { netVerdict?.level ?? verdict.level }
    var locked: Bool { level == .stop || level == .wait }
    /// How many steps there are: the board's items, and on the netlist path one last check.
    var stepCount: Int { net != nil ? netStepTexts.count : plan.items.count }

    init() { _ = NetworkWatch.shared; idleStrip() }

    // MARK: the circuit

    private func setCircuit(_ c: Circuit, source s: SourceInfo?, keepStep: Bool = false) {
        if s?.fixed != true { dropFix() }
        var c = c
        chooseLoopValue(&c)
        net = nil; netVerdict = nil; netPlan = nil; netStepTexts = []; selectedPart = nil
        circuit = c; verdict = check(c); plan = place(c)
        if !keepStep { step = 0 }
        step = min(step, max(0, plan.items.count - 1))
        source = s
    }

    /// Any circuit: the netlist path.
    private func setNet(_ n: Netlist, source s: SourceInfo?, keepStep: Bool = false) {
        if s?.fixed != true { dropFix() }
        fixNote = nil
        var n = n
        chooseNetValues(&n)
        let v = analyse(n), p = placeNet(n)
        net = n; netVerdict = v; netPlan = p; netStepTexts = netPlanSteps(n, p); selectedPart = nil
        if !keepStep { step = 0 }
        step = min(step, max(0, netStepTexts.count - 1))
        source = s
    }

    /// An edit by hand on the netlist path: the check, the board and the steps follow it, and the part
    /// being edited stays open.
    private func netEdited(_ n: Netlist, keepSelection: Bool = true) {
        let keep = selectedPart
        var s = source; s?.edited = true
        setNet(n, source: s, keepStep: true)
        if keepSelection { selectedPart = keep }
    }

    func setResistor(_ i: Int, _ text: String) {
        guard var n = net, n.parts.indices.contains(i), n.parts[i].kind == .resistor else { return }
        let v = parseOhms(text)
        guard v > 0, !(abs(v - (n.parts[i].ohms ?? 0)) < 1e-9) else { return }
        n.parts[i].ohms = v; n.parts[i].value = shortOhms(v); n.parts[i].chosen = false
        netEdited(n)
    }

    func setColour(_ i: Int, _ c: LedColour) {
        guard var n = net, n.parts.indices.contains(i), n.parts[i].colour != c else { return }
        n.parts[i].colour = c
        netEdited(n)
    }

    func setBatteryVolts(_ i: Int, _ v: Double) {
        guard var n = net, n.parts.indices.contains(i), v > 0 && v <= 48, v != n.parts[i].volts else { return }
        n.parts[i].volts = v; n.volts = v
        netEdited(n)
    }

    func removePart(_ i: Int) {
        guard var n = net, n.parts.indices.contains(i) else { return }
        let id = n.parts[i].id
        n.parts.remove(at: i)
        n.nets = n.nets.map { $0.filter { !$0.hasPrefix(id + ".") } }.filter { !$0.isEmpty }
        selectedPart = nil
        netEdited(n, keepSelection: false)
    }

    /// "Turn it round" on the whole-circuit check: the part's two legs swap wires and the check runs again.
    func flip(_ id: String) {
        guard let n = net else { return }
        netEdited(turnRound(n, id), keepSelection: false)
    }

    /// While you draw, a verdict comes from the live read on this iPhone; when the pen rests, Gemini in
    /// the cloud checks the finished drawing and its verdict is the final one. Say so, so a change from
    /// the live verdict to the final one reads as the plan it is. Nil when there is nothing to say.
    func liveLabel(_ level: Level) -> String? {
        let live = mode == .draw && source?.source == .device && source?.live == true && NetworkWatch.shared.online && level != .wait
        return live ? "Live read on this iPhone while you draw. When you stop, Gemini in the cloud checks the finished drawing and gives the final verdict." : nil
    }

    func applyFix() {
        guard let fix = verdict.fix else { return }
        var c = circuit
        fix.apply(&c)
        var s = source; s?.edited = true
        setCircuit(c, source: s, keepStep: true)
    }

    // MARK: Fix it for me

    /// Applies every fix plain code can make (Fix.swift), and shows the drawing beside the fixed circuit.
    /// No model takes part. The board and steps then use the fixed circuit.
    func fixNow() {
        guard let n = net, fix == nil, !reading else { return }
        let res = fixAll(n)
        guard !res.changes.isEmpty else { fixNote = "Nothing here that code can fix on its own."; return }
        // The cloud check waiting for the pen to rest would read the drawing again and put the old
        // circuit back; the person has asked for the fixed one, so it does not run.
        checkTask?.cancel()
        fix = FixState(orig: n, src: source, res: res, drawing: ownDrawing())
        showAll = false
        var s = source; s?.fixed = true
        setNet(res.net, source: s)
        fixedCount += 1
    }

    /// "Back to my drawing": the reading as it was, and its verdict.
    func unfix() {
        guard let f = fix else { return }
        dropFix()
        setNet(f.orig, source: f.src)
        unfixedCount += 1
    }

    private func dropFix() { if fix != nil { fix = nil } }

    /// The person's own drawing: the sketch on the paper, or the photo.
    private func ownDrawing() -> UIImage? {
        if mode == .draw && !blank { return exportSketch(ruled: false).map { UIImage(cgImage: $0) } }
        return photo
    }

    func go(_ i: Int) { step = max(0, min(stepCount - 1, i)) }

    // MARK: the paper

    func strokesChanged() {
        let n = drawing.strokes.count
        if n > strokeCount { actions.append(false) }
        else if n < strokeCount, let k = actions.lastIndex(of: false) { actions.remove(at: k) }
        strokeCount = n
        changed()
    }

    func addLabel(_ text: String, at p: CGPoint) {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        labels.append(SketchLabel(text: t, point: p)); actions.append(true)
        changed()
    }

    func undo() {
        guard let last = actions.popLast() else { return }
        if last { labels.removeLast() }
        else if !drawing.strokes.isEmpty { drawing.strokes.removeLast(); strokeCount = drawing.strokes.count; drawingRevision += 1 }
        changed()
    }

    /// The bin: start again from scratch. The paper, the reading, the check, the board (and its Finished
    /// board toggle), the steps, the parts ticks, the read counts and any cloud check waiting to run all go
    /// back to how the app first opens. A read still on its way is dropped when it arrives (apply).
    func clear() {
        checkTask?.cancel(); debounce?.cancel()
        showAll = false
        tally = Tally()
        handoff = nil
        fresh += 1
        drawing = PKDrawing(); labels = []; actions = []; strokeCount = 0; drawingRevision += 1
        changed()
    }

    private func changed() {
        version += 1
        checkTask?.cancel()
        if blank {
            debounce?.cancel()
            taken = version
            setCircuit(.empty, source: nil)
            idleStrip()
            return
        }
        if autoRead { if !reading { strip = "Reads when you pause"; schedule(0.9) } }
        else { strip = deviceState.isReady ? "Press Read it in the cloud to have Gemini read this sketch." : "Press Read it in the cloud when you want this sketch read. Without the phone's model every read is a cloud call, so the app waits for you." }
    }

    private func schedule(_ seconds: Double) {
        debounce?.cancel()
        debounce = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            await self?.readSketchIfNeeded()
        }
    }

    private func readSketchIfNeeded() async {
        // On ruled paper when there is no on-device model, since the read then goes to the cloud (exportSketch says why).
        guard autoRead, !reading, version != taken, !blank, let image = exportSketch(ruled: !deviceState.isReady) else { return }
        let v = version; taken = v
        reading = true; strip = "Reading your sketch on this iPhone"
        do {
            let r = try await reader.read(image, where: .auto)
            reading = false
            if r.note != nil { deviceFailed = true }
            apply(r, version: v, live: true)
            if r.source == .device && v == version { scheduleCloudCheck(version: v) }
        } catch {
            reading = false
            strip = "The model stopped: \(error.localizedDescription) It tries again after your next stroke."
        }
        if version != taken && autoRead { schedule(0.4) }
    }

    /// The cloud check of a finished sketch: once the pen has rested, Gemini 3.8 Flash reads the whole
    /// drawing and, when it reads it differently, its reading is shown. At most one every 15 s, so the
    /// cloud is never called in a loop.
    private func scheduleCloudCheck(version v: Int) {
        checkTask?.cancel()
        guard NetworkWatch.shared.online else { return }
        var wait = Self.checkQuiet
        if let at = checkedAt {
            let d = ContinuousClock.now - at
            wait = max(wait, Self.checkGap - (Double(d.components.seconds) + Double(d.components.attoseconds) / 1e18))
        }
        checkTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled else { return }
            await self?.cloudCheck(version: v)
        }
    }

    private func cloudCheck(version v: Int) async {
        guard mode == .draw, v == version, !reading, !blank, NetworkWatch.shared.online, let image = exportSketch(ruled: true) else { return }
        checkedAt = .now
        reading = true; strip = "Gemini in the cloud is checking the finished drawing"
        do {
            let r = try await reader.read(image, where: .cloud)
            reading = false
            apply(r, version: v, live: true, checking: true)
        } catch {
            reading = false
            strip = "The cloud check stopped: \(error.localizedDescription) The reading shown is the phone's."
        }
        if version != taken && autoRead { schedule(0.4) }
    }

    func readInCloud() async {
        let image: CGImage?
        if mode == .draw { image = blank ? nil : exportSketch(ruled: true) } else { image = photo.flatMap { Self.normalised($0) } }
        guard let image, !reading else { return }
        let v = version
        checkTask?.cancel(); checkedAt = .now
        reading = true; strip = "Gemini in the cloud is reading the whole circuit"
        if mode == .photo { handoff = nil }
        do {
            let r = try await reader.read(image, where: .cloud)
            reading = false
            apply(r, version: v, live: mode == .draw)
            if mode == .photo { photoHandoff(r) }
        } catch {
            reading = false
            strip = "The cloud read stopped: \(error.localizedDescription)"
            if mode == .photo { handoff = "The cloud read stopped: \(error.localizedDescription)" }
        }
    }

    private func apply(_ r: ReadOutcome, version v: Int, live: Bool, checking: Bool = false) {
        // The paper was cleared while this read was on its way: it belongs to a drawing that is gone.
        if live && blank { idleStrip(); return }
        if r.source == .device { tally.device += 1 } else { tally.cloud += 1 }
        tally.last = r.seconds
        let place = (r.source == .device ? "on this iPhone" : "in the cloud") + " in " + num(r.seconds, 1) + " s"
        if live && v != version { strip = "Read \(place), but you kept drawing. Reading again."; return }
        var r = r
        if r.net != nil { chooseNetValues(&r.net!) } // the same value the screen chose, so a blank read twice compares equal
        let changed = fix != nil || (r.net.map { $0 != net } ?? (net != nil || !sameCircuit(r.circuit, circuit)))
        let info = SourceInfo(source: r.source, model: r.model, seconds: r.seconds, escalated: r.escalated, live: live)
        if changed { if let n = r.net { setNet(n, source: info) } else { setCircuit(r.circuit, source: info) } } else { source = info }
        var t: String
        if let n = r.net { t = changed ? "The whole circuit, read \(place): \(n.parts.count) parts." : "Read \(place): the same circuit." }
        else {
            t = r.circuit.chain.isEmpty ? "No parts found yet, read \(place). Draw the battery, then the parts along the loop."
                : changed ? "Board rebuilt from a read \(place)." : "Read \(place): the same circuit."
        }
        if r.escalated {
            t = (r.escalatedFromDevice ? "The phone's model saw a split or a part it does not know" : "Gemini Flash-Lite saw more than one plain loop")
                + ", so Gemini 3.8 Flash read the whole circuit in the cloud. " + t
        }
        if checking {
            let s = num(r.seconds, 1) + " s"
            t = !changed ? "Checked in the cloud in \(s): Gemini read the same circuit."
                : r.net.map { "Checked in the cloud in \(s): Gemini read the whole circuit, \($0.parts.count) parts, differently, so its reading is shown." }
                ?? "Checked in the cloud in \(s): Gemini read it differently, so its reading is shown."
        }
        if r.beyond && r.net == nil { t += " It saw a split in the wire, or a part it does not know." }
        if let note = r.note { t += " " + note + " After you change the drawing, tap Read it in the cloud." }
        if live && r.source == .device && r.note == nil && NetworkWatch.shared.online { t += " Gemini in the cloud checks it when you pause." }
        strip = t
    }

    /// What the photo card says after a read, as the web page's hand-off box does.
    private func photoHandoff(_ r: ReadOutcome) {
        if let n = r.net, !n.unclear.isEmpty {
            handoff = "Read as a whole circuit by Gemini in the cloud. It was unsure about: " + n.unclear.joined(separator: "; ") + ". Check those parts against your drawing."
        } else if r.net == nil && r.circuit.chain.isEmpty {
            handoff = "No parts were found in this picture. Try a sharper photo, or draw the circuit on the paper."
        } else {
            handoff = nil
        }
    }

    private func idleStrip() {
        switch deviceState {
        case .ready: strip = "Draw the battery and the loop. After each pause the model on this iPhone reads the sketch and the board rebuilds itself."
        case .noVision: strip = "Apple's model on this iPhone cannot see pictures, so the sketch is read in the cloud when you ask."
        case .unavailable(let why): strip = why + ", so the sketch is read in the cloud when you ask."
        }
    }

    private func modeChanged() {
        handoff = nil
        if mode == .draw {
            if blank { setCircuit(.empty, source: nil); idleStrip() } else { version += 1; taken = -1; if autoRead { schedule(0.2) } }
        } else {
            debounce?.cancel()
            if photo == nil { setCircuit(.empty, source: nil) }
        }
    }

    // MARK: photos

    /// A photo of paper goes to the cloud's whole-circuit read whenever there is a connection: on 21
    /// photos of real paper it read every one right, while the phone's model read 5 of the 12 one-loop
    /// photos right, passed a backwards LED and never said when a drawing was beyond it (the
    /// twenty-drawing test, 26 Nov 2026). With no connection, or for the prepared
    /// example drawings (clean, and there to show the phone's model at work), the phone reads first.
    func readPhoto(_ ui: UIImage, example: Bool = false) async {
        photo = ui; handoff = nil
        guard let image = Self.normalised(ui), !reading else { return }
        reading = true
        let online = NetworkWatch.shared.online
        var fellBack: String? = nil
        do {
            var r: ReadOutcome
            if !example && online {
                do { r = try await reader.read(image, where: .cloud) }
                catch {
                    // The cloud is out of reach (a dropped connection, a refused pass): the phone reads it, and
                    // says so. If the phone cannot either, the cloud's error is the one worth showing.
                    let cloudError = error
                    guard deviceState.isReady else { throw cloudError }
                    do { r = try await reader.read(image, where: .device) } catch { throw cloudError }
                    fellBack = cloudError.localizedDescription
                }
            } else if !example {
                r = try await reader.read(image, where: deviceState.isReady ? .device : .auto)
            } else {
                r = try await reader.read(image, where: .auto)
                if !r.escalated && r.net == nil && r.circuit.chain.isEmpty && online {
                    // Nothing found as one loop: as on the web, the bigger model reads the whole circuit, once.
                    handoff = (r.source == .device ? "This one is beyond the on-device model" : "This is more than one plain loop")
                        + ": it found no parts, so Gemini in the cloud is reading the whole circuit now."
                    r = try await reader.escalate(image, fromDevice: r.source == .device)
                }
            }
            reading = false
            apply(r, version: version, live: false)
            photoHandoff(r)
            if let why = fellBack {
                handoff = "The cloud could not read it (\(why)), so the phone's model read it instead. Check each part and value against your drawing."
            } else if !example && r.source == .device {
                handoff = "Read on this iPhone, because there is no connection. Photos of paper are read more reliably by Gemini in the cloud, so check each part and value against your drawing, and tap Read it in the cloud when you are back online."
            }
        } catch {
            reading = false
            setCircuit(.empty, source: nil)
            handoff = online ? "The drawing could not be read: \(error.localizedDescription)"
                : "There is no connection, and the phone's model could not read it: \(error.localizedDescription)"
        }
    }

    func readExample(_ name: String) async {
        guard let url = Bundle.main.url(forResource: name, withExtension: "png"), let ui = UIImage(contentsOfFile: url.path) else { return }
        await readPhoto(ui, example: true)
    }

    #if DEBUG
    /// Debug builds only: loads one of the saved gemini-3.8-flash answers in tests/fixtures/cloud-netlists.json
    /// without a cloud call, for screenshots. Launch with -PTBFixture pi-led-servo (or arduino-motor,
    /// 555-flasher), or -PTBNet '<netlist JSON>'; -PTBStep 3 opens that step, -PTBShowAll YES shows the
    /// finished board, -PTBEdit 2 opens the editor on part 2, and -PTBScroll read, check, fix or board
    /// scrolls to that card. -PTBPhotoPath <file> shows that picture as the photo read, -PTBFix YES
    /// taps Fix it for me, and -PTBZoom drawing or diagram opens that panel full screen.
    /// Returns whether a netlist was loaded.
    @discardableResult
    func loadFixtureIfAsked() -> Bool {
        let d = UserDefaults.standard
        // -PTBNet takes any netlist in the model's JSON shape, for circuits the fixtures do not cover.
        let text: String
        // Read from the raw arguments: a value starting with { would be parsed as a dictionary by UserDefaults.
        let args = ProcessInfo.processInfo.arguments
        if let k = args.firstIndex(of: "-PTBNet"), k + 1 < args.count { text = args[k + 1] }
        else {
            guard let name = d.string(forKey: "PTBFixture"),
                  let url = Bundle.main.url(forResource: "cloud-netlists", withExtension: "json"),
                  let data = try? Data(contentsOf: url),
                  let all = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let saved = all[name] as? String else { return false }
            text = saved
        }
        guard let n = try? readNetlist(text) else { return false }
        mode = .photo
        if let path = d.string(forKey: "PTBPhotoPath"), let ui = UIImage(contentsOfFile: path) { photo = ui }
        let info = SourceInfo(source: .cloud, model: HybridReader.hardModel, seconds: 0, saved: true)
        if let c = toChain(n) { setCircuit(c, source: info) } else { setNet(n, source: info) }
        if d.object(forKey: "PTBStep") != nil { go(d.integer(forKey: "PTBStep") - 1) }
        showAll = d.bool(forKey: "PTBShowAll")
        if d.object(forKey: "PTBEdit") != nil { selectedPart = d.integer(forKey: "PTBEdit") }
        if d.bool(forKey: "PTBFix") { fixNow() }
        return true
    }
    #endif

    // MARK: pictures for the model

    static let labelPointSize: CGFloat = 24
    static func labelFont(_ size: CGFloat) -> UIFont { UIFont(name: "Noteworthy-Bold", size: size) ?? .boldSystemFont(ofSize: size) }

    /// The picture the model reads, 1000 px wide, as the web app exports it: the ink on plain white, or on
    /// ruled paper. The cloud gets ruled paper: on Faith's sketch of two LEDs in series (29 Nov 2026),
    /// Gemini 3.8 Flash read the LEDs' direction right 24 times in 24 on ruled paper, in 2 to 3 s, but only
    /// about half the time on plain white, and slowly. The rules are the web's, on its 1000 by 640 sheet:
    /// pale blue lines 2 thick every 50 from 48, and a red margin at 62. Apple's model keeps plain white.
    func exportSketch(ruled: Bool = false) -> CGImage? {
        guard canvasSize.width > 0, canvasSize.height > 0 else { return nil }
        let scale = 1000 / canvasSize.width
        let size = CGSize(width: 1000, height: (canvasSize.height * scale).rounded())
        var ink = UIImage()
        UITraitCollection(userInterfaceStyle: .light).performAsCurrent {
            ink = drawing.image(from: CGRect(origin: .zero, size: canvasSize), scale: scale)
        }
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        let image = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            (ruled ? Self.sheetUI : UIColor.white).setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            if ruled {
                let g = ctx.cgContext, k = size.width / 1000
                g.setLineWidth(2 * k)
                g.setStrokeColor(Self.ruleUI.cgColor)
                var y: CGFloat = 48
                while y < size.height / k { g.move(to: CGPoint(x: 0, y: y * k)); g.addLine(to: CGPoint(x: size.width, y: y * k)); y += 50 }
                g.strokePath()
                g.setStrokeColor(Self.marginUI.cgColor)
                g.move(to: CGPoint(x: 62 * k, y: 0)); g.addLine(to: CGPoint(x: 62 * k, y: size.height))
                g.strokePath()
            }
            ink.draw(in: CGRect(origin: .zero, size: size))
            let attrs: [NSAttributedString.Key: Any] = [.font: Self.labelFont(Self.labelPointSize * scale), .foregroundColor: Ink.biroUI]
            for l in labels {
                let s = NSString(string: l.text), sz = s.size(withAttributes: attrs)
                s.draw(at: CGPoint(x: l.point.x * scale - sz.width / 2, y: l.point.y * scale - sz.height / 2), withAttributes: attrs)
            }
        }
        return image.cgImage
    }

    private static let sheetUI = UIColor(red: 0xFA / 255, green: 0xFA / 255, blue: 0xF6 / 255, alpha: 1)
    private static let ruleUI = UIColor(red: 0xCF / 255, green: 0xD8 / 255, blue: 0xF0 / 255, alpha: 1)
    private static let marginUI = UIColor(red: 0xEC / 255, green: 0xAA / 255, blue: 0xA5 / 255, alpha: 1)

    /// A photo the right way up, on white, at most 1024 px on its long side.
    static func normalised(_ ui: UIImage, max side: CGFloat = 1024) -> CGImage? {
        let k = min(1, side / Swift.max(ui.size.width, ui.size.height))
        let size = CGSize(width: (ui.size.width * k).rounded(), height: (ui.size.height * k).rounded())
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            UIColor.white.setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            ui.draw(in: CGRect(origin: .zero, size: size))
        }.cgImage
    }
}
