import { useTranslation } from "react-i18next";
import { BlurFade } from "../../components/ui/blur-fade";
import { BorderBeam } from "../../components/ui/border-beam";
import { DotPattern } from "../../components/ui/dot-pattern";
import { MoonIcon } from "../../components/ui/icons/moon";
import { UsersIcon } from "../../components/ui/icons/users";
import { MagicCard } from "../../components/ui/magic-card";
import Magnet from "../../components/ui/magnet";
import { Marquee } from "../../components/ui/marquee";
import { NumberTicker } from "../../components/ui/number-ticker";
import { ShinyButton } from "../../components/ui/shiny-button";

export function LandingPage({ onOpenJournal }: { onOpenJournal: () => void }) {
  const { t } = useTranslation();

  return (
    <>
      <section className="hero" id="home">
        <div className="hero-copy">
          <BlurFade delay={0.04}>
            <p className="eyebrow">
              <span className="eyebrow-line" />
              {t("eyebrow")}
            </p>
            <h1>{t("headline")}</h1>
          </BlurFade>
          <BlurFade delay={0.12}>
            <p className="hero-description">{t("intro")}</p>
          </BlurFade>
          <BlurFade delay={0.18}>
            <div className="hero-actions">
              <Magnet padding={48} magnetStrength={0.35}>
                <ShinyButton
                  className="landing-cta-button"
                  onClick={onOpenJournal}
                >
                  {t("openJournal")}
                </ShinyButton>
              </Magnet>
              <a className="text-link" href="#how-it-helps">
                {t("learnMore")}
                <span aria-hidden="true">↗</span>
              </a>
            </div>
            <p className="coming-note">{t("coming")}</p>
          </BlurFade>
        </div>

        <BlurFade delay={0.14} className="hero-showcase">
          <div className="hero-showcase-card">
            <BorderBeam
              size={180}
              duration={10}
              colorFrom="#d4a5a5"
              colorTo="#8fbfb0"
              borderWidth={1.5}
            />
            <div
              className="illustration"
              aria-label={t("illustrationAlt")}
              role="img"
            >
              <DotPattern
                className="landing-dot-pattern"
                width={20}
                height={20}
                cr={1.2}
              />
              <div className="illustration-sun" />
              <div className="cradle">
                <div className="cradle-canopy" />
                <div className="cradle-mattress">
                  <span className="cradle-pillow" />
                  <span className="cradle-blanket" />
                </div>
                <div className="cradle-rail">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="cradle-leg cradle-leg-left" />
                <div className="cradle-leg cradle-leg-right" />
              </div>
              <span className="illustration-caption">
                {t("illustrationCaption")}
              </span>
            </div>
            <div className="hero-showcase-stats" aria-hidden="true">
              <div className="hero-stat-pill">
                <span className="hero-stat-value">
                  <NumberTicker value={120} /> ml
                </span>
                <span className="hero-stat-label">{t("featureMilkTitle")}</span>
              </div>
              <div className="hero-stat-pill">
                <span className="hero-stat-value">
                  <NumberTicker value={11} />h
                </span>
                <span className="hero-stat-label">
                  {t("featureSleepTitle")}
                </span>
              </div>
              <div className="hero-stat-pill">
                <span className="hero-stat-value">
                  <NumberTicker value={24} />
                  /7
                </span>
                <span className="hero-stat-label">
                  {t("featureFamilyTitle")}
                </span>
              </div>
            </div>
          </div>
        </BlurFade>
      </section>

      <div className="landing-marquee-wrap" aria-hidden="true">
        <Marquee pauseOnHover className="[--duration:28s] [--gap:12px]">
          {[
            "🍼 1-tap bottle & breastfeed",
            "🌙 3 AM screen dimmer",
            "📈 WHO growth & percentiles",
            "👨‍👩‍👧 Real-time caregiver sync",
            "💉 Vaccine & milestone tracker",
            "📶 Offline-ready PWA",
          ].map((item) => (
            <span className="landing-marquee-chip" key={item}>
              {item}
            </span>
          ))}
        </Marquee>
      </div>

      <section className="help-section" id="how-it-helps">
        <div className="section-heading">
          <p className="eyebrow">{t("sectionEyebrow")}</p>
          <h2>{t("sectionTitle")}</h2>
          <p>{t("sectionIntro")}</p>
        </div>

        <div className="feature-grid">
          <BlurFade inView delay={0.04}>
            <MagicCard
              className="feature-card-magic"
              gradientColor="rgb(169 124 85 / 12%)"
              gradientFrom="#c29a74"
              gradientTo="#8fbfb0"
              gradientOpacity={0.5}
            >
              <article className="feature-card">
                <span
                  className="feature-icon feature-icon-milk"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 32 32" fill="none">
                    <path d="M12 5h8v4l3 4v13H9V13l3-4V5Z" />
                    <path d="M12 9h8M9 15h14M16 19v5m-2.5-2.5h5" />
                  </svg>
                </span>
                <h3>{t("featureMilkTitle")}</h3>
                <p>{t("featureMilkBody")}</p>
              </article>
            </MagicCard>
          </BlurFade>
          <BlurFade inView delay={0.12}>
            <MagicCard
              className="feature-card-magic"
              gradientColor="rgb(169 124 85 / 12%)"
              gradientFrom="#c29a74"
              gradientTo="#8fbfb0"
              gradientOpacity={0.5}
            >
              <article className="feature-card">
                <span
                  className="feature-icon feature-icon-sleep"
                  aria-hidden="true"
                >
                  <MoonIcon size={24} />
                </span>
                <h3>{t("featureSleepTitle")}</h3>
                <p>{t("featureSleepBody")}</p>
              </article>
            </MagicCard>
          </BlurFade>
          <BlurFade inView delay={0.2}>
            <MagicCard
              className="feature-card-magic"
              gradientColor="rgb(169 124 85 / 12%)"
              gradientFrom="#c29a74"
              gradientTo="#8fbfb0"
              gradientOpacity={0.5}
            >
              <article className="feature-card">
                <span
                  className="feature-icon feature-icon-family"
                  aria-hidden="true"
                >
                  <UsersIcon size={24} />
                </span>
                <h3>{t("featureFamilyTitle")}</h3>
                <p>{t("featureFamilyBody")}</p>
              </article>
            </MagicCard>
          </BlurFade>
        </div>
      </section>
    </>
  );
}
