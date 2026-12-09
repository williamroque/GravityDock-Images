import {
    allocate,
    createImage,
    isFloatDType,
    modelHasAlpha,
    rangeOf,
    type TRImage
} from '../model/image';

export type MathOp =
    | 'add'
    | 'subtract'
    | 'multiply'
    | 'divide'
    | 'min'
    | 'max'
    | 'pow'
    | 'invert'
    | 'thresholdFloor'
    | 'thresholdCeil'
    | 'clamp'
    | 'abs'
    | 'sanitize';

export interface MathOptions {
    clampMin?: number;
    clampMax?: number;
    sanitizeNonFinite?: boolean;
}

export function imageArithmetic(
    a: TRImage,
    b: TRImage | number,
    op: MathOp,
    options: MathOptions = {}
): TRImage {
    const isScalar = typeof b === 'number';
    const bImg = isScalar ? null : (b as TRImage);

    if (bImg) {
        if (a.width !== bImg.width || a.height !== bImg.height) {
            throw new Error('Images must have identical dimensions for arithmetic operations.');
        }
        if (a.channels !== bImg.channels && bImg.channels !== 1) {
            throw new Error('Image B must have the same channel count as A or be single-channel.');
        }
    }

    const { width, height, channels, data: dataA } = a;
    const length = dataA.length;
    const dataB = bImg ? bImg.data : null;
    const broadcastB = bImg !== null && bImg.channels === 1 && channels > 1;
    const hasAlpha = modelHasAlpha(a.model);
    const colorChannels = hasAlpha ? channels - 1 : channels;

    const useFloat =
        isFloatDType(a.dtype) ||
        (bImg !== null && isFloatDType(bImg.dtype)) ||
        (isScalar && op !== 'invert' && op !== 'abs' && !Number.isInteger(b));
    const outDType = useFloat
        ? (a.dtype === 'float64' || (bImg && bImg.dtype === 'float64') ? 'float64' : 'float32')
        : a.dtype;
    const outData = allocate(outDType, length);

    const sanitize = options.sanitizeNonFinite ?? true;
    const aRange = rangeOf(a);
    const invertMax = aRange ? aRange[1] : (isFloatDType(outDType) ? 1 : 255);
    const cMin = options.clampMin ?? 0;
    const cMax = options.clampMax ?? 1;

    for (let i = 0; i < length; i++) {
        const ch = i % channels;
        if (hasAlpha && ch === colorChannels && (op === 'invert' || op === 'clamp' || op === 'thresholdFloor' || op === 'thresholdCeil')) {
            outData[i] = dataA[i];
            continue;
        }

        const rawA = dataA[i];
        const valA = sanitize && !Number.isFinite(rawA) ? 0 : rawA;
        let valB = 0;
        if (isScalar) {
            valB = sanitize && !Number.isFinite(b as number) ? 0 : (b as number);
        } else if (dataB) {
            const bIdx = broadcastB ? Math.floor(i / channels) : i;
            const rawB = dataB[bIdx];
            valB = sanitize && !Number.isFinite(rawB) ? 0 : rawB;
        }

        let res = 0;
        switch (op) {
            case 'add':
                res = valA + valB;
                break;
            case 'subtract':
                res = valA - valB;
                break;
            case 'multiply':
                res = valA * valB;
                break;
            case 'divide':
                res = valB !== 0 ? valA / valB : 0;
                break;
            case 'min':
                res = Math.min(valA, valB);
                break;
            case 'max':
                res = Math.max(valA, valB);
                break;
            case 'pow':
                res = valA >= 0 ? Math.pow(valA, valB) : 0;
                break;
            case 'invert':
                res = invertMax - valA;
                break;
            case 'thresholdFloor':
                res = valA < valB ? 0 : valA;
                break;
            case 'thresholdCeil':
                res = valA > valB ? valB : valA;
                break;
            case 'clamp':
                res = valA < cMin ? cMin : valA > cMax ? cMax : valA;
                break;
            case 'abs':
                res = Math.abs(valA);
                break;
            case 'sanitize':
                res = Number.isFinite(rawA) ? rawA : valB;
                break;
        }

        outData[i] = sanitize && !Number.isFinite(res) ? 0 : res;
    }

    const outRange: [number, number] | undefined =
        op === 'clamp' ? [cMin, cMax] : op === 'invert' ? [0, invertMax] : undefined;

    return createImage({
        width,
        height,
        model: a.model,
        dtype: outDType,
        data: outData,
        range: outRange,
        nodata: a.nodata,
        meta: {
            ...a.meta,
            history: [...a.meta.history, `Math ${op}${isScalar ? ` (${b})` : bImg ? ' (image)' : ''}`]
        }
    });
}
