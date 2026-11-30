type LowEnd={frames:number;fps:number;onsets:Float32Array};
const TAU=Math.PI*2;
export function createKickPulse({ frames, fps, onsets }:LowEnd) {
    const hits:{time:number;strength:number}[] = [];
    const minimumAttack = 0.021;
    for (let frame = 5; frame < frames - 1; frame++) {
        const attack = onsets[frame];
        if (attack <= minimumAttack) continue;

        const hit = {
            time: frame / fps - 0.022,
            strength: Math.min(1, ((attack - minimumAttack) / 0.065) ** 0.77),
        };
        const previous = hits.at(-1);
        if (!previous || hit.time - previous.time >= 0.14) hits.push(hit);
        else if (hit.strength > previous.strength) hits[hits.length - 1] = hit;
    }

    return (seconds:number) => {
        let first = 0, last = hits.length;
        while (first < last) {
            const middle = (first + last) >> 1;
            if (hits[middle].time <= seconds) first = middle + 1;
            else last = middle;
        }

        let pulse = 0;
        for (let index = first - 1; index >= 0; index--) {
            const hit = hits[index];
            const age = seconds - hit.time;
            if (age >= 0.34) break;
            const attack = Math.min(1, age / 0.047);
            const release = Math.min(1, (0.34 - age) / 0.293);
            const envelope = attack * attack * (3 - 2 * attack) * release ** 2.2;
            pulse = Math.max(pulse, hit.strength * envelope);
        }
        return pulse;
    };
}

export function createBeatTracker({ frames, fps, onsets }:LowEnd) {
    // Measure how consistently low-frequency attacks fall on a candidate beat grid.
    function fit(bpm:number, first:number, last:number) {
        const angle = TAU * bpm / (60 * fps);
        const stepX = Math.cos(angle), stepY = Math.sin(angle);
        let x = 1, y = 0, real = 0, imaginary = 0, real2 = 0, imaginary2 = 0, energy = 0;
        for (let i = first; i < last; i++) {
            const hit = onsets[i];
            real += hit * x;
            imaginary += hit * y;
            real2 += hit * (x * x - y * y);
            imaginary2 += hit * 2 * x * y;
            energy += hit;
            const nextX = x * stepX - y * stepY;
            y = x * stepY + y * stepX;
            x = nextX;
        }
        return { bpm, phase: Math.atan2(imaginary, real) / TAU + first * bpm / (60 * fps),
            confidence: (Math.hypot(real, imaginary) + 0.30 * Math.hypot(real2, imaginary2)) / Math.max(1e-8, energy) };
    }

    let reference = { bpm: 90, phase: 0, confidence: 0 };
    // Use several steady sections to establish the tempo and avoid half/double-time ambiguity.
    for (let bpm = 65; bpm <= 155; bpm += 0.5) {
        const candidate = fit(bpm, 0, frames);
        if (candidate.confidence > reference.confidence) reference = candidate;
    }
    const coarse = reference.bpm;
    for (let step = -20; step <= 20; step++) {
        const candidate = fit(coarse + step * 0.025, 0, frames);
        if (candidate.confidence > reference.confidence) reference = candidate;
    }

    const wrapBeat = (value:number) => value - Math.round(value);
    const corrections = new Map<number,number>();
    const interval = 4;
    function phaseCorrection(slot:number) {
        if (corrections.has(slot)) return corrections.get(slot)!;
        const center = slot * interval;
        const first = Math.max(0, Math.round((center - 9) * fps));
        const last = Math.min(frames, Math.round((center + 6) * fps));
        const local = fit(reference.bpm, first, last);
        const confidence = Math.max(0, Math.min(1, (local.confidence - 0.15) / 0.20));
        const correction = Math.max(-0.18, Math.min(0.18, wrapBeat(reference.phase - local.phase))) * confidence;
        corrections.set(slot, correction);
        return correction;
    }

    return {
        bpm: reference.bpm,
        beatAt(seconds:number) {
            const step = Math.max(0, seconds) / interval;
            const slot = Math.floor(step);
            const fraction = step - slot;
            const smooth = fraction * fraction * (3 - 2 * fraction);
            const correction = phaseCorrection(slot) * (1 - smooth) + phaseCorrection(slot + 1) * smooth;
            return Math.max(0, seconds * reference.bpm / 60 - reference.phase + correction);
        },
    };
}

