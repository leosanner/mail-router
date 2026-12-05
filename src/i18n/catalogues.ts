import type { Language } from "../../shared/language";
import { en, type MessageKey } from "./en";
import { ptBR } from "./pt-BR";

export type { MessageKey };

export const catalogues: Record<Language, Record<MessageKey, string>> = {
  en,
  "pt-BR": ptBR,
};
