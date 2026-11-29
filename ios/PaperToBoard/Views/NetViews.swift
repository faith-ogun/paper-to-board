/* The netlist path in the same screens as the one-loop path: the parts as chips with the connections
   as read, the safety check with every finding, the board for any layout and its steps. The same
   words as the web app's renderNetChips, renderNetEditor, renderNetVerdict and renderNetSteps. */
import SwiftUI

private let kindDot: [NetKind: UInt32] = [.resistor: 0xB49A63, .board: 0x2F9E5B, .servo: 0x1F63C6, .motor: 0x596069,
                                          .npn: 0x22262C, .pnp: 0x22262C, .nmos: 0x22262C, .pmos: 0x22262C, .battery: 0xD62828]

// MARK: what was read

struct NetReadContent: View {
    @ObservedObject var model: BoardModel
    let net: Netlist

    var body: some View {
        let ws = wires(net)
        let stopped = Set((model.netVerdict?.findings ?? []).filter { $0.level == .stop }.flatMap(\.parts))
        VStack(alignment: .leading, spacing: 12) {
            FlowLayout(spacing: 6) {
                ForEach(Array(net.parts.enumerated()), id: \.offset) { i, p in
                    Button { model.selectedPart = model.selectedPart == i ? nil : i } label: {
                        NetChip(part: p, selected: model.selectedPart == i, bad: stopped.contains(p.id))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(partName(p) + ", tap to edit")
                }
            }
            if let i = model.selectedPart, net.parts.indices.contains(i) {
                NetPartEditor(model: model, index: i, part: net.parts[i], volts: net.volts).id(i)
            }
            Text(netSummary(net)).font(.subheadline).foregroundStyle(Ink.soft)
            DisclosureGroup {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(ws.enumerated()), id: \.offset) { i, w in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("\(i + 1).").font(.subheadline.monospacedDigit()).foregroundStyle(Ink.soft).frame(minWidth: 22, alignment: .trailing)
                            Text(wireText(net, w)).font(.subheadline).foregroundStyle(Ink.ink).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(.top, 8)
            } label: {
                Text("\(ws.count) connections, as read").font(.subheadline.weight(.heavy)).foregroundStyle(Ink.ink)
            }
        }
    }
}

struct NetChip: View {
    let part: NetPart
    let selected: Bool
    let bad: Bool

    private var text: String {
        let p = part
        switch p.kind {
        case .resistor: return p.id + " " + (isSet(p.ohms) ? fmtOhms(p.ohms!) + (p.chosen ? " (chosen)" : "") : "?")
        case .led: return p.id + " " + capitalised((p.colour ?? .red).rawValue) + " LED"
        case .board: return partName(p)
        case .battery: return "+ " + fmtV(p.volts ?? 9)
        default: return p.id + " " + (p.value.isEmpty ? p.kind.info.name : p.value)
        }
    }
    private var dot: Color { part.kind == .led ? Color(hex: ledHex[part.colour ?? .red] ?? 0xFF3B30) : Color(hex: kindDot[part.kind] ?? 0x8A8473) }

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(dot).frame(width: 12, height: 12).overlay(Circle().stroke(.black.opacity(0.25)))
            Text(text).font(.subheadline.weight(.bold)).foregroundStyle(Ink.ink).lineLimit(1)
        }
        .padding(.horizontal, 11).padding(.vertical, 6)
        .background(Capsule().fill(bad ? Ink.redSoft : selected ? Ink.biroSoft : .white))
        .overlay(Capsule().stroke(selected ? Ink.biro : bad ? Ink.red : Ink.line, lineWidth: 1.5))
    }
}

