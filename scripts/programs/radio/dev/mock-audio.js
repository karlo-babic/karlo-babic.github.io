/**
 * A stand-in for the Web Audio AudioContext, for running the player in node:
 * every node exists, accepts any call and connects to anything; every
 * scheduling call on an audio parameter is counted in `calls`.
 */
export function mockAudio({ sampleRate = 8000 } = {}) {
    const calls = {};
    const param = () => new Proxy({ value: 0 }, {
        get: (target, key) => (key in target ? target[key] : (...args) => { calls[key] = (calls[key] ?? 0) + 1; }),
    });
    const node = () => new Proxy({ connect: to => to, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {}, onended: null }, {
        get: (target, key) => (key in target ? target[key] : (target[key] = param())),
    });
    const ctx = new Proxy({
        currentTime: 0, sampleRate, destination: node(),
        createBuffer: (channels, length, rate) => {
            const data = Array.from({ length: channels }, () => new Float32Array(length));
            return { duration: length / rate, getChannelData: c => data[c] };
        },
        createPeriodicWave: () => ({}),
    }, {
        get: (target, key) => (key in target ? target[key] : String(key).startsWith('create') ? node : undefined),
    });
    return { ctx, calls };
}
