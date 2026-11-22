/* The app's entry: Firebase, and App Check in front of every cloud call. Debug builds use the App
   Check debug provider with a token registered for this project (from Config/Secrets.xcconfig, which
   is not in git); release builds use App Attest, which proves to Firebase the request comes from this
   app on a real iPhone. */
import SwiftUI
import FirebaseCore
import FirebaseAppCheck

final class PaperToBoardAppCheck: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        #if DEBUG
        return AppCheckDebugProvider(app: app)
        #else
        return AppAttestProvider(app: app)
        #endif
    }
}

@main
struct PaperToBoardApp: App {
    init() {
        #if DEBUG
        if let token = Bundle.main.object(forInfoDictionaryKey: "PTBAppCheckDebugToken") as? String, token.count == 36 {
            setenv("AppCheckDebugToken", token, 1)
            UserDefaults.standard.set(token, forKey: "GACAppCheckDebugToken")
        }
        #endif
        AppCheck.setAppCheckProviderFactory(PaperToBoardAppCheck())
        FirebaseApp.configure()
    }

    var body: some Scene {
        WindowGroup { RootView() }
    }
}
