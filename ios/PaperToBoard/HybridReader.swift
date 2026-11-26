/* Hybrid reading on the iPhone, through Firebase AI Logic. Apple's Foundation Models framework runs
   the on-device model; Firebase AI Logic supplies Gemini as a model for the same framework
   (`FirebaseAI.geminiLanguageModel`), so both sides take the same prompt, picture and typed answer.

   The rules, as on the web. A sketch is read on the phone first, because that is free, private and
   quick enough to repeat after every pause of the pen. If the phone's model says the drawing is beyond
   it (a split wire, a part it does not know), the same drawing goes once to the bigger Gemini model,
   which reads the whole circuit as a netlist (NetReading.swift). If the phone has no model, or its
   model fails, Gemini Flash-Lite reads it as one loop, and the bigger model again reads what that says
   is beyond it. A netlist that is one plain loop goes back to the chain, so simple drawings get the
   original board. The page always says which answered.

   BoardModel adds two rules on top, from the twenty-drawing test on real paper (26 Nov 2026): a photo
   goes straight to the bigger model whenever there is a connection, and a finished sketch is checked
   by it once the pen has rested, because on photos the phone's model misread values and never said
   when a drawing was beyond it. */
import Foundation
import CoreGraphics
import Network
import FoundationModels
import FirebaseAILogic

/// Whether the phone has a connection, kept up to date by Network's path monitor. A photo goes to the
/// cloud only when this says yes; without a connection the phone's model reads it.
final class NetworkWatch: @unchecked Sendable {
    static let shared = NetworkWatch()
    private let monitor = NWPathMonitor()
    private let lock = NSLock()
    private var isOnline = true
    var online: Bool { lock.lock(); defer { lock.unlock() }; return isOnline }
    private init() {
        monitor.pathUpdateHandler = { [weak self] path in
            guard let self else { return }
            self.lock.lock(); self.isOnline = path.status == .satisfied; self.lock.unlock()
        }
        monitor.start(queue: DispatchQueue(label: "app.papertoboard.network"))
    }
}

enum ReadSource: String, Sendable { case device, cloud }
enum ReadWhere: Sendable { case auto, device, cloud }

struct ReadOutcome: Sendable {
    let circuit: Circuit
    /// The whole circuit, when the cloud read it as a netlist and it is more than one plain loop.
    var net: Netlist? = nil
    let beyond: Bool
    let source: ReadSource
    let model: String
    let seconds: Double
    var escalated = false
    /// When escalated: whether the first read was the phone's (otherwise Gemini Flash-Lite's).
    var escalatedFromDevice = false
    var note: String? = nil
}

enum DeviceModelState: Equatable, Sendable {
    case ready, noVision, unavailable(String)
    var isReady: Bool { self == .ready }
}

enum ReaderError: LocalizedError {
    case noDeviceModel
    var errorDescription: String? { "Apple's on-device model is not available on this iPhone." }
}

@MainActor
final class HybridReader {
    /// Reads when the phone cannot: small, quick and a fraction of a cent.
    static let fallbackModel = "gemini-3.5-flash-lite"
    /// Reads what the phone says is beyond it, and anything sent to the cloud on purpose.
    static let hardModel = "gemini-3.8-flash"
    static let deviceModelName = "Apple's on-device model"

    private lazy var ai = FirebaseAI.firebaseAI(backend: .agentPlatform(location: "global"))

    static func deviceState() -> DeviceModelState {
        let model = SystemLanguageModel.default
        switch model.availability {
        case .available:
            return model.capabilities.contains(.vision) ? .ready : .noVision
        case .unavailable(let reason):
            switch reason {
            case .deviceNotEligible: return .unavailable("This iPhone cannot run Apple's on-device model")
            case .appleIntelligenceNotEnabled: return .unavailable("Apple Intelligence is off in Settings")
            case .modelNotReady: return .unavailable("Apple's on-device model is still downloading")
            @unknown default: return .unavailable("Apple's on-device model is not available")
            }
        }
    }

