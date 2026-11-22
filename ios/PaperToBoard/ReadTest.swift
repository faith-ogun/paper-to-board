/* The on-device read test: Apple's model on this iPhone reads the web app's four example drawings and
   a live-canvas sketch, each with a fresh session, and every answer is marked against the truth.
   Results also go to Documents/results.json so a Mac can collect them. First run on Faith's iPhone 17
   Pro Max, 21 Nov 2026: 4 of 5 right, 2.5 to 4.2 s a read. */
import SwiftUI
import UIKit

struct TestDrawing { let name: String; let truth: Circuit }

let testDrawings: [TestDrawing] = [
    .init(name: "biro", truth: Circuit(volts: 9, chain: [.resistor(ohms: 390), .led(colour: .red, forward: true)])),
    .init(name: "whiteboard", truth: Circuit(volts: 9, chain: [.led(colour: .red, forward: true)])),
    .init(name: "textbook", truth: Circuit(volts: 9, chain: [.resistor(ohms: 270), .led(colour: .red, forward: true), .led(colour: .green, forward: true)])),
    .init(name: "screen", truth: Circuit(volts: 9, chain: [.resistor(ohms: 1000), .led(colour: .blue, forward: true)])),
    .init(name: "sketch", truth: Circuit(volts: 9, chain: [.resistor(ohms: 390), .led(colour: .red, forward: true)])),
]

struct TestResult: Codable, Identifiable {
    var id: String { name }
    let name: String, truth: String, read: String
    let right: Bool, seconds: Double
    let error: String?
}

struct TestReport: Codable {
    let system: String, availability: String, started: Date
    var results: [TestResult]
}

@MainActor
final class ReadTest: ObservableObject {
    @Published var status = "Ready"
    @Published var results: [TestResult] = []
    @Published var running = false
    private let reader = HybridReader()

    func run() async {
        guard !running else { return }
        running = true; results = []
        defer { running = false }
        let state = HybridReader.deviceState()
        var report = TestReport(system: "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)", availability: "\(state)", started: Date(), results: [])
        guard state.isReady else { status = "Apple's model on this iPhone cannot read pictures right now, so this test cannot run here. The rest of the app reads through the cloud instead."; return }
        for d in testDrawings {
            status = "Reading \(d.name) on this iPhone"
            let r = await read(d)
            results.append(r); report.results.append(r); save(report)
        }
        status = "\(results.filter(\.right).count) of \(results.count) read right on this iPhone."
    }

    private func read(_ d: TestDrawing) async -> TestResult {
        guard let url = Bundle.main.url(forResource: d.name, withExtension: "png"), let image = UIImage(contentsOfFile: url.path)?.cgImage else {
            return TestResult(name: d.name, truth: describe(d.truth), read: "", right: false, seconds: 0, error: "image missing from the app")
        }
        do {
            let r = try await reader.read(image, where: .device)
            return TestResult(name: d.name, truth: describe(d.truth), read: describe(r.circuit), right: sameCircuit(r.circuit, d.truth), seconds: r.seconds, error: nil)
        } catch {
            return TestResult(name: d.name, truth: describe(d.truth), read: "", right: false, seconds: 0, error: error.localizedDescription)
        }
    }

    private func save(_ report: TestReport) {
        guard let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted, .sortedKeys]; enc.dateEncodingStrategy = .iso8601
        try? enc.encode(report).write(to: dir.appendingPathComponent("results.json"))
    }
}

struct ReadTestView: View {
    @StateObject private var test = ReadTest()
    var body: some View {
        List {
            Section { Text(test.status).font(.headline) }
            ForEach(test.results) { r in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(r.name.capitalized).font(.headline)
                        Spacer()
                        Text(r.right ? "Right" : "Wrong").bold().foregroundStyle(r.right ? Ink.green : Ink.red)
                        Text(num(r.seconds, 1) + " s").monospacedDigit().foregroundStyle(.secondary)
                    }
                    Text("Drawn: " + r.truth).font(.subheadline)
                    Text("Read: " + (r.error ?? r.read)).font(.subheadline).foregroundStyle(r.right ? Ink.ink : Ink.redInk)
                }
            }
        }
        .navigationTitle("On-device read test")
        .toolbar { Button(test.running ? "Reading" : "Run") { Task { await test.run() } }.disabled(test.running) }
    }
}
