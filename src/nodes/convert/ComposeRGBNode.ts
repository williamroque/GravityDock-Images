import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { composeRgb, type ComposeMode } from '../../core/compose';
import { isImage, type TRImage } from '../../model/image';

export class ComposeRGBNode extends BaseNode {
    readonly typeId = 'images.compose-rgb';
    readonly displayName = 'Compose RGB';
    readonly description = 'Combines red, green, blue, and optional alpha images into a single color image using linear or Lupton asinh mode.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'R', acceptsType: 'core:image' },
        { name: 'G', acceptsType: 'core:image' },
        { name: 'B', acceptsType: 'core:image' },
        { name: 'A', acceptsType: 'core:image' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        {
            name: 'mode',
            label: 'Composition Mode',
            type: 'select',
            defaultValue: 'linear',
            options: [
                { label: 'Linear (Scale + Pedestal)', value: 'linear' },
                { label: 'Lupton Asinh (Color-Preserving)', value: 'lupton-asinh' }
            ]
        },
        { name: 'rScale', label: 'Red Scale', type: 'number', defaultValue: 1, step: 0.1 },
        { name: 'gScale', label: 'Green Scale', type: 'number', defaultValue: 1, step: 0.1 },
        { name: 'bScale', label: 'Blue Scale', type: 'number', defaultValue: 1, step: 0.1 },
        { name: 'pedestal', label: 'Pedestal (m)', type: 'number', defaultValue: 0, step: 0.01 },
        { name: 'asinhQ', label: 'Lupton Asinh Q', type: 'number', defaultValue: 20, min: 0.1, step: 1 },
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
        const r = isImage(inputs['R']) ? (inputs['R'] as TRImage) : undefined;
        const g = isImage(inputs['G']) ? (inputs['G'] as TRImage) : undefined;
        const b = isImage(inputs['B']) ? (inputs['B'] as TRImage) : undefined;
        const a = isImage(inputs['A']) ? (inputs['A'] as TRImage) : undefined;

        if (!r && !g && !b) return {};

        try {
            const image = composeRgb(
                { r, g, b, a },
                {
                    mode: String(properties['mode'] || 'linear') as ComposeMode,
                    rScale: Number(properties['rScale'] ?? 1),
                    gScale: Number(properties['gScale'] ?? 1),
                    bScale: Number(properties['bScale'] ?? 1),
                    pedestal: Number(properties['pedestal'] ?? 0),
                    asinhQ: Number(properties['asinhQ'] ?? 20),
                    outputType: String(properties['outputType'] || 'float32') as 'float32' | 'uint8' | 'uint16'
                }
            );
            return { Image: image };
        } catch (err) {
            console.error('ComposeRGBNode error:', err);
            return {};
        }
    }
}
