// Turns microphone samples into 16-bit PCM chunks of about 128 ms for the voice session.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(2048);
    this.length = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.buffer[this.length++] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
      if (this.length === this.buffer.length) {
        this.port.postMessage(this.buffer.slice().buffer);
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor("voice-capture", VoiceCapture);