/// Correcting what was read: a resistor's value, an LED's colour, the battery's voltage, or the part gone.
struct NetPartEditor: View {
    @ObservedObject var model: BoardModel
    let index: Int
    let part: NetPart
    let volts: Double
    @State private var ohmsText = ""
    @State private var voltsText = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(partName(part)).font(.subheadline.weight(.black)).foregroundStyle(Ink.biro)
            if part.kind == .resistor {
                field("Value (for example 390 or 4k7)") {
                    TextField("390", text: $ohmsText)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                        .onChange(of: ohmsText) { _, t in model.setResistor(index, t) }
                }
            }
            if part.kind == .led {
                HStack {
                    Text("Colour").font(.subheadline.weight(.semibold)).foregroundStyle(Ink.soft)
                    Picker("Colour", selection: Binding(get: { part.colour ?? .red }, set: { model.setColour(index, $0) })) {
                        ForEach(LedColour.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.menu)
                }
            }
            if part.kind == .battery {
                field("Voltage") {
                    TextField("9", text: $voltsText).keyboardType(.decimalPad)
                        .onChange(of: voltsText) { _, t in
                            let v = Double(t.replacingOccurrences(of: ",", with: ".")) ?? 0
                            model.setBatteryVolts(index, v)
                        }
                }
            }
            HStack(spacing: 10) {
                Button("Remove", role: .destructive) { model.removePart(index) }.buttonStyle(.bordered)
                Button("Done") { model.selectedPart = nil }.buttonStyle(.borderedProminent)
            }
            .font(.subheadline.weight(.bold))
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(Ink.biroSoft))
        .onAppear {
            ohmsText = isSet(part.ohms) ? shortOhms(part.ohms!) : ""
            voltsText = num(part.volts ?? volts)
        }
    }

    private func field<F: View>(_ title: String, @ViewBuilder _ f: () -> F) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
            f().font(.body.monospacedDigit())
                .padding(.horizontal, 10).frame(height: 40)
                .background(RoundedRectangle(cornerRadius: 8).fill(.white))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Ink.line, lineWidth: 1.5))
        }
    }
}

// MARK: the safety check

private func levelColours(_ l: Level) -> (fill: Color, stroke: Color, word: Color) {
    switch l {
    case .go: return (Ink.greenSoft, Ink.green, Ink.greenInk)
    case .stop: return (Ink.redSoft, Ink.red, Ink.redInk)
    case .warn: return (Ink.amberSoft, Ink.amber, Ink.amberInk)
    case .wait: return (.white, Ink.line, Ink.soft)
    }
}

struct NetVerdictCard: View {
    let v: NetVerdict
    /// The live-read note (BoardModel.liveLabel), or nil.
    var live: String? = nil
    /// Turns a part round by its id: "Turn it round" on a backwards LED, diode or electrolytic capacitor.
    var flip: (String) -> Void = { _ in }
    /// Fix it for me: offered when a stop or warning carries a fix and the reading is not already fixed.
    var offerFix = false
    var fixBusy = false
    var fixNote: String? = nil
    var fixAll: () -> Void = {}

    var body: some View {
        let c = levelColours(v.level)
        let flips = v.findings.filter { $0.level == .stop }.compactMap(\.flip)
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(n: 3, title: "Safety check")
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(v.word).font(.system(size: 36, weight: .black)).foregroundStyle(c.word)
                Text(v.title).font(.headline.weight(.black)).fixedSize(horizontal: false, vertical: true)
            }
            if let live { LiveNote(text: live) }
            if !v.detail.isEmpty { Text(v.detail).font(.subheadline) }
            if !v.listed.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(v.listed.enumerated()), id: \.offset) { _, f in
                        let fc = levelColours(f.level)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(f.title).font(.subheadline.weight(.heavy))
                            Text(f.detail).font(.footnote).foregroundStyle(Ink.ink.opacity(0.85))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12).padding(.vertical, 9)
                        .background(RoundedRectangle(cornerRadius: 10).fill(f.level == .go ? .white : fc.fill))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(f.level == .go ? Ink.line : fc.stroke.opacity(0.45), lineWidth: 1.5))
                    }
                }
            }
            if !v.nums.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .top), GridItem(.flexible(), alignment: .top)], spacing: 8) {
                    ForEach(Array(v.nums.enumerated()), id: \.offset) { _, n in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(n.1).font(.title3.weight(.black).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.6)
                            Text(n.0).font(.caption.weight(.semibold)).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, minHeight: 52, alignment: .topLeading).padding(10)
                        .background(RoundedRectangle(cornerRadius: 10).fill(.white)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1.5))
                    }
                }
            }
            if !flips.isEmpty {
                FlowLayout(spacing: 8) {
                    ForEach(flips, id: \.self) { id in
                        Button(flips.count > 1 ? "Turn " + id + " round" : "Turn it round") { flip(id) }
                            .buttonStyle(.borderedProminent).font(.subheadline.weight(.bold))
                    }
                }
            }
            if offerFix && canFix(v) { FixAllRow(busy: fixBusy, note: fixNote, action: fixAll) }
            ForEach(v.notes, id: \.self) { Text($0).font(.subheadline) }
            if !v.cannot.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("What I cannot check from a drawing").font(.subheadline.weight(.heavy))
                    ForEach(v.cannot, id: \.self) { Text($0).font(.footnote).foregroundStyle(Ink.soft) }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(RoundedRectangle(cornerRadius: 10).fill(.white.opacity(0.7)))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
            }
            if v.level != .wait {
                HStack(alignment: .top, spacing: 7) {
                    Circle().fill(Ink.ink).frame(width: 8, height: 8).padding(.top, 4)
                    Text("Checked by plain code: a circuit solver for the currents, and rules for the rest. The AI only reads the drawing; it never decides whether a circuit is safe.")
                        .font(.caption.weight(.semibold)).foregroundStyle(Ink.soft)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(fill: c.fill, stroke: c.stroke)
        .animation(.easeOut(duration: 0.25), value: v.level)
    }
}

