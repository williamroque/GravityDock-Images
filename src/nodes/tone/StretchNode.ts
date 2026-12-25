import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { resolveInterval, stretchFn, type IntervalKind, type StretchKind } from '../../core/scale';
import {
    allocate,
    createImage,
    isImage,
    modelHasAlpha,
    modelIsColor,
    type TRImage
} from '../../model/image';

export class StretchNode extends BaseNode {
    readonly typeId = 'images.stretch';
    readonly displayName = 'Stretch';
    readonly description = 'Applies a tonal stretch curve (linear, sqrt, log, asinh, gamma, soft-knee, or smoothstep) to an image.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Image', acceptsType: 'core:image' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        {
            name: 'stretch',
            label: 'Stretch Function',
            type: 'select',
            defaultValue: 'asinh',
            options: [
                { label: 'Linear', value: 'linear' },
                { label: 'Square Root', value: 'sqrt' },
                { label: 'Logarithmic', value: 'log' },
                { label: 'Inverse Hyperbolic Sine (Asinh)', value: 'asinh' },
                { label: 'Gamma', value: 'gamma' },
                { label: 'Soft Knee (Highlight Roll-off)', value: 'soft-knee' },
                { label: 'Smoothstep (Blackpoint Roll-off)', value: 'smoothstep' }
            ]
        },
        {
            name: 'applyTo',
            label: 'Apply To (Color Images)',
            type: 'select',
            defaultValue: 'luminance',
            options: [
                { label: 'Luminance (Preserve Color)', value: 'luminance' },
                { label: 'Per-Channel (Independent)', value: 'per-channel' }
            ]
        },
        {
            name: 'interval',
            label: 'Interval',
            type: 'select',
            defaultValue: 'percentile',
            options: [
                { label: 'Percentile (0.5% - 99.5%)', value: 'percentile' },
                { label: 'Min / Max', value: 'minmax' },
                { label: 'Auto (Range)', value: 'auto' },
                { label: 'Manual', value: 'manual' }
            ]
        },
        { name: 'pLow', label: 'Percentile Low', type: 'number', defaultValue: 0.5, min: 0, step: 0.1 },
        { name: 'pHigh', label: 'Percentile High', type: 'number', defaultValue: 99.5, min: 0, step: 0.1 },
        { name: 'lo', label: 'Manual Low', type: 'number', defaultValue: 0 },
        { name: 'hi', label: 'Manual High', type: 'number', defaultValue: 1 },
        { name: 'asinhQ', label: 'Asinh Softening (Q)', type: 'number', defaultValue: 10, min: 0.1, step: 0.5 },
        { name: 'gamma', label: 'Gamma', type: 'number', defaultValue: 2.2, min: 0.1, step: 0.1 },
        { name: 'knee', label: 'Soft Knee Threshold', type: 'number', defaultValue: 0.6, min: 0, max: 1, step: 0.05 },
        { name: 'blackpoint', label: 'Blackpoint (Smoothstep)', type: 'number', defaultValue: 0.02, min: 0, max: 1, step: 0.01 },
        { name: 'roll', label: 'Roll-off Width', type: 'number', defaultValue: 0.25, min: 0.001, step: 0.01 },
        {
            name: 'outputType',
            label: 'Output Type',
            type: 'select',
            defaultValue: 'float32',
            options: [
                { label: 'float32 (0.0 .. 1.0)', value: 'float32' },
                { label: 'uint8 (0 .. 255)', value: 'uint8' },
                { label: 'uint16 (0 .. 65535)', value: 'uint16' }
            ]
        }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const image = inputs['Image'] as TRImage;
        if (!isImage(image)) return {};

        const kind = String(properties['stretch'] || 'asinh') as StretchKind;
        const applyTo = String(properties['applyTo'] || 'luminance');
        const intervalKind = String(properties['interval'] || 'percentile') as IntervalKind;
        const gamma = Number(properties['gamma']) || 2.2;
        const asinhQ = Number(properties['asinhQ'] ?? 10);
        const knee = Number(properties['knee'] ?? 0.6);
        const blackpoint = Number(properties['blackpoint'] ?? 0.02);
        const roll = Number(properties['roll'] ?? 0.25);
        const outType = String(properties['outputType'] || 'float32') as 'float32' | 'uint8' | 'uint16';

