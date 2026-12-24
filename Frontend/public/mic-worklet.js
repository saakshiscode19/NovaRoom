// Turns microphone audio into 16 kHz, 16-bit chunks of 50 ms, the format Gemini hears.
const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 800;

class MicWorklet extends AudioWorkletProcessor {
    constructor() {
        super();
        this.step = sampleRate / TARGET_RATE;
        this.sum = 0;
        this.count = 0;
        this.position = 0;
        this.chunk = new Int16Array(CHUNK_SAMPLES);
        this.filled = 0;
    }

    process(inputs) {
        const channels = inputs[0];
        if (!channels.length) return true;

        for (let i = 0; i < channels[0].length; i++) {
            let sample = 0;
            for (const channel of channels) sample += channel[i];
            this.sum += sample / channels.length;
            this.count += 1;
            this.position += 1;

            if (this.position >= this.step) {
                this.position -= this.step;
                const value = Math.max(-1, Math.min(1, this.sum / this.count));
                this.sum = 0;
                this.count = 0;
                this.chunk[this.filled++] = value * 32767;

                if (this.filled === CHUNK_SAMPLES) {
                    this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
                    this.chunk = new Int16Array(CHUNK_SAMPLES);
                    this.filled = 0;
                }
            }
        }
        return true;
    }
}

registerProcessor("mic-worklet", MicWorklet);
