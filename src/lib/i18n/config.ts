/**
 * Internationalisation configuration.
 *
 * English ships today. French and Arabic are planned: add a dictionary in
 * `./dictionaries/<locale>.ts` that satisfies the `Dictionary` type, register it in
 * `./index.ts`, and move the locale from `plannedLocales` to `locales`.
 * Arabic is right-to-left; `getDirection` drives `<html dir>` and shadcn/ui is
 * initialised with RTL support (logical `ms-*`/`me-*` utilities).
 */
export const locales = ["en"] as const;
export const plannedLocales = ["fr", "ar"] as const;

export type Locale = (typeof locales)[number];
export type AnyLocale = Locale | (typeof plannedLocales)[number];

export const defaultLocale: Locale = "en";

const rtlLocales = new Set<AnyLocale>(["ar"]);

export function getDirection(locale: AnyLocale): "ltr" | "rtl" {
  return rtlLocales.has(locale) ? "rtl" : "ltr";
}

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}
