import SceneKit
import SwiftUI
import UIKit

struct SplashOverlayView: View {
    let hapticEnabled: Bool
    let onFinished: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showTitle = false
    @State private var ringExpanded = false
    @State private var dismissed = false

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 11 / 255, green: 18 / 255, blue: 32 / 255),
                    Color(red: 22 / 255, green: 35 / 255, blue: 59 / 255),
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .ignoresSafeArea()

            // Subtle overhead ramp spotlight glow
            RadialGradient(
                colors: [
                    Color.blue.opacity(0.24),
                    Color.clear,
                ],
                center: UnitPoint(x: 0.5, y: 0.44),
                startRadius: 12,
                endRadius: 210
            )
            .ignoresSafeArea()

            VStack(spacing: 12) {
                ZStack {
                    // Expanding runway glow ring behind container base
                    Ellipse()
                        .stroke(
                            Color(red: 125 / 255, green: 211 / 255, blue: 252 / 255)
                                .opacity(ringExpanded ? 0 : 0.55),
                            lineWidth: 2.5
                        )
                        .frame(width: ringExpanded ? 260 : 110, height: ringExpanded ? 78 : 34)
                        .offset(y: 78)

                    // Native SceneKit 3D contoured AKE (LD3)
                    AKE3DTurntableView(reduceMotion: reduceMotion)
                        .frame(width: 280, height: 280)
                }

                VStack(spacing: 4) {
                    Text("ULD SCM")
                        .font(.system(size: 26, weight: .heavy, design: .monospaced))
                        .tracking(3)
                        .foregroundStyle(Color.white)

                    Text("AKE LOAD CONTROL")
                        .font(.system(size: 12, weight: .bold, design: .monospaced))
                        .tracking(2.2)
                        .foregroundStyle(Color(red: 148 / 255, green: 163 / 255, blue: 184 / 255))
                }
                .opacity(showTitle ? 1 : 0)
                .offset(y: showTitle ? 0 : 12)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture {
            finishSplash()
        }
        .task {
            if reduceMotion {
                showTitle = true
                try? await Task.sleep(for: .milliseconds(650))
                finishSplash()
                return
            }

            // Expanding ring synchronized with first hop
            withAnimation(.easeOut(duration: 1.15).delay(0.22)) {
                ringExpanded = true
            }

            // Title reveal as the AKE completes its turntable spin
            withAnimation(.easeOut(duration: 0.45).delay(0.75)) {
                showTitle = true
            }

            // Subtle tactile touchdown haptics synced with the two hops
            try? await Task.sleep(for: .milliseconds(500))
            if !dismissed && hapticEnabled {
                SoundFeedback.shared.play(.plus, soundEnabled: false, hapticEnabled: true)
            }

            try? await Task.sleep(for: .milliseconds(360))
            if !dismissed && hapticEnabled {
                SoundFeedback.shared.play(.minus, soundEnabled: false, hapticEnabled: true)
            }

            // Hold briefly at resting hero angle, then reveal the app
            try? await Task.sleep(for: .milliseconds(1100))
            finishSplash()
        }
    }

    private func finishSplash() {
        guard !dismissed else { return }
        dismissed = true
        onFinished()
    }
}

private struct AKE3DTurntableView: UIViewRepresentable {
    let reduceMotion: Bool

    func makeUIView(context: Context) -> SCNView {
        let view = SCNView()
        view.backgroundColor = .clear
        view.antialiasingMode = .multisampling4X
        view.autoenablesDefaultLighting = false
        view.allowsCameraControl = false
        view.isUserInteractionEnabled = false
        view.scene = buildScene(reduceMotion: reduceMotion)
        return view
    }

    func updateUIView(_ uiView: SCNView, context: Context) {}

