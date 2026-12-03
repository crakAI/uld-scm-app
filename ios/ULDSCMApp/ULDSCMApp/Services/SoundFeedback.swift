import AVFoundation
import Foundation
import UIKit

/// Synthesizes crisp mechanical click tones (in-memory WAV buffers) on a dedicated background
/// audio queue and triggers native iOS haptics on the main actor.
@MainActor
final class SoundFeedback {
    enum ToneKind: Sendable {
        case plus
        case minus
        case ok
        case error
    }

    static let shared = SoundFeedback()

    private let audioWorker = AudioWorker()
    private let lightImpact = UIImpactFeedbackGenerator(style: .light)
    private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)
    private let notificationFeedback = UINotificationFeedbackGenerator()

    private init() {
        lightImpact.prepare()
        mediumImpact.prepare()
        notificationFeedback.prepare()
    }

    func play(_ kind: ToneKind, soundEnabled: Bool, hapticEnabled: Bool) {
        if hapticEnabled {
            switch kind {
            case .plus:
                mediumImpact.impactOccurred()
                mediumImpact.prepare()
            case .minus:
                lightImpact.impactOccurred()
                lightImpact.prepare()
            case .ok:
                notificationFeedback.notificationOccurred(.success)
                notificationFeedback.prepare()
            case .error:
                notificationFeedback.notificationOccurred(.error)
                notificationFeedback.prepare()
            }
        }

        if soundEnabled {
            audioWorker.play(kind)
        }
    }
}

/// Runs all AVAudioSession and AVAudioPlayer work strictly off the main thread to avoid UI stalls.
private final class AudioWorker: @unchecked Sendable {
    private let queue = DispatchQueue(label: "com.crakai.uldscm.audio", qos: .userInteractive)
    private var players: [SoundFeedback.ToneKind: AVAudioPlayer] = [:]

    private enum Waveform {
        case sine
        case triangle
        case sawtooth
    }

    init() {
        queue.async { [weak self] in
            self?.configureAudioSession()
            self?.preloadPlayers()
        }
    }

    func play(_ kind: SoundFeedback.ToneKind) {
        queue.async { [weak self] in
            guard let player = self?.players[kind] else { return }
            player.currentTime = 0
            player.play()
        }
    }

    private func configureAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
        } catch {
            // Audio session optional in Simulator/restricted contexts
        }
    }

    private func preloadPlayers() {
        players[.plus] = makePlayer(startHz: 1200, endHz: 620, duration: 0.032, amplitude: 0.35, waveform: .triangle)
        players[.minus] = makePlayer(startHz: 760, endHz: 390, duration: 0.032, amplitude: 0.35, waveform: .triangle)
        players[.ok] = makePlayer(startHz: 880, endHz: 880, duration: 0.085, amplitude: 0.22, waveform: .sine)
        players[.error] = makePlayer(startHz: 220, endHz: 180, duration: 0.19, amplitude: 0.28, waveform: .sawtooth)
    }

    private func makePlayer(
        startHz: Double,
        endHz: Double,
        duration: Double,
        amplitude: Double,
        waveform: Waveform
    ) -> AVAudioPlayer? {
        let sampleRate = 44_100
        let sampleCount = max(1, Int(Double(sampleRate) * duration))
        var pcm = [Int16](repeating: 0, count: sampleCount)
        var phase = 0.0

        for i in 0..<sampleCount {
            let t = Double(i) / Double(sampleCount)
            let freq = startHz * pow(endHz / startHz, t)
            phase += (2.0 * Double.pi * freq) / Double(sampleRate)

            let rawSample: Double
            switch waveform {
            case .sine:
                rawSample = sin(phase)
            case .triangle:
                let wrapped = (phase / (2.0 * Double.pi)).truncatingRemainder(dividingBy: 1.0)
                rawSample = 4.0 * abs(wrapped - 0.5) - 1.0
            case .sawtooth:
                let wrapped = (phase / (2.0 * Double.pi)).truncatingRemainder(dividingBy: 1.0)
                rawSample = 2.0 * wrapped - 1.0
            }

            let envelope = pow(0.004, t)
            let scaled = max(-1.0, min(1.0, rawSample * amplitude * envelope))
            pcm[i] = Int16(scaled * Double(Int16.max))
        }

        let wavData = buildWAVData(pcm: pcm, sampleRate: sampleRate)
        let player = try? AVAudioPlayer(data: wavData)
        player?.prepareToPlay()
        return player
    }

    private func buildWAVData(pcm: [Int16], sampleRate: Int) -> Data {
        let numChannels: UInt16 = 1
        let bitsPerSample: UInt16 = 16
        let byteRate = UInt32(sampleRate) * UInt32(numChannels) * UInt32(bitsPerSample / 8)
        let blockAlign = numChannels * (bitsPerSample / 8)
        let dataSize = UInt32(pcm.count * MemoryLayout<Int16>.size)
        let chunkSize = 36 + dataSize

        var data = Data()
        data.append("RIFF".data(using: .ascii)!)
        appendLE(&data, chunkSize)
        data.append("WAVE".data(using: .ascii)!)
        data.append("fmt ".data(using: .ascii)!)
        appendLE(&data, UInt32(16))
        appendLE(&data, UInt16(1)) // PCM
        appendLE(&data, numChannels)
        appendLE(&data, UInt32(sampleRate))
        appendLE(&data, byteRate)
        appendLE(&data, blockAlign)
        appendLE(&data, bitsPerSample)
        data.append("data".data(using: .ascii)!)
        appendLE(&data, dataSize)

        pcm.withUnsafeBytes { rawBuffer in
            data.append(contentsOf: rawBuffer)
        }
        return data
    }

    private func appendLE<T: FixedWidthInteger>(_ data: inout Data, _ value: T) {
        var le = value.littleEndian
        withUnsafeBytes(of: &le) { data.append(contentsOf: $0) }
    }
}
