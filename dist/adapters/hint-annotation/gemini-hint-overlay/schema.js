"use strict";
/**
 * adapters/hint-annotation/gemini-hint-overlay/schema.ts
 *
 * JSON schema for Gemini's responseSchema constraint — forces the model to
 * return a well-typed array of annotation instructions.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.GEMINI_HINT_OVERLAY_SCHEMA = void 0;
const coordPair = {
    type: 'array',
    items: { type: 'number' },
};
const lineSchema = {
    type: 'object',
    properties: {
        type: { type: 'string', enum: ['line'] },
        from: { ...coordPair, description: '[x, y] start point in 0-1000 normalized coordinates' },
        to: { ...coordPair, description: '[x, y] end point in 0-1000 normalized coordinates' },
    },
    required: ['type', 'from', 'to'],
};
const arrowSchema = {
    type: 'object',
    properties: {
        type: { type: 'string', enum: ['arrow'] },
        from: { ...coordPair, description: '[x, y] start point in 0-1000 normalized coordinates' },
        to: { ...coordPair, description: '[x, y] end point (arrowhead) in 0-1000 normalized coordinates' },
    },
    required: ['type', 'from', 'to'],
};
const arcSchema = {
    type: 'object',
    properties: {
        type: { type: 'string', enum: ['arc'] },
        center: { ...coordPair, description: '[x, y] arc center in 0-1000 normalized coordinates' },
        radius: { type: 'number', description: 'Arc radius in 0-1000 scale' },
        startAngle: { type: 'number', description: 'Arc start angle in degrees' },
        endAngle: { type: 'number', description: 'Arc end angle in degrees' },
    },
    required: ['type', 'center', 'radius', 'startAngle', 'endAngle'],
};
const textSchema = {
    type: 'object',
    properties: {
        type: { type: 'string', enum: ['text'] },
        position: { ...coordPair, description: '[x, y] text position in 0-1000 normalized coordinates' },
        content: { type: 'string', description: 'Text label content' },
    },
    required: ['type', 'position', 'content'],
};
exports.GEMINI_HINT_OVERLAY_SCHEMA = {
    type: 'object',
    properties: {
        annotations: {
            type: 'array',
            items: {
                anyOf: [lineSchema, arrowSchema, arcSchema, textSchema],
            },
        },
    },
    required: ['annotations'],
};
//# sourceMappingURL=schema.js.map