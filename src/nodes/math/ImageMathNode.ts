import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { imageArithmetic, type MathOp } from '../../core/math';
import { isImage, type TRImage } from '../../model/image';

export class ImageMathNode extends BaseNode {
    readonly typeId = 'images.math';
    readonly displayName = 'Image Math';
    readonly description = 'Performs pixel-wise arithmetic, thresholds, clamping, inversion, or NaN sanitization on images.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'A', acceptsType: 'core:image' },
        { name: 'B', acceptsType: ['core:image', 'core:number'] }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Result', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        {
            name: 'operation',
            label: 'Operation',
            type: 'select',
            defaultValue: 'subtract',
            options: [
                { label: 'Add (A + B)', value: 'add' },
                { label: 'Subtract (A - B)', value: 'subtract' },
                { label: 'Multiply (A * B)', value: 'multiply' },
                { label: 'Divide (A / B)', value: 'divide' },
                { label: 'Min (min(A, B))', value: 'min' },
                { label: 'Max (max(A, B))', value: 'max' },
                { label: 'Power (A ^ B)', value: 'pow' },
                { label: 'Invert (max - A)', value: 'invert' },
                { label: 'Floor Threshold (A < B -> 0)', value: 'thresholdFloor' },
                { label: 'Ceiling Threshold (A > B -> B)', value: 'thresholdCeil' },
                { label: 'Clamp ([Min, Max])', value: 'clamp' },
                { label: 'Absolute Value (|A|)', value: 'abs' },
                { label: 'Sanitize NaN/Inf (-> B)', value: 'sanitize' }
            ]
        },
        {
            name: 'scalarB',
            label: 'Scalar B (if B not connected)',
            type: 'number',
            defaultValue: 0
        },
        {
            name: 'clampMin',
            label: 'Clamp Min',
            type: 'number',
            defaultValue: 0
        },
        {
            name: 'clampMax',
            label: 'Clamp Max',
            type: 'number',
            defaultValue: 1
        },
        {
            name: 'sanitizeNonFinite',
            label: 'Replace NaN/Inf with 0',
            type: 'boolean',
            defaultValue: true
        }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const a = inputs['A'] as TRImage;
        if (!isImage(a)) return {};

        const bInput = inputs['B'];
        let b: TRImage | number;
        if (isImage(bInput)) {
            b = bInput;
        } else if (typeof bInput === 'number') {
            b = bInput;
        } else {
            b = Number(properties['scalarB']) || 0;
        }

        const op = String(properties['operation'] || 'subtract') as MathOp;
        const clampMin = Number(properties['clampMin'] ?? 0);
        const clampMax = Number(properties['clampMax'] ?? 1);
        const sanitizeNonFinite = properties['sanitizeNonFinite'] !== false;

        try {
            const result = imageArithmetic(a, b, op, { clampMin, clampMax, sanitizeNonFinite });
            return { Result: result };
        } catch (err) {
            console.error('ImageMathNode error:', err);
            return {};
        }
    }
}
