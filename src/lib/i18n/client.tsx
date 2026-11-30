"use client";

import { createContext, useContext, type ReactNode } from "react";
import { en, type Dictionary } from "./dictionaries/en";

const I18nContext = createContext<Dictionary>(en);

export function I18nProvider({ dictionary, children }: { dictionary: Dictionary; children: ReactNode }) {
  return <I18nContext value={dictionary}>{children}</I18nContext>;
}

/** Access the active dictionary from Client Components. */
export function useT(): Dictionary {
  return useContext(I18nContext);
}

export { format } from "./index";
