import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { resizeBilinear } from '../../core/geometry';
import { isImage, type TRImage } from '../../model/image';

export class ResizeNode extends BaseNode {
    readonly typeId = 'images.resize';
    readonly displayName = 'Resize';
    readonly description = 'Resizes an image with bilinear interpolation, preserving aspect ratio when one dimension is 0.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Image', acceptsType: 'core:image' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        { name: 'width', label: 'Width (0 = auto)', type: 'number', defaultValue: 512, min: 0 },
        { name: 'height', label: 'Height (0 = auto)', type: 'number', defaultValue: 512, min: 0 }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const image = inputs['Image'] as TRImage;
        if (!isImage(image)) return {};

        const reqW = Math.max(0, Math.floor(Number(properties['width']) || 0));
        const reqH = Math.max(0, Math.floor(Number(properties['height']) || 0));

        let width: number;
        let height: number;

        if (reqW > 0 && reqH > 0) {
            width = reqW;
            height = reqH;
        } else if (reqW > 0) {
            width = reqW;
            height = Math.max(1, Math.round(reqW * (image.height / image.width)));
        } else if (reqH > 0) {
            height = reqH;
            width = Math.max(1, Math.round(reqH * (image.width / image.height)));
        } else {
            width = image.width;
            height = image.height;
        }

        try {
            const resized = resizeBilinear(image, width, height);
            return { Image: resized };
        } catch (err) {
            console.error('ResizeNode error:', err);
            return {};
        }
    }
}
