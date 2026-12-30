import AVFoundation
import Foundation
import Speech

func emit(_ dict: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict),
       let line = String(data: data, encoding: .utf8) {
        print(line)
        fflush(stdout)
    }
}

final class DictationController {
    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var lastTranscript = ""
    private var stopped = false

    func start() {
        SFSpeechRecognizer.requestAuthorization { authStatus in
            DispatchQueue.main.async {
                guard authStatus == .authorized else {
                    let msg: String
                    switch authStatus {
                    case .denied:
                        msg = "Speech recognition permission denied. Enable it in System Settings → Privacy & Security → Speech Recognition."
                    case .restricted:
                        msg = "Speech recognition is restricted on this Mac."
                    default:
                        msg = "Speech recognition is not authorized."
                    }
                    emit(["type": "error", "error": msg])
                    exit(1)
                }
                self.beginAudioSession()
            }
        }
    }

    private func beginAudioSession() {
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current)
            ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
            emit(["type": "error", "error": "Speech recognizer unavailable for this locale."])
            exit(1)
        }
        guard recognizer.isAvailable else {
            emit(["type": "error", "error": "Speech recognition is temporarily unavailable."])
            exit(1)
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if #available(macOS 13.0, *) {
            request.addsPunctuation = true
        }
        self.recognitionRequest = request

        let inputNode = audioEngine.inputNode
        let recordingFormat = inputNode.outputFormat(forBus: 0)
        inputNode.removeTap(onBus: 0)
        var frameCounter = 0
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { [weak self] buffer, _ in
            self?.recognitionRequest?.append(buffer)
            frameCounter += 1
            // Throttle level events (~15-20 fps) to keep stdout light
            if frameCounter % 3 == 0, let channelData = buffer.floatChannelData?[0] {
                let count = Int(buffer.frameLength)
                if count > 0 {
                    var sum: Float = 0
                    for i in 0..<count {
                        let s = channelData[i]
                        sum += s * s
                    }
                    let rms = sqrt(sum / Float(count))
                    let level = max(0.0, min(1.0, rms * 14.0))
                    emit(["type": "level", "value": level])
                }
            }
        }

        audioEngine.prepare()
        do {
            try audioEngine.start()
        } catch {
            emit(["type": "error", "error": "Could not start microphone: \(error.localizedDescription)"])
            exit(1)
        }

        emit(["type": "ready"])

        recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self = self else { return }
            if let result = result {
                let text = result.bestTranscription.formattedString
                self.lastTranscript = text
                if result.isFinal {
                    emit(["type": "final", "text": text])
                    self.shutdown()
                    return
                } else {
                    emit(["type": "partial", "text": text])
                }
            }
            if let error = error {
                if !self.stopped {
                    // Ignore cancellation noise when user clicks Done
                    let nsErr = error as NSError
                    if nsErr.domain != "kAFAssistantErrorDomain" || (nsErr.code != 216 && nsErr.code != 1110) {
                        emit(["type": "error", "error": error.localizedDescription])
                    }
                }
                emit(["type": "final", "text": self.lastTranscript])
                self.shutdown()
            }
        }

        // Watch stdin for "stop"
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            while let line = readLine() {
                if line.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "stop" {
                    DispatchQueue.main.async {
                        self?.stop()
                    }
                    break
                }
            }
            DispatchQueue.main.async {
                self?.stop()
            }
        }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        audioEngine.stop()
        audioEngine.inputNode.removeTap(onBus: 0)
        recognitionRequest?.endAudio()

        // Allow up to 600ms for Apple's recognizer to flush the final phrase
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            emit(["type": "final", "text": self.lastTranscript])
            self.shutdown()
        }
    }

    private func shutdown() {
        audioEngine.stop()
        audioEngine.inputNode.removeTap(onBus: 0)
        recognitionTask?.cancel()
        recognitionTask = nil
        recognitionRequest = nil
        exit(0)
    }
}

let controller = DictationController()
signal(SIGTERM) { _ in
    exit(0)
}
controller.start()
RunLoop.main.run()
