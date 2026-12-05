import { isLanguage, LANGUAGES } from "../../shared/language";
import { useI18n } from "./I18nProvider";

export function LanguageToggle() {
  const { language, t, chooseLanguage, saveFailed } = useI18n();

  return (
    <div className="language-toggle">
      <label>
        <span>{t("language.label")}</span>
        <select
          value={language}
          onChange={(event) => {
            if (isLanguage(event.target.value)) void chooseLanguage(event.target.value);
          }}
        >
          {LANGUAGES.map((option) => (
            <option key={option} value={option} lang={option}>
              {t(`language.${option}`)}
            </option>
          ))}
        </select>
      </label>
      {saveFailed && <p className="error">{t("language.saveFailed")}</p>}
    </div>
  );
}
