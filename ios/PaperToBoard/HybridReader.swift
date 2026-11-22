/* Hybrid reading on the iPhone, through Firebase AI Logic. Apple's Foundation Models framework runs
   the on-device model; Firebase AI Logic supplies Gemini as a model for the same framework
   (`FirebaseAI.geminiLanguageModel`), so both sides take the same prompt, picture and typed answer.

   The rule, as on the web: read on the phone first, because it is free, private and quick enough to
   repeat after every pause of the pen. If the phone's model says the drawing is beyond it (a split
   wire, a part it does not know), the same drawing goes once to the bigger Gemini model. If the phone
   has no model, or its model fails, Gemini Flash-Lite reads it. The page always says which answered. */
import Foundation
import CoreGraphics
import FoundationModels
import FirebaseAILogic

enum ReadSource: String, Sendable { case device, cloud }
enum ReadWhere: Sendable { case auto, device, cloud }

struct ReadOutcome: Sendable {
    let circuit: Circuit
    let beyond: Bool
    let source: ReadSource
    let model: String
    let seconds: Double
    var escalated = false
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
        if target == .cloud { return try await once(image, cloud: Self.hardModel) }
        if Self.deviceState().isReady {
            do {
                let onPhone = try await once(image, cloud: nil)
                if onPhone.beyond && target == .auto {
                    var big = try await once(image, cloud: Self.hardModel)
                    big.escalated = true
                    return big
                }
                return onPhone
            } catch {
                if target == .device { throw error }
                var big = try await once(image, cloud: Self.fallbackModel)
                print("On-device read failed:", error)
                big.note = "Apple's model on this iPhone could not run just now, so Gemini in the cloud read it."
                return big
            }
        }
        if target == .device { throw ReaderError.noDeviceModel }
        return try await once(image, cloud: Self.fallbackModel)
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
