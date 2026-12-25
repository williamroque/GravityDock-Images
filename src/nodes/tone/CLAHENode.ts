import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { applyClahe } from '../../core/clahe';
import { isImage, type TRImage } from '../../model/image';

export class CLAHENode extends BaseNode {
    readonly typeId = 'images.clahe';
    readonly displayName = 'CLAHE';
    readonly description = 'Enhances local image contrast using Contrast Limited Adaptive Histogram Equalization.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Image', acceptsType: 'core:image' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        { name: 'clipLimit', label: 'Clip Limit', type: 'number', defaultValue: 2.0, min: 0, step: 0.1 },
        { name: 'tilesX', label: 'Tiles X', type: 'number', defaultValue: 8, min: 1, step: 1 },
        { name: 'tilesY', label: 'Tiles Y', type: 'number', defaultValue: 8, min: 1, step: 1 },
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
            name: 'bins',
            label: 'Histogram Bins',
            type: 'select',
            defaultValue: '256',
            options: [
                { label: '256 (8-bit)', value: '256' },
                { label: '4096 (12-bit)', value: '4096' }
            ]
        },
        {
            name: 'outputType',
            label: 'Output Type',
            type: 'select',
            defaultValue: 'preserve',
            options: [
                { label: 'Preserve Input Type', value: 'preserve' },
                { label: 'float32 (0.0 .. 1.0)', value: 'float32' },
                { label: 'uint8 (0 .. 255)', value: 'uint8' },
                { label: 'uint16 (0 .. 65535)', value: 'uint16' }
            ]
        }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const image = inputs['Image'] as TRImage;
        if (!isImage(image)) return {};

        try {
            const result = applyClahe(image, {
                clipLimit: Number(properties['clipLimit'] ?? 2.0),
                tilesX: Number(properties['tilesX'] ?? 8),
                tilesY: Number(properties['tilesY'] ?? 8),
                applyTo: String(properties['applyTo'] || 'luminance') as 'luminance' | 'per-channel',
                bins: Number(properties['bins'] ?? 256),
                outputType: String(properties['outputType'] || 'preserve') as 'preserve' | 'float32' | 'uint8' | 'uint16'
            });
            return { Image: result };
        } catch (err) {
            console.error('CLAHENode error:', err);
            return {};
        }
    }
}