// MARK: the board and its steps

struct NetBuildCard: View {
    @ObservedObject var model: BoardModel
    let net: Netlist
    let plan: NetPlan
    let level: Level
    @State private var showSteps = false

    var body: some View {
        let steps = model.netStepTexts, n = steps.count, locked = level == .stop || level == .wait
        let last = model.step >= plan.items.count
        VStack(alignment: .leading, spacing: 12) {
            HStack { SectionTitle(n: 4, title: "Build it"); Spacer(); Toggle("Finished board", isOn: $model.showAll).font(.caption.weight(.semibold)).fixedSize() }
            ZStack {
                NetBoardView(net: net, plan: plan, step: last ? -1 : model.step, showAll: model.showAll || last, locked: locked)
                if locked {
                    VStack(spacing: 4) {
                        Text(level == .wait ? "Nothing read yet" : "Fix the drawing first").font(.headline.weight(.black))
                        Text("Nothing goes on the board until the check passes.").font(.caption).foregroundStyle(Ink.soft)
                    }
                }
            }
            .background(RoundedRectangle(cornerRadius: 12).fill(Ink.cream))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            Text(locked ? "Not yet" : "Step \(model.step + 1) of \(n)")
                .font(.caption.weight(.bold)).foregroundStyle(.white).padding(.horizontal, 10).padding(.vertical, 3).background(Capsule().fill(Ink.biro))
            Group {
                if locked {
                    Text("The safety check found a problem with the drawing. Fix it above and the steps appear here.")
                } else if steps.indices.contains(model.step) {
                    Text(markdown(steps[model.step]))
                }
            }
            .font(.body)
            .frame(minHeight: 72, alignment: .topLeading)
            HStack(spacing: 10) {
                Button("Back") { model.go(model.step - 1) }.buttonStyle(.bordered).disabled(locked || model.step == 0)
                Button(model.step >= n - 2 && !locked ? "Last step" : "Next step") { model.go(model.step + 1) }
                    .buttonStyle(.borderedProminent).disabled(locked || model.step >= n - 1)
            }
            if !locked {
                DisclosureGroup(isExpanded: $showSteps) {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(steps.enumerated()), id: \.offset) { i, s in
                            Button { model.go(i) } label: {
                                HStack(alignment: .firstTextBaseline, spacing: 10) {
                                    Text(String(format: "%02d", i + 1)).font(.footnote.weight(.black).monospacedDigit())
                                        .foregroundStyle(i == model.step ? Ink.biro : Ink.soft)
                                    Text(markdown(s)).font(.subheadline).foregroundStyle(i < model.step ? Ink.soft : Ink.ink)
                                        .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.horizontal, 10).padding(.vertical, 8)
                                .background(RoundedRectangle(cornerRadius: 10).fill(i == model.step ? Ink.biroSoft : .clear))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(i == model.step ? Ink.biro.opacity(0.5) : .clear, lineWidth: 1.5))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.top, 8)
                } label: {
                    Text("All \(n) steps").font(.subheadline.weight(.heavy)).foregroundStyle(Ink.ink)
                }
            }
        }
        .card()
    }

    private func markdown(_ s: String) -> AttributedString { (try? AttributedString(markdown: s)) ?? AttributedString(plain(s)) }
}
