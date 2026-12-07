/**
 * Marks a template as CSS, so the formatter and an editor treat it as CSS.
 * @param strings The template's text.
 * @param values The values between the text.
 * @returns The text as written.
 */
export const css = (strings: TemplateStringsArray, ...values: unknown[]) =>
  String.raw({ raw: strings }, ...values);