    private func buildScene(reduceMotion: Bool) -> SCNScene {
        let scene = SCNScene()

        // Camera positioned slightly above looking down at the AKE hero angle
        let cameraNode = SCNNode()
        cameraNode.camera = SCNCamera()
        cameraNode.camera?.fieldOfView = 34
        cameraNode.position = SCNVector3(0, 0.72, 5.4)
        cameraNode.look(at: SCNVector3(0, 0.05, 0))
        scene.rootNode.addChildNode(cameraNode)

        // Studio 3-point lighting for metallic brushed aluminum
        let keyLightNode = SCNNode()
        keyLightNode.light = SCNLight()
        keyLightNode.light?.type = .directional
        keyLightNode.light?.intensity = 1150
        keyLightNode.light?.color = UIColor.white
        keyLightNode.eulerAngles = SCNVector3(-0.65, -0.55, 0)
        scene.rootNode.addChildNode(keyLightNode)

        let rimLightNode = SCNNode()
        rimLightNode.light = SCNLight()
        rimLightNode.light?.type = .directional
        rimLightNode.light?.intensity = 650
        rimLightNode.light?.color = UIColor(red: 0.55, green: 0.80, blue: 1.0, alpha: 1.0)
        rimLightNode.eulerAngles = SCNVector3(-0.25, 2.35, 0)
        scene.rootNode.addChildNode(rimLightNode)

        let ambientNode = SCNNode()
        ambientNode.light = SCNLight()
        ambientNode.light?.type = .ambient
        ambientNode.light?.intensity = 420
        ambientNode.light?.color = UIColor(red: 0.78, green: 0.85, blue: 0.96, alpha: 1.0)
        scene.rootNode.addChildNode(ambientNode)

        // Soft ground shadow disc under container
        let shadowPlane = SCNPlane(width: 2.7, height: 2.7)
        let shadowMat = SCNMaterial()
        shadowMat.diffuse.contents = makeRadialShadowImage()
        shadowMat.lightingModel = .constant
        shadowMat.writesToDepthBuffer = false
        shadowPlane.materials = [shadowMat]
        let shadowNode = SCNNode(geometry: shadowPlane)
        shadowNode.eulerAngles = SCNVector3(-Float.pi / 2, 0, 0)
        shadowNode.position = SCNVector3(0, -0.92, 0)
        scene.rootNode.addChildNode(shadowNode)

        // 3D Contoured AKE (LD3) container assembly
        let containerRoot = buildAKEContainerNode()
        scene.rootNode.addChildNode(containerRoot)

        let restYaw: Float = -0.52
        let restPitch: Float = 0.06

        if reduceMotion {
            containerRoot.eulerAngles = SCNVector3(restPitch, restYaw, 0)
        } else {
            // Start 540° behind hero angle so the blue curtain & AKE stencil sweep into view
            containerRoot.eulerAngles = SCNVector3(restPitch, restYaw - Float.pi * 3, 0)
            containerRoot.opacity = 0

            let fadeIn = SCNAction.fadeIn(duration: 0.25)

            // Smooth 540° turntable spin
            let spin = SCNAction.rotateTo(
                x: CGFloat(restPitch),
                y: CGFloat(restYaw),
                z: 0,
                duration: 1.50,
                usesShortestUnitArc: false
            )
            spin.timingMode = .easeOut

            // Double hop bounce along Y axis
            let hop1Up = SCNAction.moveBy(x: 0, y: 0.88, z: 0, duration: 0.24)
            hop1Up.timingMode = .easeOut
            let hop1Down = SCNAction.moveBy(x: 0, y: -0.88, z: 0, duration: 0.26)
            hop1Down.timingMode = .easeIn

            let squash1 = SCNAction.scale(to: 0.94, duration: 0.05)
            let rebound1 = SCNAction.scale(to: 1.0, duration: 0.06)

            let hop2Up = SCNAction.moveBy(x: 0, y: 0.42, z: 0, duration: 0.17)
            hop2Up.timingMode = .easeOut
            let hop2Down = SCNAction.moveBy(x: 0, y: -0.42, z: 0, duration: 0.19)
            hop2Down.timingMode = .easeIn

            let squash2 = SCNAction.scale(to: 0.97, duration: 0.04)
            let rebound2 = SCNAction.scale(to: 1.0, duration: 0.06)

            let bounceSequence = SCNAction.sequence([
                hop1Up, hop1Down, squash1, rebound1,
                hop2Up, hop2Down, squash2, rebound2,
            ])

            containerRoot.runAction(SCNAction.group([fadeIn, spin, bounceSequence]))

            // Subtle shadow scale pulsing during hops
            let shadowShrink1 = SCNAction.scale(to: 0.58, duration: 0.24)
            shadowShrink1.timingMode = .easeOut
            let shadowGrow1 = SCNAction.scale(to: 1.05, duration: 0.26)
            shadowGrow1.timingMode = .easeIn
            let shadowShrink2 = SCNAction.scale(to: 0.78, duration: 0.17)
            shadowShrink2.timingMode = .easeOut
            let shadowGrow2 = SCNAction.scale(to: 1.0, duration: 0.19)
            shadowGrow2.timingMode = .easeIn
            shadowNode.runAction(SCNAction.sequence([
                shadowShrink1, shadowGrow1,
                SCNAction.wait(duration: 0.11),
                shadowShrink2, shadowGrow2,
            ]))
        }

        return scene
    }

