import { describe, expect, it } from 'bun:test';

import { dereference } from './dereference';
import type { Filesystem } from './types';

const errorResponses = {
    components: {
        responses: {
            InternalServerErrorResponse: {
                description: 'Internal server error',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/Error' },
                    },
                },
            },
        },
        schemas: {
            Error: {
                type: 'object',
                properties: { message: { type: 'string' } },
            },
        },
    },
};

const spec = {
    openapi: '3.0.3',
    info: { title: 'Test', version: '1.0.0' },
    paths: {
        '/users': {
            get: {
                responses: {
                    '500': {
                        $ref: '../error-responses.json#/components/responses/InternalServerErrorResponse',
                    },
                },
            },
        },
    },
};

describe('#dereference', () => {
    it('resolves external refs into a shared components file in another folder', async () => {
        const filesystem: Filesystem = [
            {
                dir: 'openapi/specs',
                filename: 'spec.json',
                isEntrypoint: true,
                references: ['../error-responses.json'],
                specification: structuredClone(spec),
            },
            {
                dir: 'openapi',
                filename: 'error-responses.json',
                isEntrypoint: false,
                references: [],
                specification: structuredClone(errorResponses),
            },
        ];

        const result = await dereference(filesystem);
        expect(result.errors).toEqual([]);

        const response = (result.schema as typeof spec).paths['/users'].get.responses['500'] as {
            description?: string;
            content?: Record<string, { schema?: unknown }>;
        };
        expect(response.description).toBe('Internal server error');
        expect(response.content?.['application/json']?.schema).toEqual({
            type: 'object',
            properties: { message: { type: 'string' } },
        });
        // The caller's filesystem is left untouched.
        expect(filesystem[0]?.specification.paths['/users'].get.responses['500']).toEqual({
            $ref: '../error-responses.json#/components/responses/InternalServerErrorResponse',
        });
    });

    it('resolves external refs when entry filenames already contain their path', async () => {
        const filesystem: Filesystem = [
            {
                dir: 'openapi/specs',
                filename: 'openapi/specs/spec.json',
                isEntrypoint: true,
                references: [],
                specification: structuredClone(spec),
            },
            {
                dir: 'openapi',
                filename: 'openapi/error-responses.json',
                isEntrypoint: false,
                references: [],
                specification: structuredClone(errorResponses),
            },
        ];

        const result = await dereference(filesystem);
        expect(result.errors).toEqual([]);
        expect(
            (result.schema as typeof spec).paths['/users'].get.responses['500']
        ).not.toHaveProperty('$ref');
    });

    it('leaves local refs and absolute URL refs untouched', async () => {
        const filesystem: Filesystem = [
            {
                dir: '.',
                filename: 'openapi.json',
                isEntrypoint: true,
                references: [],
                specification: {
                    openapi: '3.0.3',
                    info: { title: 'Test', version: '1.0.0' },
                    paths: {},
                    components: {
                        schemas: {
                            Local: { $ref: '#/components/schemas/Other' },
                            Other: { type: 'string' },
                            Remote: { $ref: 'https://example.com/remote.json' },
                        },
                    },
                },
            },
        ];

        const result = await dereference(filesystem);
        const schemas = (result.schema as any).components.schemas;
        expect(schemas.Local).toEqual({ type: 'string' });
        expect(schemas.Remote).toEqual({ $ref: 'https://example.com/remote.json' });
    });
});
