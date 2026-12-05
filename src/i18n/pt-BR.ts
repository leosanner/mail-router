import type { MessageKey } from "./en";

/** Brazilian Portuguese UI strings. */
export const ptBR: Record<MessageKey, string> = {
  "app.name": "Mail Router",
  "common.loading": "Carregando…",
  "common.signOut": "Sair",

  "signIn.prompt": "Entre para continuar.",
  "signIn.google": "Entrar com o Google",
  "signIn.redirecting": "Redirecionando…",
  "signIn.failed": "Não foi possível entrar. Tente novamente.",
  "signIn.notConfigured": "Esta Instância não tem uma URL do Neon Auth configurada.",

  "accessNotGranted.title": "Acesso não concedido",
  "accessNotGranted.body": "Você entrou, mas esta conta do Google não tem permissão para usar este Mail Router.",

  "error.misconfigured.title": "Instância mal configurada",
  "error.misconfigured.body": "Esta Instância não está totalmente configurada. Verifique a Allowlist e a URL do Neon Auth.",
  "error.generic.title": "Algo deu errado",
  "error.generic.body": "Recarregue a página para tentar novamente.",

  "shell.nav": "Principal",
  "shell.accountMenu": "Conta",
  "shell.home.title": "Boas-vindas",
  "shell.home.body": "Sua Instância está funcionando. Domínios, caixa de entrada e escrita chegam nas próximas versões.",

  "language.label": "Idioma",
  "language.en": "English",
  "language.pt-BR": "Português (Brasil)",
  "language.saveFailed": "Não foi possível salvar seu idioma. Ele vale apenas neste dispositivo.",
};
