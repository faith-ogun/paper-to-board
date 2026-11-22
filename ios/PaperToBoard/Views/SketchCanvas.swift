/* The paper: PencilKit for the ink (a finger or a pencil), always in light mode so the ink stays
   biro blue, over a ruled background drawn by SwiftUI. Programmatic changes (undo, clear) come in
   through `revision`, so the canvas and the model never fight over the drawing. */
import SwiftUI
import PencilKit

struct SketchCanvas: UIViewRepresentable {
    @Binding var drawing: PKDrawing
    var revision: Int
    var tool: SketchTool
    var onChange: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> PKCanvasView {
        let v = PKCanvasView()
        v.drawingPolicy = .anyInput
        v.backgroundColor = .clear
        v.isOpaque = false
        v.isScrollEnabled = false
        v.overrideUserInterfaceStyle = .light
        v.delegate = context.coordinator
        v.drawing = drawing
        context.coordinator.revision = revision
        setTool(v)
        return v
    }

    func updateUIView(_ v: PKCanvasView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.revision != revision {
            context.coordinator.revision = revision
            context.coordinator.applying = true
            v.drawing = drawing
            context.coordinator.applying = false
        }
        setTool(v)
        v.isUserInteractionEnabled = tool != .label
    }

    private func setTool(_ v: PKCanvasView) {
        switch tool {
        case .eraser: v.tool = PKEraserTool(.vector)
        case .pen, .label: v.tool = PKInkingTool(.monoline, color: Ink.biroUI, width: 3)
        }
    }

    final class Coordinator: NSObject, PKCanvasViewDelegate {
        var parent: SketchCanvas
        var revision = 0
        var applying = false
        init(_ p: SketchCanvas) { parent = p }
        func canvasViewDrawingDidChange(_ v: PKCanvasView) {
            guard !applying else { return }
            parent.drawing = v.drawing
            parent.onChange()
        }
    }
}

/// Ruled paper with a margin, as on the web app.
struct RuledPaper: View {
    var body: some View {
        Canvas { ctx, size in
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(hex: 0xFDFDF7)))
            let k = size.height / 640
            var y = 38 * k
            while y < size.height {
                var p = Path(); p.move(to: CGPoint(x: 0, y: y)); p.addLine(to: CGPoint(x: size.width, y: y))
                ctx.stroke(p, with: .color(Color(hex: 0xCFE0F3)), lineWidth: 1)
                y += 38 * k
            }
            var m = Path(); m.move(to: CGPoint(x: 45 * size.width / 1000, y: 0)); m.addLine(to: CGPoint(x: 45 * size.width / 1000, y: size.height))
            ctx.stroke(m, with: .color(Color(hex: 0xEFB8B8)), lineWidth: 1.5)
        }
    }
}
