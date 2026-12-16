---
"@gitbook/openapi-parser": patch
---

Resolve external `$ref`s that point into a shared components file in another folder when dereferencing a multi-file OpenAPI filesystem, instead of reporting them as not found and dropping the referenced response or schema.
