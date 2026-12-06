import { useI18n } from "../i18n/I18nProvider";

/** The signed-in landing page. */
export function Home() {
  const { t } = useI18n();

  return (
    <>
      <h1>{t("shell.home.title")}</h1>
      <p>{t("shell.home.body")}</p>
    </>
  );
}
