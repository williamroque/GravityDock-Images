import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import {
    extractSvgString,
    parseSvgDocument,
    resolveDimensions,
    serializeSvgDocument
} from '../../svg/svgUtils';

const SVG_NS = 'http://www.w3.org/2000/svg';

export class CropSvgNode extends BaseNode {
    readonly typeId = 'images.crop-svg';
    readonly displayName = 'Crop SVG';
    readonly description = 'Crops an SVG\'s viewBox by pixel or percentage coordinates with optional overflow clipping.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'SVG', acceptsType: ['core:svg', 'svg', 'render', 'core:render', 'core:string', 'core:path', 'string'] }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'SVG', outputType: 'core:svg' },
        { name: 'Render', outputType: 'render' },
        { name: 'Content', outputType: 'core:string' }
    ];

    readonly properties: PropertyDefinition[] = [
        {
            name: 'units',
            label: 'Units',
            type: 'select',
            defaultValue: 'viewbox',
            options: [
                { label: 'ViewBox / Pixels', value: 'viewbox' },
                { label: 'Percentage (%)', value: 'percent' }
            ]
        },
        { name: 'x', label: 'X (left)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'y', label: 'Y (top)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'width', label: 'Width (0 = remaining)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'height', label: 'Height (0 = remaining)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'clipContent', label: 'Clip overflow content', type: 'boolean', defaultValue: true }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const raw = inputs['SVG'] ?? inputs['Render'] ?? inputs['Input'] ?? (inputs && Object.values(inputs)[0]);
        const svgString = await extractSvgString(raw);
        if (!svgString) return {};

        const { doc, svgEl } = parseSvgDocument(svgString);
        const { width: origW, height: origH, viewBox: origVb } = resolveDimensions(svgEl);
        const vb = origVb || { x: 0, y: 0, width: origW, height: origH };
        if (vb.width <= 0 || vb.height <= 0) return {};

        const isPercent = properties['units'] === 'percent';
        const rawX = Math.max(0, Number(properties['x']) || 0);
        const rawY = Math.max(0, Number(properties['y']) || 0);
        const rawW = Math.max(0, Number(properties['width']) || 0);
        const rawH = Math.max(0, Number(properties['height']) || 0);

        const relX = Math.min(vb.width, isPercent ? (rawX / 100) * vb.width : rawX);
        const relY = Math.min(vb.height, isPercent ? (rawY / 100) * vb.height : rawY);
        const maxW = Math.max(0, vb.width - relX);
        const maxH = Math.max(0, vb.height - relY);

        const targetW = rawW > 0 ? (isPercent ? (rawW / 100) * vb.width : rawW) : maxW;
        const targetH = rawH > 0 ? (isPercent ? (rawH / 100) * vb.height : rawH) : maxH;

        const cropW = Math.max(1e-6, Math.min(maxW, targetW));
        const cropH = Math.max(1e-6, Math.min(maxH, targetH));
        const cropX = vb.x + relX;
        const cropY = vb.y + relY;

        if (properties['clipContent'] !== false) {
            const clipId = `gd-crop-${Math.random().toString(36).slice(2, 10)}`;
            const clipPath = doc.createElementNS(SVG_NS, 'clipPath');
            clipPath.setAttribute('id', clipId);

            const clipRect = doc.createElementNS(SVG_NS, 'rect');
            clipRect.setAttribute('x', String(cropX));
            clipRect.setAttribute('y', String(cropY));
            clipRect.setAttribute('width', String(cropW));
            clipRect.setAttribute('height', String(cropH));
            clipPath.appendChild(clipRect);

            let defs = Array.from(svgEl.children).find(el => el.tagName.toLowerCase() === 'defs');
            if (!defs) {
                defs = doc.createElementNS(SVG_NS, 'defs');
                svgEl.insertBefore(defs, svgEl.firstChild);
            }
            defs.appendChild(clipPath);

            // Keep <defs> and <style> outside the clipped group so selectors and url(#...) references stay intact.
            const g = doc.createElementNS(SVG_NS, 'g');
            g.setAttribute('clip-path', `url(#${clipId})`);
            for (const child of Array.from(svgEl.childNodes)) {
                if (child.nodeType === 1) {
                    const tag = (child as Element).tagName.toLowerCase();
                    if (tag === 'defs' || tag === 'style') continue;
                }
                g.appendChild(child);
            }
            svgEl.appendChild(g);
        }

        svgEl.setAttribute('viewBox', `${cropX} ${cropY} ${cropW} ${cropH}`);

        const scaleX = origW / vb.width;
        const scaleY = origH / vb.height;
        svgEl.setAttribute('width', String(Math.max(1, Math.round(cropW * scaleX))));
        svgEl.setAttribute('height', String(Math.max(1, Math.round(cropH * scaleY))));

        const finalSvg = serializeSvgDocument(svgEl);
        const renderData = { type: 'core:svg', content: finalSvg };

        return {
            SVG: renderData,
            Render: renderData,
            Content: finalSvg
        };
    }
}
