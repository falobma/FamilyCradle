import i18n from "i18next";
import type { BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";

const localeLoaders: Record<
  string,
  () => Promise<{ default: Record<string, string> }>
> = {
  en: async () => ({ default: en }),
  id: () => import("./locales/id.json"),
  mixed: () => import("./locales/mixed.json"),
};

const localeBackend: BackendModule = {
  type: "backend",
  init() {},
  read(language, _namespace, callback) {
    const loader = localeLoaders[language];
    if (!loader) {
      callback(new Error(`Unsupported language: ${language}`), false);
      return;
    }
    void loader()
      .then((module) => callback(null, module.default))
      .catch((error: unknown) =>
        callback(
          error instanceof Error ? error : new Error("Failed to load locale"),
          false,
        ),
      );
  },
};

function initialLanguage(): string {
  try {
    const saved = localStorage.getItem("familycradle.language");
    if (saved === "id" || saved === "en" || saved === "mixed") return saved;
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return typeof navigator !== "undefined" &&
    navigator.language.toLowerCase().startsWith("id")
    ? "id"
    : "en";
}

void i18n
  .use(localeBackend)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    partialBundledLanguages: true,
    lng: initialLanguage(),
    fallbackLng: ["en"],
    supportedLngs: ["id", "en", "mixed"],
    interpolation: {
      escapeValue: false,
    },
    returnNull: false,
  });

export default i18n;
