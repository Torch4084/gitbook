import {
    type DereferenceOptions,
    type ErrorObject,
    dereference as scalarDereference,
} from '@scalar/openapi-parser';

import type { Filesystem } from './types';

export type DereferenceInput = string | Filesystem | Record<string, unknown>;

export interface DereferenceResult {
    version?: '2.0' | '3.0' | '3.1' | '3.2';
    specification?: Record<string, unknown>;
    schema?: Record<string, unknown>;
    errors?: ErrorObject[];
}

/**
 * Dereference a specification or filesystem.
 *
 * Scalar matches external `$ref`s against filesystem entry filenames verbatim, so a
 * ref like `../error-responses.json#/components/responses/Error` never matches the
 * entry holding that file (`dir: 'openapi'`, `filename: 'error-responses.json'`).
 * Multi-entry filesystems are rewritten to canonical entry paths first, with each
 * relative ref resolved against the folder of the entry referencing it.
 */
export function dereference(
    value: DereferenceInput,
    options?: DereferenceOptions
): DereferenceResult {
    return scalarDereference(
        normalizeFilesystem(value) as Parameters<typeof scalarDereference>[0],
        options
    ) as DereferenceResult;
}

function normalizeFilesystem(value: DereferenceInput): DereferenceInput {
    if (!Array.isArray(value) || !value.every(isFilesystemEntry)) {
        return value;
    }

    const filesystem = value as Filesystem;
    const paths = filesystem.map((entry) => canonicalEntryPath(entry));
    const byPath = new Set(paths);
    const byFilename = new Map(
        filesystem.map((entry, index) => [entry.filename, paths[index] as string])
    );

    const clone = structuredClone(filesystem) as Filesystem;
    clone.forEach((entry, index) => {
        entry.filename = paths[index] as string;
        rewriteRefs(entry.specification, (ref) => {
            const hashIndex = ref.indexOf('#');
            const prefix = hashIndex === -1 ? ref : ref.slice(0, hashIndex);
            if (!prefix) {
                return ref;
            }
            const resolved = !isAbsoluteURL(prefix)
                ? resolveReferencePath(filesystem[index]?.dir ?? '', prefix)
                : undefined;
            const target =
                byFilename.get(prefix) ?? (resolved && byPath.has(resolved) ? resolved : undefined);
            return target ? target + (hashIndex === -1 ? '' : ref.slice(hashIndex)) : ref;
        });
    });

    return clone;
}

function isFilesystemEntry(value: unknown): value is Filesystem[number] {
    return (
        typeof value === 'object' &&
        value !== null &&
        'specification' in value &&
        typeof (value as { filename?: unknown }).filename === 'string'
    );
}

/** The path a filesystem entry is referenced by: its folder joined with its filename. */
function canonicalEntryPath(entry: Filesystem[number]): string {
    if (isAbsoluteURL(entry.filename) || entry.filename.startsWith('/')) {
        return normalizePath(entry.filename);
    }
    const dir = normalizePath(entry.dir);
    const filename = normalizePath(entry.filename);
    if (!dir || dir === '.') {
        return filename;
    }
    // Some producers already store the full path as the filename.
    return filename === dir || filename.startsWith(`${dir}/`)
        ? filename
        : normalizePath(`${dir}/${entry.filename}`);
}

function resolveReferencePath(dir: string, prefix: string): string {
    if (prefix.startsWith('/')) {
        return normalizePath(prefix);
    }
    if (isAbsoluteURL(dir)) {
        return new URL(prefix, dir.endsWith('/') ? dir : `${dir}/`).href;
    }
    return normalizePath(dir ? `${dir}/${prefix}` : prefix);
}

function isAbsoluteURL(value: string): boolean {
    return /^[a-z][a-z\d+.-]*:/i.test(value);
}

/** Normalize a `/`-separated path, collapsing `.` and `..` segments. */
function normalizePath(path: string): string {
    if (isAbsoluteURL(path)) {
        return path;
    }
    const absolute = path.startsWith('/');
    const segments: string[] = [];
    for (const segment of path.split('/')) {
        if (!segment || segment === '.') {
            continue;
        }
        if (segment === '..') {
            if (segments.length > 0 && segments[segments.length - 1] !== '..') {
                segments.pop();
            } else if (!absolute) {
                segments.push(segment);
            }
        } else {
            segments.push(segment);
        }
    }
    const joined = segments.join('/');
    return absolute ? `/${joined}` : joined || '.';
}

function rewriteRefs(
    value: unknown,
    rewrite: (ref: string) => string,
    seen = new WeakSet<object>()
): void {
    if (typeof value !== 'object' || value === null || seen.has(value)) {
        return;
    }
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
        if (key === '$ref' && typeof child === 'string') {
            (value as Record<string, unknown>)[key] = rewrite(child);
        } else {
            rewriteRefs(child, rewrite, seen);
        }
    }
}