    private func buildAKEContainerNode() -> SCNNode {
        let root = SCNNode()

        // Contoured LD3 profile (angled lower-right belly wall)
        let profile = UIBezierPath()
        profile.move(to: CGPoint(x: -0.96, y: 0.78))
        profile.addLine(to: CGPoint(x: -0.96, y: -0.78))
        profile.addLine(to: CGPoint(x: 0.30, y: -0.78))
        profile.addLine(to: CGPoint(x: 0.96, y: -0.08))
        profile.addLine(to: CGPoint(x: 0.96, y: 0.78))
        profile.close()

        let shell = SCNShape(path: profile, extrusionDepth: 1.50)
        shell.chamferRadius = 0.035

        let aluminum = SCNMaterial()
        aluminum.lightingModel = .physicallyBased
        aluminum.diffuse.contents = UIColor(red: 0.85, green: 0.88, blue: 0.93, alpha: 1.0)
        aluminum.metalness.contents = 0.72
        aluminum.roughness.contents = 0.30
        shell.materials = [aluminum]

        let shellNode = SCNNode(geometry: shell)
        root.addChildNode(shellNode)

        // Base pallet lip beneath flat bottom
        let pallet = SCNBox(width: 1.34, height: 0.09, length: 1.60, chamferRadius: 0.015)
        let palletMat = SCNMaterial()
        palletMat.lightingModel = .physicallyBased
        palletMat.diffuse.contents = UIColor(red: 0.44, green: 0.50, blue: 0.58, alpha: 1.0)
        palletMat.metalness.contents = 0.78
        palletMat.roughness.contents = 0.42
        pallet.materials = [palletMat]
        let palletNode = SCNNode(geometry: pallet)
        palletNode.position = SCNVector3(-0.33, -0.825, 0)
        root.addChildNode(palletNode)

        // Front blue cargo curtain with webbing straps & AKE stencil (+Z)
        let curtain = SCNPlane(width: 1.04, height: 1.24)
        let curtainMat = SCNMaterial()
        curtainMat.lightingModel = .physicallyBased
        curtainMat.diffuse.contents = makeCurtainTexture()
        curtainMat.roughness.contents = 0.55
        curtainMat.metalness.contents = 0.1
        curtain.materials = [curtainMat]
        let curtainNode = SCNNode(geometry: curtain)
        curtainNode.position = SCNVector3(-0.30, 0.0, 0.76)
        root.addChildNode(curtainNode)

        // Front upper-right dark LD3 placard (+Z)
        let ld3Placard = SCNPlane(width: 0.50, height: 0.36)
        let ld3Mat = SCNMaterial()
        ld3Mat.lightingModel = .physicallyBased
        ld3Mat.diffuse.contents = makePlacardTexture(
            text: "LD3",
            bgColor: UIColor(red: 15 / 255, green: 23 / 255, blue: 42 / 255, alpha: 1),
            textColor: UIColor(red: 147 / 255, green: 197 / 255, blue: 253 / 255, alpha: 1)
        )
        ld3Mat.roughness.contents = 0.4
        ld3Placard.materials = [ld3Mat]
        let ld3Node = SCNNode(geometry: ld3Placard)
        ld3Node.position = SCNVector3(0.58, 0.42, 0.76)
        root.addChildNode(ld3Node)

        // Back wall dark AKE stencil placard (-Z)
        let backPlacard = SCNPlane(width: 1.08, height: 0.48)
        let backMat = SCNMaterial()
        backMat.lightingModel = .physicallyBased
        backMat.diffuse.contents = makePlacardTexture(
            text: "AKE",
            bgColor: UIColor(red: 15 / 255, green: 23 / 255, blue: 42 / 255, alpha: 1),
            textColor: .white
        )
        backPlacard.materials = [backMat]
        let backNode = SCNNode(geometry: backPlacard)
        backNode.position = SCNVector3(0.0, 0.08, -0.76)
        backNode.eulerAngles = SCNVector3(0, Float.pi, 0)
        root.addChildNode(backNode)

        // Left flat wall blue AKE placard (-X)
        let leftPlacard = SCNPlane(width: 0.92, height: 0.50)
        let leftMat = SCNMaterial()
        leftMat.lightingModel = .physicallyBased
        leftMat.diffuse.contents = makePlacardTexture(
            text: "AKE",
            bgColor: UIColor(red: 29 / 255, green: 78 / 255, blue: 216 / 255, alpha: 1),
            textColor: .white
        )
        leftPlacard.materials = [leftMat]
        let leftNode = SCNNode(geometry: leftPlacard)
        leftNode.position = SCNVector3(-0.97, 0.08, 0)
        leftNode.eulerAngles = SCNVector3(0, -Float.pi / 2, 0)
        root.addChildNode(leftNode)

        return root
    }

