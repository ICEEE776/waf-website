/* A tiny JSON-Schema checker for tool arguments (type, required, enum, range, length,
   additionalProperties:false). Returns an error string the agent can read and fix, or null. */

export function validate(schema, value, path = "args") {
  if (schema.anyOf) {
    const errs = schema.anyOf.map((s) => validate(s, value, path));
    return errs.some((e) => e === null) ? null : errs[0];
  }
  const t = schema.type;
  if (value === null || value === undefined) return t === "null" ? null : `${path} is required`;
  if (t === "object") {
    if (typeof value !== "object" || Array.isArray(value)) return `${path} must be an object`;
    for (const k of schema.required ?? []) if (value[k] === undefined || value[k] === null) return `${path}.${k} is required`;
    for (const k of Object.keys(value)) {
      if (!schema.properties?.[k]) {
        if (schema.additionalProperties === false) return `${path}.${k} is not allowed`;
        continue;
      }
      if (value[k] === undefined || value[k] === null) continue;
      const e = validate(schema.properties[k], value[k], `${path}.${k}`);
      if (e) return e;
    }
    return null;
  }
  if (t === "string") {
    if (typeof value !== "string") return `${path} must be a string`;
    if (schema.maxLength && value.length > schema.maxLength) return `${path} is too long`;
    if (schema.minLength && value.trim().length < schema.minLength) return `${path} is too short`;
    if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of: ${schema.enum.join(", ")}`;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${path} has the wrong format`;
    return null;
  }
  if (t === "number" || t === "integer") {
    if (typeof value !== "number" || !Number.isFinite(value)) return `${path} must be a number`;
    if (t === "integer" && !Number.isInteger(value)) return `${path} must be a whole number`;
    if (schema.minimum !== undefined && value < schema.minimum) return `${path} must be >= ${schema.minimum}`;
    if (schema.maximum !== undefined && value > schema.maximum) return `${path} must be <= ${schema.maximum}`;
    return null;
  }
  if (t === "array") {
    if (!Array.isArray(value)) return `${path} must be an array`;
    if (schema.maxItems && value.length > schema.maxItems) return `${path} has too many items`;
    for (const [i, v] of value.entries()) {
      const e = validate(schema.items ?? {}, v, `${path}[${i}]`);
      if (e) return e;
    }
    return null;
  }
  if (t === "boolean") return typeof value === "boolean" ? null : `${path} must be true or false`;
  return null;
}
