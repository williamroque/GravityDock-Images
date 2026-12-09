import {
    allocate,
    createImage,
    modelIsColor,
    type TRImage
} from '../model/image';

export type ComposeMode = 'linear' | 'lupton-asinh';

export interface ComposeRgbOptions {
    mode?: ComposeMode;
    rScale?: number;
    gScale?: number;
    bScale?: number;
    pedestal?: number;
    asinhQ?: number;
    outputType?: 'float32' | 'uint8' | 'uint16';
}

function readScalarPixel(image: TRImage, pixelIndex: number): number {
    const ch = image.channels;
    const idx = pixelIndex * ch;
    if (modelIsColor(image.model)) {
        const r = image.data[idx];
        const g = image.data[idx + 1];
        const b = image.data[idx + 2];
        const lum = 0.2126 * (Number.isFinite(r) ? r : 0)
            + 0.7152 * (Number.isFinite(g) ? g : 0)
            + 0.0722 * (Number.isFinite(b) ? b : 0);
        return lum;
    }
    const v = image.data[idx];
    return Number.isFinite(v) ? v : 0;
}

export function composeRgb(
    bands: { r?: TRImage; g?: TRImage; b?: TRImage; a?: TRImage },
    options: ComposeRgbOptions = {}
): TRImage {
    const ref = bands.r ?? bands.g ?? bands.b;
    if (!ref) {
        throw new Error('At least one of R, G, or B inputs must be connected.');
    }

    const { width, height } = ref;
    for (const band of [bands.r, bands.g, bands.b, bands.a]) {
        if (band && (band.width !== width || band.height !== height)) {
            throw new Error(`All input bands must have identical dimensions (${width}x${height}).`);
        }
    }

    const mode: ComposeMode = options.mode ?? 'linear';
    const rScale = options.rScale ?? 1;
    const gScale = options.gScale ?? 1;
    const bScale = options.bScale ?? 1;
    const pedestal = options.pedestal ?? 0;
    const q = Math.max(1e-6, options.asinhQ ?? 20);
    const outType = options.outputType ?? 'float32';

    const hasAlpha = Boolean(bands.a);
    const model = hasAlpha ? 'rgba' : 'rgb';
    const outChannels = hasAlpha ? 4 : 3;
    const pixelCount = width * height;
    const outData = allocate(outType, pixelCount * outChannels);
    const maxVal = outType === 'uint8' ? 255 : outType === 'uint16' ? 65535 : 1;

    const activeBandCount = (bands.r ? 1 : 0) + (bands.g ? 1 : 0) + (bands.b ? 1 : 0);
    const sqrtQ = Math.sqrt(q);

    for (let p = 0; p < pixelCount; p++) {
        const rRaw = bands.r ? readScalarPixel(bands.r, p) : 0;
        const gRaw = bands.g ? readScalarPixel(bands.g, p) : 0;
        const bRaw = bands.b ? readScalarPixel(bands.b, p) : 0;

        let rOut: number;
        let gOut: number;
        let bOut: number;

        if (mode === 'lupton-asinh') {
            const rS = Math.max(0, rRaw * rScale + pedestal);
            const gS = Math.max(0, gRaw * gScale + pedestal);
            const bS = Math.max(0, bRaw * bScale + pedestal);
            const intensity = (rS + gS + bS) / activeBandCount;
            const stretchedI = Math.asinh(q * intensity) / sqrtQ;
            const gain = stretchedI / (intensity + 1e-6);
            rOut = rS * gain;
            gOut = gS * gain;
            bOut = bS * gain;
        } else {
            rOut = rRaw * rScale + pedestal;
            gOut = gRaw * gScale + pedestal;
            bOut = bRaw * bScale + pedestal;
        }

        const rClamped = rOut < 0 ? 0 : rOut > 1 ? 1 : rOut;
        const gClamped = gOut < 0 ? 0 : gOut > 1 ? 1 : gOut;
        const bClamped = bOut < 0 ? 0 : bOut > 1 ? 1 : bOut;

        const outIdx = p * outChannels;
        outData[outIdx] = outType === 'float32' ? rClamped : Math.round(rClamped * maxVal);
        outData[outIdx + 1] = outType === 'float32' ? gClamped : Math.round(gClamped * maxVal);
        outData[outIdx + 2] = outType === 'float32' ? bClamped : Math.round(bClamped * maxVal);

        if (hasAlpha && bands.a) {
            const aVal = readScalarPixel(bands.a, p);
            const aNorm = aVal < 0 ? 0 : aVal > 1 ? 1 : aVal;
            outData[outIdx + 3] = outType === 'float32' ? aNorm : Math.round(aNorm * maxVal);
        }
    }

    return createImage({
        width,
        height,
        model,
        dtype: outType,
        data: outData,
        range: [0, maxVal],
        meta: {
            ...ref.meta,
            history: [...ref.meta.history, `Composed ${model.toUpperCase()} (${mode})`]
        }
    });
}