    func read(_ image: CGImage, where target: ReadWhere = .auto) async throws -> ReadOutcome {
        if target == .cloud { return try await whole(image) }
        if Self.deviceState().isReady {
            do {
                let onPhone = try await once(image, cloud: nil)
                if onPhone.beyond && target == .auto { return try await escalate(image, fromDevice: true) }
                return onPhone
            } catch {
                if target == .device { throw error }
                print("On-device read failed:", error)
                var out = try await smallThenWhole(image)
                out.note = "Apple's model on this iPhone could not run just now, so Gemini in the cloud read it."
                return out
            }
        }
        if target == .device { throw ReaderError.noDeviceModel }
        return try await smallThenWhole(image)
    }

    /// Gemini Flash-Lite reads one loop; when it says the drawing is beyond that, or its answer does not
    /// fit the one-loop shape at all (a Raspberry Pi, a chip), the bigger model reads the whole circuit.
    private func smallThenWhole(_ image: CGImage) async throws -> ReadOutcome {
        do {
            let small = try await once(image, cloud: Self.fallbackModel)
            if !small.beyond { return small }
        } catch {
            print("One-loop cloud read did not fit, reading the whole circuit:", error)
        }
        return try await escalate(image, fromDevice: false)
    }

    /// The hybrid rule, acted on: the first reader said the drawing is beyond one loop, so the bigger
    /// model reads the whole circuit, once.
    func escalate(_ image: CGImage, fromDevice: Bool) async throws -> ReadOutcome {
        var big = try await whole(image)
        big.escalated = true
        big.escalatedFromDevice = fromDevice
        return big
    }

    /// The whole-circuit reader: Firebase AI Logic's own model API rather than Apple's session, because
    /// only this one takes a thinking level. Low thinking gives the same netlists as the default on our
    /// test drawings in a fraction of the time (vault/50_Results/Whole-circuit reads in the cloud.md);
    /// at the default, one read of a photo in the simulator sat for 60 s before failing (26 Nov 2026).
    /// The answer is JSON in the web page's netlist shape, read by Net.swift's `readNetlist`.
    private lazy var wholeModel = ai.generativeModel(
        modelName: Self.hardModel,
        generationConfig: GenerationConfig(
            responseMIMEType: "application/json",
            responseSchema: .object(
                properties: [
                    "v": .double(),
                    "parts": .array(items: .object(
                        properties: ["id": .string(), "k": .enumeration(values: netKinds), "x": .string(), "c": .string()],
                        optionalProperties: ["x", "c"])),
                    "nets": .array(items: .array(items: .string())),
                    "u": .array(items: .string()),
                ],
                optionalProperties: ["u"]),
            thinkingConfig: ThinkingConfig(thinkingLevel: .low)),
        requestOptions: RequestOptions(timeout: 45))

    /// The whole circuit as a netlist, read by the bigger cloud model. One plain loop goes back to the
    /// chain and its original board; anything else stays a netlist.
    private func whole(_ image: CGImage) async throws -> ReadOutcome {
        let clock = ContinuousClock(), t0 = clock.now
        let response = try await wholeModel.generateContent(netPrompt, image)
        let d = clock.now - t0
        let seconds = Double(d.components.seconds) + Double(d.components.attoseconds) / 1e18
        let net = try readNetlist(response.text ?? ""), chain = toChain(net)
        return ReadOutcome(circuit: chain ?? Circuit(volts: net.volts, chain: []), net: chain == nil ? net : nil, beyond: chain == nil,
                           source: .cloud, model: Self.hardModel, seconds: seconds)
    }

    /// One read with a fresh session. `cloud` is a Gemini model name, or nil for the phone's model.
    private func once(_ image: CGImage, cloud: String?) async throws -> ReadOutcome {
        let clock = ContinuousClock(), t0 = clock.now
        let reading: Reading
        if let cloud {
            let session = LanguageModelSession(model: ai.geminiLanguageModel(name: cloud))
            reading = try await session.respond(generating: Reading.self) {
                readPrompt
                Attachment<ImageAttachmentContent>(image)
            }.content
        } else {
            let session = LanguageModelSession(model: SystemLanguageModel.default)
            reading = try await session.respond(generating: Reading.self) {
                readPrompt
                Attachment<ImageAttachmentContent>(image)
            }.content
        }
        let d = clock.now - t0
        let seconds = Double(d.components.seconds) + Double(d.components.attoseconds) / 1e18
        return ReadOutcome(circuit: reading.circuit, beyond: reading.m, source: cloud == nil ? .device : .cloud,
                           model: cloud ?? Self.deviceModelName, seconds: seconds)
    }
}
