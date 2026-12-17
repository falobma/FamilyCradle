import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import { healthApi as api } from "../../lib/healthApi";

type FoodItem = {
  id: string;
  name: string;
  foodGroup: string;
  isCommonAllergen: boolean;
  reactionStatus: "none" | "suspected" | "confirmed_avoid";
  createdAt?: string;
};

const FOOD_GROUPS = [
  "grain",
  "protein_animal",
  "protein_plant",
  "vegetable",
  "fruit",
  "dairy",
  "fat_oil",
  "other",
] as const;

const REACTION_STATUSES = ["none", "suspected", "confirmed_avoid"] as const;

export function FoodsAllergensTab({ childId }: { childId: string }) {
  const { t } = useTranslation();
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = useState<"all" | "allergens" | "reactions">("all");
  const [nameDraft, setNameDraft] = useState("");
  const [groupDraft, setGroupDraft] = useState<(typeof FOOD_GROUPS)[number]>("fruit");
  const [allergenDraft, setAllergenDraft] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api<{ items: FoodItem[] }>(`/api/children/${childId}/foods`)
      .then((res) => {
        if (!active) return;
        setError("");
        setFoods(Array.isArray(res.items) ? res.items : []);
      })
      .catch((caught) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : t("requestError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [childId, t]);

  async function addFood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError("");
    try {
      const created = await api<FoodItem>(
        `/api/children/${childId}/foods`,
        "POST",
        {
          name: trimmed,
          foodGroup: groupDraft,
          ...(allergenDraft ? { isCommonAllergen: true } : {}),
        },
      );
      setFoods((current) => {
        const exists = current.some((item) => item.id === created.id);
        return exists
          ? current.map((item) => (item.id === created.id ? created : item))
          : [created, ...current];
      });
      setNameDraft("");
      setAllergenDraft(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("requestError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function updateStatus(
    food: FoodItem,
    reactionStatus: "none" | "suspected" | "confirmed_avoid",
  ) {
    if (food.reactionStatus === reactionStatus) return;
    setBusyId(food.id);
    setError("");
    try {
      await api(`/api/foods/${food.id}`, "PATCH", { reactionStatus });
      setFoods((current) =>
        current.map((item) =>
          item.id === food.id ? { ...item, reactionStatus } : item,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("requestError"));
    } finally {
      setBusyId(null);
    }
  }

  if (loading && foods.length === 0) {
    return <p className="portal-loading">{t("loading")}</p>;
  }

  const progressPct = Math.min(100, foods.length);
  const progressStatus =
    progressPct >= 100 ? "complete" : progressPct >= 30 ? "amber" : "neutral";
  const visibleFoods = foods.filter((food) => {
    if (filter === "allergens") return food.isCommonAllergen;
    if (filter === "reactions") return food.reactionStatus !== "none";
    return true;
  });

  return (
    <div className="health-card milestones-panel">
      <div className="milestones-header">
        <div className="milestones-header-top">
          <h3>{t("foodsTitle")}</h3>
          <span className={`milestones-progress-badge is-${progressStatus}`}>
            {t("foodsTriedProgress", { count: foods.length })}
          </span>
        </div>
        <div
          aria-label={t("foodsTitle")}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={progressPct}
          className={`health-progress ${progressStatus}`}
          role="meter"
        >
          <span style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}

      <form className="foods-add-form" onSubmit={(event) => void addFood(event)}>
        <input
          type="text"
          maxLength={60}
          required
          placeholder={t("foodsAddPlaceholder")}
          value={nameDraft}
          onChange={(event) => setNameDraft(event.currentTarget.value)}
        />
        <OptionSelector
          value={groupDraft}
          onChange={(next) =>
            setGroupDraft(next as (typeof FOOD_GROUPS)[number])
          }
          aria-label={t("foodGroup", "Food group")}
        >
          {FOOD_GROUPS.map((group) => (
            <option key={group} value={group}>
              {t(`foodGroup_${group}`)}
            </option>
          ))}
        </OptionSelector>
        <label className="foods-allergen-toggle">
          <input
            type="checkbox"
            checked={allergenDraft}
            onChange={(event) => setAllergenDraft(event.currentTarget.checked)}
          />
          <span>{t("commonAllergen")}</span>
        </label>
        <button className="portal-primary" disabled={submitting} type="submit">
          {t("foodsAddButton")}
        </button>
      </form>

      <div className="milestones-checkpoints" role="tablist">
        {(["all", "allergens", "reactions"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={filter === tab}
            className="milestones-checkpoint-chip"
            onClick={() => setFilter(tab)}
          >
            {t(
              tab === "all"
                ? "foodsFilterAll"
                : tab === "allergens"
                  ? "foodsFilterAllergens"
                  : "foodsFilterReactions",
            )}
          </button>
        ))}
      </div>

      {visibleFoods.length === 0 ? (
        <p className="portal-muted">{t("foodsEmpty")}</p>
      ) : (
        <ul className="milestones-list">
          {visibleFoods.map((food) => (
            <li
              key={food.id}
              className={`milestone-item food-catalog-row is-status-${food.reactionStatus}`}
            >
              <div className="food-catalog-info">
                <strong>{food.name}</strong>
                <div className="food-catalog-tags">
                  <span className="milestones-domain-pill">
                    {t(`foodGroup_${food.foodGroup}`, {
                      defaultValue: food.foodGroup,
                    })}
                  </span>
                  {food.isCommonAllergen && (
                    <span className="food-allergen-pill">
                      {t("commonAllergen")}
                    </span>
                  )}
                </div>
              </div>
              <div className="food-status-pills" role="group" aria-label={food.name}>
                {REACTION_STATUSES.map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={busyId === food.id}
                    aria-pressed={food.reactionStatus === status}
                    className={`food-status-pill is-${status}`}
                    onClick={() => void updateStatus(food, status)}
                  >
                    {t(`foodStatus_${status}`)}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
