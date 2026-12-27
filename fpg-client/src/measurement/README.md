# Measurement module

The application stores all geometry in canonical project units:

- `10 project units = 1 meter`
- `100 project area units = 1 square meter`

Use `length.ts` only for length or coordinate values. Use `area.ts` only for
area values. Never convert an area with a length conversion function.

UI display and input should use `formatProjectLength`, `formatProjectArea`,
`parseDisplayLength`, and `parseDisplayArea`.

Keep future API conversion separate from application state and UI code.
