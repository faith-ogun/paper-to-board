/* How the work is split, on the iPhone: the same three-way split and job table as the web app's
   Technology page, and the on-device read test. */
import SwiftUI

struct HowView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    (Text("One call. Two places.\n") + Text("The code decides.").foregroundStyle(Ink.biro))
                        .font(.system(size: 28, weight: .black))
                    Text("Apple's on-device model reads the drawing, because it is free, private and quick enough to run again after every pause of the pen. Plain code does everything that has a right answer. Gemini in the cloud, through Firebase AI Logic, reads only what the phone cannot, and the app always says which one answered.")
                        .foregroundStyle(Ink.soft)
                    row("On this iPhone", "iphone", Ink.biro, Ink.biroSoft, "Apple's on-device model turns the sketch or photo into a list of parts in order, again after every pause while you draw. Nothing leaves the phone and nothing is paid for.")
                    row("Plain code", "curlybraces", Ink.ink, Ink.cream, "Ohm's law and a circuit solver work out every current they can stand behind, and rules catch what numbers cannot: 5 V on a 3.3 V pin, a missing base resistor, grounds not joined. Code places every part on the board and writes the steps. The AI never says yes or no to a circuit.")
                    row("The cloud, only when needed", "cloud", Ink.cloud, Ink.cloudSoft, "Gemini 3.5 Flash-Lite reads when the phone has no model. When a drawing is more than one loop, with a chip, a Raspberry Pi or a transistor in it, Gemini 3.8 Flash reads the whole circuit. Both go through Firebase AI Logic, with App Check vouching for this app.")
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Each job, and where it runs").font(.headline.weight(.black))
                        job("Reading the sketch after every pause", "On the iPhone", "Free, a few seconds, no connection needed")
                        job("A drawing the phone says is beyond it", "Gemini 3.8 Flash, once, automatically", "The bigger model reads the whole circuit: every part, its pins and every wire")
                        job("Read it in the cloud", "Gemini 3.8 Flash", "A second opinion when you ask")
                        job("No model on this iPhone", "Gemini 3.5 Flash-Lite", "The same prompt, picture and answer shape")
                    }
                    .card()
                    // The test reads on the phone only, so it is offered only where the phone's model can see pictures.
                    if HybridReader.deviceState().isReady {
                        NavigationLink { ReadTestView() } label: {
                            Label("Test the on-device model on five drawings", systemImage: "testtube.2").font(.subheadline.weight(.bold))
                        }
                    }
                    Link(destination: URL(string: "https://paper-to-board.web.app/privacy.html")!) {
                        Label("Privacy: where a drawing goes", systemImage: "hand.raised").font(.subheadline.weight(.bold))
                    }
                }
                .padding(16)
            }
            .background(Ink.paper.ignoresSafeArea())
            .navigationTitle("Technology").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
        .tint(Ink.biro)
    }

    private func row(_ title: String, _ icon: String, _ colour: Color, _ tint: Color, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Image(systemName: icon).font(.headline).foregroundStyle(colour).frame(width: 36, height: 36).background(RoundedRectangle(cornerRadius: 10).fill(.white))
                Text(title).font(.headline.weight(.black))
            }
            Text(text).font(.subheadline).foregroundStyle(Ink.soft)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(fill: tint, stroke: colour.opacity(0.35))
    }

    private func job(_ what: String, _ where_: String, _ why: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(what).font(.subheadline.weight(.bold))
            Text(where_).font(.footnote.weight(.semibold)).foregroundStyle(Ink.biro)
            Text(why).font(.footnote).foregroundStyle(Ink.soft)
        }
    }
}
