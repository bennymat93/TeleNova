import Foundation
import AVFoundation

// 11.5.0: the AI subtitle reader (web/audiofetch.js decodePack) hands the app the compressed frames of a sound that
// Gemini does not take. CoreAudio decodes AC-3 and E-AC-3 (Dolby Digital / Digital Plus) on every iPhone and iPad;
// the frames come back as 16 kHz mono 16-bit PCM, base64, for the page to wrap as WAV. DTS / TrueHD / Vorbis have no
// system decoder on iOS: the page then tries WebCodecs / the text path. Nothing is kept; runs off the main thread.
// Page side: TeleNovaNative.audioDecode({codec, rate, chan, data (base64 frames), sizes: [frame lengths]})
//            -> {rate: 16000, pcm: base64} | {error}
enum AudioDecode {
    static let maxInput = 24 * 1024 * 1024

    static func decode(_ o: [String: Any]) -> [String: Any] {
        guard let codec = o["codec"] as? String,
              let b64 = o["data"] as? String, b64.count <= maxInput * 4 / 3 + 4,
              let data = Data(base64Encoded: b64),
              let sizes = (o["sizes"] as? [Any])?.compactMap({ ($0 as? NSNumber)?.intValue }), !sizes.isEmpty,
              sizes.allSatisfy({ $0 > 0 }), sizes.reduce(0, +) <= data.count else { return ["error": "bad"] }
        let fmtID: AudioFormatID
        switch codec {
        case "ac3": fmtID = kAudioFormatAC3
        case "eac3": fmtID = kAudioFormatEnhancedAC3
        default: return ["error": "codec"]
        }
        let rate = max(8000.0, min(192000.0, (o["rate"] as? NSNumber)?.doubleValue ?? 48000))
        let chan = UInt32(max(1, min(8, (o["chan"] as? NSNumber)?.intValue ?? 2)))
        var asbd = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: fmtID, mFormatFlags: 0, mBytesPerPacket: 0,
                                               mFramesPerPacket: 1536, mBytesPerFrame: 0, mChannelsPerFrame: chan,
                                               mBitsPerChannel: 0, mReserved: 0)
        guard let inFmt = AVAudioFormat(streamDescription: &asbd),
              let outFmt = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
              let conv = AVAudioConverter(from: inFmt, to: outFmt) else { return ["error": "codec"] }
        conv.downmix = true
        let maxPacket = sizes.max() ?? 4096
        var index = 0, offset = 0
        var out = Data()
        for _ in 0..<100_000 {
            guard let ob = AVAudioPCMBuffer(pcmFormat: outFmt, frameCapacity: 16000) else { break }
            var err: NSError?
            let st = conv.convert(to: ob, error: &err) { _, status in
                if index >= sizes.count { status.pointee = .endOfStream; return nil }
                let len = sizes[index]
                let cb = AVAudioCompressedBuffer(format: inFmt, packetCapacity: 1, maximumPacketSize: maxPacket)
                data.withUnsafeBytes { raw in
                    if let base = raw.baseAddress { memcpy(cb.data, base.advanced(by: offset), len) }
                }
                cb.packetDescriptions?.pointee = AudioStreamPacketDescription(mStartOffset: 0, mVariableFramesInPacket: 0,
                                                                              mDataByteSize: UInt32(len))
                cb.packetCount = 1
                cb.byteLength = UInt32(len)
                offset += len
                index += 1
                status.pointee = .haveData
                return cb
            }
            if ob.frameLength > 0, let p = ob.int16ChannelData {
                out.append(UnsafeBufferPointer(start: p[0], count: Int(ob.frameLength)))
            }
            if st != .haveData { break }
        }
        return out.isEmpty ? ["error": "codec"] : ["rate": 16000, "pcm": out.base64EncodedString()]
    }
}