    private func makeCurtainTexture() -> UIImage {
        let size = CGSize(width: 320, height: 380)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let rect = CGRect(origin: .zero, size: size)
            UIColor(red: 37 / 255, green: 99 / 255, blue: 235 / 255, alpha: 1).setFill()
            ctx.fill(rect)

            // Border seam
            UIColor.white.withAlphaComponent(0.35).setStroke()
            ctx.cgContext.setLineWidth(6)
            ctx.cgContext.stroke(rect.insetBy(dx: 5, dy: 5))

            // Vertical cargo webbing straps
            UIColor.white.withAlphaComponent(0.22).setFill()
            ctx.fill(CGRect(x: 78, y: 12, width: 14, height: size.height - 24))
            ctx.fill(CGRect(x: size.width - 92, y: 12, width: 14, height: size.height - 24))

            // Bold AKE stencil
            let attrs: [NSAttributedString.Key: Any] = [
                .font: UIFont.monospacedSystemFont(ofSize: 82, weight: .heavy),
                .foregroundColor: UIColor.white,
                .kern: 6,
            ]
            let text = NSAttributedString(string: "AKE", attributes: attrs)
            let textSize = text.size()
            text.draw(at: CGPoint(
                x: (size.width - textSize.width) / 2,
                y: (size.height - textSize.height) / 2
            ))
        }
    }

    private func makePlacardTexture(text: String, bgColor: UIColor, textColor: UIColor) -> UIImage {
        let size = CGSize(width: 320, height: 150)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let rect = CGRect(origin: .zero, size: size)
            bgColor.setFill()
            ctx.fill(rect)

            UIColor.white.withAlphaComponent(0.22).setStroke()
            ctx.cgContext.setLineWidth(5)
            ctx.cgContext.stroke(rect.insetBy(dx: 4, dy: 4))

            let attrs: [NSAttributedString.Key: Any] = [
                .font: UIFont.monospacedSystemFont(ofSize: 68, weight: .heavy),
                .foregroundColor: textColor,
                .kern: 5,
            ]
            let attrStr = NSAttributedString(string: text, attributes: attrs)
            let textSize = attrStr.size()
            attrStr.draw(at: CGPoint(
                x: (size.width - textSize.width) / 2,
                y: (size.height - textSize.height) / 2
            ))
        }
    }

    private func makeRadialShadowImage() -> UIImage {
        let size = CGSize(width: 256, height: 256)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let colors = [
                UIColor.black.withAlphaComponent(0.50).cgColor,
                UIColor.black.withAlphaComponent(0.0).cgColor,
            ] as CFArray
            let space = CGColorSpaceCreateDeviceRGB()
            if let gradient = CGGradient(colorsSpace: space, colors: colors, locations: [0, 1]) {
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                ctx.cgContext.drawRadialGradient(
                    gradient,
                    startCenter: center,
                    startRadius: 8,
                    endCenter: center,
                    endRadius: size.width / 2,
                    options: []
                )
            }
        }
    }
}
