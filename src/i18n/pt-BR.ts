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
  "shell.home.body": "Sua Instância está funcionando. Caixa de entrada e escrita chegam nas próximas versões.",

  "domains.nav": "Domínios",
  "domains.title": "Domínios",
  "domains.empty": "Nenhum Domínio ainda. Adicione um a partir de uma zona da Cloudflare.",
  "domains.sending": "Envio",
  "domains.receiving": "Recebimento",
  "domains.status.not_set_up": "Não configurado",
  "domains.status.pending": "Pendente",
  "domains.status.active": "Ativo",
  "domains.status.failed": "Falhou",
  "domains.status.needs_attention": "Precisa de atenção",
  "domains.sending.retry": "Tentar o Envio de novo",
  "domains.sending.retrying": "Tentando o Envio de novo…",
  "domains.sending.region": "O Resend vai usar a região {region}.",
  "domains.sending.regionDiffers": "Este Domínio já existe no Resend na região {region}, então essa região é usada.",
  "domains.sending.records": "Registros que o Resend ainda não verificou:",
  "domains.plan.resend.create": "Adicionar o registro {type} {name} que o Resend precisa para o Envio.",
  "domains.plan.resend.change": "Substituir o registro {type} {name}. Hoje ele é {content}.",
  "domains.plan.resend.keep": "Deixar o registro {type} {name} como o Resend espera.",
  "domains.checkAgain": "Verificar de novo",
  "domains.back": "Todos os Domínios",
  "domains.plan.title": "Configuração do Domínio",
  "domains.plan.apply": "Aplicar",
  "domains.plan.applying": "Aplicando…",
  "domains.plan.emailRouting.create": "Ligar o Email Routing. A Cloudflare adiciona e trava os registros MX, SPF e DKIM.",
  "domains.plan.emailRouting.keep": "O Email Routing já está ligado, com os registros MX, SPF e DKIM.",
  "domains.plan.catchAll.create": "Apontar a regra catch-all para este Worker, para o correio de entrada chegar aqui.",
  "domains.plan.catchAll.keep": "A regra catch-all já envia o correio de entrada para este Worker.",
  "domains.plan.catchAll.changeForward":
    "Substituir a regra catch-all que encaminha para {target}. Esse comportamento acaba, e a regra anterior não pode ser restaurada.",
  "domains.plan.catchAll.changeOther":
    "Substituir a regra catch-all. O que ela faz hoje acaba, e a regra anterior não pode ser restaurada.",
  "domains.plan.dns.deleteMx":
    "Apagar o registro MX que aponta para {content}. Esse provedor deixa de receber o correio deste Domínio.",
  "domains.plan.dns.changeSpf":
    "Incluir include:_spf.mx.cloudflare.net no registro SPF que já existe, mantendo o resto. Hoje ele é: {content}.",
  "domains.plan.dns.keepMx": "Deixar o registro MX {content} como está.",
  "domains.plan.dns.keepSpf": "Deixar o registro SPF como está: {content}.",
  "domains.plan.dmarc.create": "Adicionar um registro DMARC só de monitoramento: v=DMARC1; p=none.",
  "domains.plan.dmarc.keep": "Não mexer no registro DMARC que já existe ({content}).",
  "domains.error.setup": "A configuração do Domínio falhou.",
  "domains.error.notFound": "Esse Domínio não foi encontrado.",
  "domains.add.zone": "Zona da Cloudflare",
  "domains.add.zonePlaceholder": "Escolha uma zona",
  "domains.add.already": "Já adicionado",
  "domains.add.sending": "Configurar o Envio",
  "domains.add.submit": "Adicionar Domínio",
  "domains.add.submitting": "Adicionando…",
  "domains.config.title": "A Cloudflare não está configurada",
  "domains.config.lead": "Defina o que falta nesta Instância e recarregue a página.",
  "domains.config.cloudflareApiToken":
    "CLOUDFLARE_API_TOKEN é um segredo. Defina com npx wrangler secret put CLOUDFLARE_API_TOKEN, ou em .dev.vars no seu computador. O token precisa de Zone Read, DNS Write, Zone Settings Write, Email Routing Rules Write e Email Routing Addresses Write.",
  "domains.config.cloudflareAccountId":
    "CLOUDFLARE_ACCOUNT_ID é o id da sua conta Cloudflare. Defina como variável do Worker, ou em .dev.vars localmente. Ele aparece na visão geral da conta no painel da Cloudflare.",
  "domains.config.resendApiKey":
    "RESEND_API_KEY é um segredo. Defina com npx wrangler secret put RESEND_API_KEY, ou em .dev.vars no seu computador. Use uma chave de acesso completo.",
  "domains.config.resendRegion":
    "RESEND_REGION precisa ser us-east-1, eu-west-1, sa-east-1 ou ap-northeast-1. Defina como variável do Worker, ou em .dev.vars localmente. Sem valor, a região é us-east-1.",
  "domains.error.load": "Não foi possível carregar os Domínios.",
  "domains.error.add": "Não foi possível adicionar esse Domínio.",
  "domains.error.not_a_zone": "Essa zona não está disponível para esta Instância.",
  "domains.error.domain_exists": "Essa zona já é um Domínio.",

  "language.label": "Idioma",
  "language.en": "English",
  "language.pt-BR": "Português (Brasil)",
  "language.saveFailed": "Não foi possível salvar seu idioma. Ele vale apenas neste dispositivo.",
};