        const [lo, hi] = resolveInterval(image, intervalKind, {
            lo: Number(properties['lo']),
            hi: Number(properties['hi']),
            pLow: Number(properties['pLow']),
            pHigh: Number(properties['pHigh'])
        });

        const span = hi - lo || 1;
        const fn = stretchFn(kind, { gamma, asinhQ, knee, blackpoint, roll });

        const { width, height, channels, data } = image;
        const outData = allocate(outType, data.length);
        const maxVal = outType === 'uint8' ? 255 : outType === 'uint16' ? 65535 : 1;
        const hasAlpha = modelHasAlpha(image.model);
        const isColor = modelIsColor(image.model);
        const alphaIdx = hasAlpha ? channels - 1 : -1;

        if (isColor && applyTo === 'luminance') {
            const pixelCount = width * height;
            for (let p = 0; p < pixelCount; p++) {
                const idx = p * channels;
                const rRaw = data[idx];
                const gRaw = data[idx + 1];
                const bRaw = data[idx + 2];

                const rN = rRaw === rRaw ? Math.max(0, Math.min(1, (rRaw - lo) / span)) : 0;
                const gN = gRaw === gRaw ? Math.max(0, Math.min(1, (gRaw - lo) / span)) : 0;
                const bN = bRaw === bRaw ? Math.max(0, Math.min(1, (bRaw - lo) / span)) : 0;

                const lum = 0.2126 * rN + 0.7152 * gN + 0.0722 * bN;
                const lumNew = fn(lum);
                const gain = lumNew / (lum + 1e-8);

                const rOut = Math.max(0, Math.min(1, rN * gain));
                const gOut = Math.max(0, Math.min(1, gN * gain));
                const bOut = Math.max(0, Math.min(1, bN * gain));

                outData[idx] = outType === 'float32' ? rOut : Math.round(rOut * maxVal);
                outData[idx + 1] = outType === 'float32' ? gOut : Math.round(gOut * maxVal);
                outData[idx + 2] = outType === 'float32' ? bOut : Math.round(bOut * maxVal);

                if (hasAlpha) {
                    const aRaw = data[idx + alphaIdx];
                    const aNorm = aRaw === aRaw ? Math.max(0, Math.min(1, aRaw / (image.dtype === 'uint8' ? 255 : image.dtype === 'uint16' ? 65535 : 1))) : 1;
                    outData[idx + alphaIdx] = outType === 'float32' ? aNorm : Math.round(aNorm * maxVal);
                }
            }
        } else {
            for (let i = 0; i < data.length; i++) {
                if (hasAlpha && i % channels === alphaIdx) {
                    const aRaw = data[i];
                    const aNorm = aRaw === aRaw ? Math.max(0, Math.min(1, aRaw / (image.dtype === 'uint8' ? 255 : image.dtype === 'uint16' ? 65535 : 1))) : 1;
                    outData[i] = outType === 'float32' ? aNorm : Math.round(aNorm * maxVal);
                    continue;
                }
                const v = data[i];
                if (v !== v) {
                    outData[i] = 0;
                    continue;
                }
                const norm = (v - lo) / span;
                const clamped = norm < 0 ? 0 : norm > 1 ? 1 : norm;
                const stretched = fn(clamped);
                outData[i] = outType === 'float32' ? stretched : Math.round(stretched * maxVal);
            }
        }

        const stretchedImage = createImage({
            width,
            height,
            model: image.model,
            dtype: outType,
            data: outData,
            range: [0, maxVal],
            meta: {
                ...image.meta,
                history: [...image.meta.history, `Stretched (${kind}, interval=[${lo.toFixed(2)}, ${hi.toFixed(2)}])`]
            }
        });

        return { Image: stretchedImage };
    }
}
