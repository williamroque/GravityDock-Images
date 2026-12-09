import { rangeOf, type TRImage } from '../model/image';
import { finiteMinMax, sampleFinite } from './pixels';

export type StretchKind = 'linear' | 'sqrt' | 'log' | 'asinh' | 'gamma' | 'soft-knee' | 'smoothstep';
export type IntervalKind = 'auto' | 'minmax' | 'percentile' | 'manual';

export interface IntervalOptions {
    lo?: number;
    hi?: number;
    pLow?: number;
    pHigh?: number;
}

export interface StretchOptions {
    gamma?: number;
    asinhQ?: number;
    knee?: number;
    roll?: number;
    blackpoint?: number;
}

export function stretchFn(kind: StretchKind, gammaOrOptions: number | StretchOptions = 2.2): (t: number) => number {
    const opts: StretchOptions = typeof gammaOrOptions === 'number'
        ? { gamma: gammaOrOptions }
        : gammaOrOptions;
    const gamma = opts.gamma || 2.2;
    const q = Math.max(1e-6, opts.asinhQ ?? 10);
    const knee = Math.max(0, Math.min(1, opts.knee ?? 0.6));
    const roll = Math.max(1e-6, opts.roll ?? 0.25);
    const blackpoint = Math.max(0, Math.min(1, opts.blackpoint ?? 0.02));

    switch (kind) {
        case 'sqrt': return (t) => Math.sqrt(t);
        case 'log': return (t) => Math.log1p(1000 * t) / Math.log1p(1000);
        case 'asinh': {
            const denom = Math.asinh(q);
            return (t) => Math.asinh(q * t) / denom;
        }
        case 'gamma': return (t) => Math.pow(t, 1 / gamma);
        case 'soft-knee': return (t) => {
            if (t <= knee) return t;
            const u = (t - knee) / roll;
            const y = knee + roll * (1 - 1 / (1 + u));
            return y < 0 ? 0 : y > 1 ? 1 : y;
        };
        case 'smoothstep': return (t) => {
            const u = (t - blackpoint) / roll;
            const c = u < 0 ? 0 : u > 1 ? 1 : u;
            return c * c * (3 - 2 * c);
        };
        default: return (t) => t;
    }
}

function percentileInterval(image: TRImage, pLow: number, pHigh: number): [number, number] | undefined {
    const sample = sampleFinite(image, 262144);
    if (sample.length === 0) return undefined;
    const sorted = Float32Array.from(sample).sort();
    const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p / 100 * (sorted.length - 1))))];
    return [at(pLow), at(pHigh)];
}

export function resolveInterval(image: TRImage, kind: IntervalKind, options: IntervalOptions = {}): [number, number] {
    let result: [number, number] | undefined;
    if (kind === 'manual') {
        result = [options.lo ?? 0, options.hi ?? 1];
    } else if (kind === 'minmax') {
        result = finiteMinMax(image);
    } else if (kind === 'percentile') {
        result = percentileInterval(image, options.pLow ?? 0.5, options.pHigh ?? 99.5);
    } else {
        const nominal = image.dtype === 'uint8' ? [0, 255] as [number, number] : image.range ?? undefined;
        result = nominal ?? percentileInterval(image, 0.5, 99.5) ?? rangeOf(image);
    }
    if (!result) return [0, 1];
    if (result[1] <= result[0]) return [result[0], result[0] + 1];
    return result;
}
