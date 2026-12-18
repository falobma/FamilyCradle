import { useEffect, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import { enqueueMutation } from "../../lib/offlineCache";
import type { FoodCatalogItem } from "./journalFormatting";
import {
  api,
  breastfeedEditedStart,
  breastfeedManualDuration,
  formatElapsed,
  incrementBreastfeedMinutes,
  localDateTimeInput,
  sleepDurationBetween,
  sleepLocations,
  sleepMethods,
  sleepQualities,
  types,
  uuidV7,
} from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";
import { PumpingAmount } from "./PumpingAmount";
import { PoopSelectorFields } from "./PoopSelectorFields";
import { TimeFieldPicker } from "./TimeFieldPicker";

const STANDARD_BOTTLE_ML_STEPS = [
  5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140,
  150, 160, 170, 180, 190, 200, 210, 220, 240, 260, 280, 300,
];
const LEFTOVER_ML_STEPS = [0, 5, 10, 15, 20, 30, 40, 50, 60, 80, 100];

type ActivityKind = (typeof types)[number];

type JournalEntryFormDialogProps = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  open: boolean;
  kind: ActivityKind | null;
  editingEntry: Entry | null;
  prefillDetails?: Record<string, unknown> | null;
  prefillKey?: string;
  familyId: string;
  childrenList: Child[];
  selectedChildren: string[];
  entries: Entry[];
  labels: Record<string, string>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  clock: number;
  onRefreshClock: () => void;
  quickBottleMl: number[];
  pumpingSideMode: "combined" | "separate";
  nextSide: "left" | "right";
  sleepCategoryDefault: "nap" | "night";
  mpasiUnderSixMonths: boolean;
  breastfeedSummary: (entry: Entry) => string;
  isRetryableApiError: (error: unknown) => boolean;
  onSaved: (message: string) => Promise<void>;
  onOfflineQueued: () => Promise<void>;
  onClose: () => void;
};

export function JournalEntryFormDialog(props: JournalEntryFormDialogProps) {
  const { dialogRef, open, kind, editingEntry, prefillKey, onClose } = props;

  return (
    <dialog
      aria-labelledby="journal-form-title"
      className="journal-detail-dialog journal-form-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {kind && open && (
        <JournalEntryFormInner
          key={`${kind}-${editingEntry?.id ?? prefillKey ?? "new"}`}
          {...props}
          kind={kind}
        />
      )}
    </dialog>
  );
}

function JournalEntryFormInner({
  kind,
  editingEntry,
  prefillDetails,
  familyId,
  childrenList,
  selectedChildren,
  entries,
  labels,
  busy,
  setBusy,
  clock,
  onRefreshClock,
  quickBottleMl,
  pumpingSideMode,
  nextSide,
  sleepCategoryDefault,
  mpasiUnderSixMonths,
  breastfeedSummary,
  isRetryableApiError,
  onSaved,
  onOfflineQueued,
  onClose,
}: Omit<JournalEntryFormDialogProps, "dialogRef" | "open" | "kind"> & {
  kind: ActivityKind;
}) {
  const { t } = useTranslation();

  const [formMessage, setFormMessage] = useState("");
  const [noteOpen, setNoteOpen] = useState(() => Boolean(editingEntry?.note));
  const [timeValue, setTimeValue] = useState(() =>
    editingEntry
      ? localDateTimeInput(new Date(editingEntry.startedAt))
      : localDateTimeInput(),
  );
  const [sleepMode, setSleepMode] = useState<"running" | "completed">(() =>
    editingEntry?.endedAt ? "completed" : "running",
  );
  const [sleepEndTime, setSleepEndTime] = useState(() =>
    editingEntry?.endedAt
      ? localDateTimeInput(new Date(editingEntry.endedAt))
      : localDateTimeInput(new Date()),
  );
  const [sleepEndError, setSleepEndError] = useState(false);
  const [sleepDetailsOpen, setSleepDetailsOpen] = useState(() =>
    Boolean(
      editingEntry?.note ||
      editingEntry?.details.location ||
      editingEntry?.details.fallAsleepMethod ||
      editingEntry?.details.quality,
    ),
  );
  const bottleOptions = Array.from(
    new Set([
      ...STANDARD_BOTTLE_ML_STEPS,
      ...quickBottleMl,
      ...(editingEntry?.amountMl ? [editingEntry.amountMl] : []),
    ]),
  ).sort((a, b) => a - b);
  const defaultBottleMl =
    editingEntry?.amountMl ??
    entries.find((e) => e.type === "bottle" && e.amountMl != null)?.amountMl ??
    quickBottleMl[0] ??
    60;
  const [bottleAmountChoice, setBottleAmountChoice] = useState<string>(() =>
    bottleOptions.includes(defaultBottleMl)
      ? String(defaultBottleMl)
      : "custom",
  );
  const [bottleCustomMl, setBottleCustomMl] = useState<string>(() =>
    String(defaultBottleMl),
  );
  const [bottleMilkType, setBottleMilkType] = useState<
    "asip" | "formula" | "mixed"
  >(() => {
    const raw = String(editingEntry?.details.milkType ?? "asip");
    return raw === "formula" || raw === "mixed" ? raw : "asip";
  });
  const [bottleLeftoverMl, setBottleLeftoverMl] = useState<string>(() =>
    editingEntry?.details.leftoverMl != null
      ? String(editingEntry.details.leftoverMl)
      : "0",
  );
  const [diaperKind, setDiaperKind] = useState<"wet" | "pup" | "mixed" | "dry">(
    () => {
      const raw = String(editingEntry?.details.kind ?? "mixed");
      return raw === "wet" || raw === "pup" || raw === "mixed" || raw === "dry"
        ? raw
        : "mixed";
    },
  );
  const [diaperConsistency, setDiaperConsistency] = useState(() =>
    String(editingEntry?.details.consistency ?? ""),
  );
  const [diaperPupAmount, setDiaperPupAmount] = useState(() =>
    String(editingEntry?.details.pupAmount ?? ""),
  );
  const [diaperRash, setDiaperRash] = useState(
    () => editingEntry?.details.rash === true,
  );

  const [breastfeedMode, setBreastfeedMode] = useState<"manual" | "timer">(
    () =>
      editingEntry &&
      editingEntry.details.leftSec === undefined &&
      editingEntry.details.rightSec === undefined
        ? "timer"
        : "manual",
  );
  const [leftMinutes, setLeftMinutes] = useState(() =>
    String(Math.round(Number(editingEntry?.details.leftSec ?? 0) / 60)),
  );
  const [rightMinutes, setRightMinutes] = useState(() =>
    String(Math.round(Number(editingEntry?.details.rightSec ?? 0) / 60)),
  );
  const [lastSide, setLastSide] = useState(() =>
    editingEntry?.details.lastSide === "left" ||
    editingEntry?.details.lastSide === "right"
      ? editingEntry.details.lastSide
      : "",
  );
  const [breastfeedDurationError, setBreastfeedDurationError] = useState(false);
  const breastfeedDurationRef = useRef<HTMLInputElement>(null);

  const [pumpingMode, setPumpingMode] = useState<"combined" | "separate">(
    () =>
      (editingEntry?.details.sideMode as "combined" | "separate") ??
      pumpingSideMode,
  );
  const [pumpingLogMode, setPumpingLogMode] = useState<"completed" | "timer">(
    "completed",
  );
  const [pumpingDurationMin, setPumpingDurationMin] = useState<number>(0);
  const latestPumpingEntry = entries.find(
    (e) => e.type === "pumping" && e.amountMl != null && e.amountMl > 0,
  );
  const defaultPumpCombinedMl =
    editingEntry?.amountMl ?? latestPumpingEntry?.amountMl ?? 60;
  const defaultPumpLeftMl = editingEntry
    ? Number(editingEntry.details.leftMl ?? 0)
    : latestPumpingEntry?.details.leftMl != null
      ? Number(latestPumpingEntry.details.leftMl)
      : Math.round(defaultPumpCombinedMl / 2);
  const defaultPumpRightMl = editingEntry
    ? Number(editingEntry.details.rightMl ?? 0)
    : latestPumpingEntry?.details.rightMl != null
      ? Number(latestPumpingEntry.details.rightMl)
      : Math.max(0, defaultPumpCombinedMl - defaultPumpLeftMl);
  const [pumpLeftLive, setPumpLeftLive] = useState(defaultPumpLeftMl);
  const [pumpRightLive, setPumpRightLive] = useState(defaultPumpRightMl);
  const [diaperColor, setDiaperColor] = useState(() =>
    String(editingEntry?.details.color ?? ""),
  );
  const [foodCatalog, setFoodCatalog] = useState<FoodCatalogItem[]>([]);
  const [selectedFoodIds, setSelectedFoodIds] = useState<string[]>(() =>
    kind === "mpasi" && editingEntry
      ? ((editingEntry.details.foodIds as string[] | undefined) ?? [])
      : [],
  );
  const seedDetails = editingEntry?.details ?? prefillDetails ?? undefined;
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>(() =>
    (kind === "medicine" || kind === "symptom") &&
    Array.isArray(seedDetails?.symptoms)
      ? (seedDetails.symptoms as string[])
      : [],
  );
  const [symptomTempDraft, setSymptomTempDraft] = useState(() =>
    kind === "symptom" && seedDetails?.temperatureC != null
      ? String(seedDetails.temperatureC)
      : "",
  );
  const [symptomValidationError, setSymptomValidationError] = useState("");

  const mpasiChildId =
    editingEntry?.childId ?? selectedChildren[0] ?? childrenList[0]?.id;
  useEffect(() => {
    if (kind !== "mpasi" || !mpasiChildId) return;
    let active = true;
    void api<{ items: FoodCatalogItem[] }>(
      `/api/children/${mpasiChildId}/foods`,
    )
      .then((result) => {
        if (active) setFoodCatalog(result.items);
      })
      .catch(() => {
        if (active) setFoodCatalog([]);
      });
    return () => {
      active = false;
    };
  }, [kind, mpasiChildId]);

  const sleepDurationMs = sleepDurationBetween(timeValue, sleepEndTime);

  const needsDiaperColorWarning = (() => {
    if (diaperColor === "merah" || diaperColor === "pucat_putih") return true;
    if (diaperColor !== "hitam") return false;
    const date = timeValue.slice(0, 10);
    const childIds = editingEntry?.childId
      ? [editingEntry.childId]
      : selectedChildren;
    return childrenList.some((child) => {
      if (!childIds.includes(child.id)) return false;
      const ageDays =
        (Date.parse(`${date}T00:00:00Z`) -
          Date.parse(`${child.dateOfBirth}T00:00:00Z`)) /
        86_400_000;
      return ageDays >= 4;
    });
  })();

  async function updateFoodReaction(foodId: string, reactionStatus: string) {
    try {
      await api(`/api/foods/${foodId}`, "PATCH", { reactionStatus });
      setFoodCatalog((current) =>
        current.map((food) =>
          food.id === foodId ? { ...food, reactionStatus } : food,
        ),
      );
    } catch {
      setFormMessage(t("requestError"));
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (kind !== "pumping" && selectedChildren.length === 0) {
      setFormMessage(t("selectChild"));
      return;
    }
    const form = new FormData(event.currentTarget);
    const time = String(form.get("time") ?? "");
    const parsedStartedAt = new Date(time);
    if (!time || Number.isNaN(parsedStartedAt.valueOf())) {
      setFormMessage(t("requestError"));
      return;
    }
    let startedAt =
      kind === "breastfeed" &&
      editingEntry &&
      Array.isArray(editingEntry.details.segments)
        ? breastfeedEditedStart(editingEntry.startedAt, time)
        : parsedStartedAt.toISOString();
    const data = (name: string) => String(form.get(name) ?? "");
    if (kind === "sleep" && sleepMode === "completed") {
      if (sleepDurationBetween(time, sleepEndTime) === null) {
        setSleepEndError(true);
        return;
      }
    }
    let details: Record<string, unknown> = {};
    let amountMl: number | undefined;
    let endedAt: string | undefined;
    if (kind === "bottle") {
      amountMl =
        bottleAmountChoice === "custom"
          ? Number(bottleCustomMl)
          : Number(bottleAmountChoice);
      if (!Number.isFinite(amountMl) || amountMl < 1 || amountMl > 400) {
        setFormMessage(t("requestError"));
        return;
      }
      const leftoverVal = Number(bottleLeftoverMl || 0);
      details = {
        milkType: bottleMilkType,
        ...(bottleMilkType !== "asip" && data("brand")
          ? { formulaBrand: data("brand") }
          : {}),
        ...(leftoverVal > 0 ? { leftoverMl: leftoverVal } : {}),
      };
    }
    if (
      kind === "breastfeed" &&
      !Array.isArray(editingEntry?.details.segments)
    ) {
      const leftSec = Number(data("leftMinutes") || 0) * 60;
      const rightSec = Number(data("rightMinutes") || 0) * 60;
      const manual = breastfeedMode === "manual";
      if (
        manual &&
        breastfeedManualDuration(leftMinutes, rightMinutes) === null
      ) {
        setBreastfeedDurationError(true);
        breastfeedDurationRef.current?.focus();
        return;
      }
      if (manual)
        endedAt = new Date(
          new Date(startedAt).valueOf() + (leftSec + rightSec) * 1000,
        ).toISOString();
      const chosenLastSide =
        manual && (leftSec === 0 || rightSec === 0)
          ? leftSec > 0
            ? "left"
            : "right"
          : data("lastSide");
      details = {
        ...(chosenLastSide ? { lastSide: chosenLastSide } : {}),
        ...(manual ? { leftSec, rightSec } : {}),
      };
    }
    if (kind === "diaper") {
      const hasPoop = diaperKind === "pup" || diaperKind === "mixed";
      details = {
        kind: diaperKind,
        ...(hasPoop && diaperPupAmount ? { pupAmount: diaperPupAmount } : {}),
        ...(hasPoop && diaperConsistency
          ? { consistency: diaperConsistency }
          : {}),
        ...(hasPoop && diaperColor ? { color: diaperColor } : {}),
        ...(diaperRash ? { rash: true } : {}),
      };
    }
    if (kind === "sleep") {
      details = {
        category: data("category"),
        ...(data("location") ? { location: data("location") } : {}),
        ...(data("fallAsleepMethod")
          ? { fallAsleepMethod: data("fallAsleepMethod") }
          : {}),
        ...(data("quality") ? { quality: data("quality") } : {}),
      };
      if (data("endTime")) endedAt = new Date(data("endTime")).toISOString();
    }
    if (kind === "mpasi")
      details = {
        mealType: data("mealType"),
        texture: data("texture"),
        foodIds: [],
        newFoodIds: [],
        ...(data("portionEaten") ? { portionEaten: data("portionEaten") } : {}),
        ...(data("spoons") ? { spoons: Number(data("spoons")) } : {}),
        ...(data("reaction") && data("reaction") !== "none"
          ? { reaction: { kind: data("reaction") } }
          : {}),
      };
    if (kind === "pumping") {
      const isTimer = !editingEntry && pumpingLogMode === "timer";
      const sideMode = isTimer ? pumpingMode : data("sideMode") || pumpingMode;
      const clampMl = (raw: number, max: number) =>
        Math.min(max, Math.max(0, Math.round(Number.isFinite(raw) ? raw : 0)));
      const leftMl = isTimer ? 0 : clampMl(Number(data("leftMl") || 0), 1000);
      const rightMl = isTimer ? 0 : clampMl(Number(data("rightMl") || 0), 1000);
      amountMl = isTimer
        ? 0
        : sideMode === "separate"
          ? clampMl(leftMl + rightMl, 2000)
          : clampMl(Number(data("amountMl") || 0), 2000);
      details = {
        sideMode,
        ...(sideMode === "separate" && !isTimer ? { leftMl, rightMl } : {}),
        ...(typeof editingEntry?.details.pumpedBy === "string"
          ? { pumpedBy: editingEntry.details.pumpedBy }
          : {}),
      };
      if (!editingEntry && !isTimer) {
        const durationMs = Math.max(0, pumpingDurationMin) * 60_000;
        const baseMs = parsedStartedAt.valueOf();
        if (durationMs > 0 && baseMs + durationMs > Date.now() + 60_000) {
          startedAt = new Date(baseMs - durationMs).toISOString();
          endedAt = new Date(baseMs).toISOString();
        } else {
          endedAt = new Date(baseMs + durationMs).toISOString();
        }
      }
    }
    if (kind === "medicine") {
      const medName = data("medicine").trim();
      if (!medName) {
        setFormMessage(t("medPlanValidationError"));
        return;
      }
      details = {
        name: medName,
        dose: Number(data("dose")),
        unit: data("unit"),
        ...(data("route") ? { route: data("route") } : {}),
        ...(data("reason") ? { reason: data("reason") } : {}),
        ...(data("nextDoseInHours")
          ? { nextDoseInHours: Number(data("nextDoseInHours")) }
          : {}),
        ...(data("temperatureC")
          ? { temperatureC: Number(data("temperatureC")) }
          : {}),
        ...(selectedSymptoms.length > 0 ? { symptoms: selectedSymptoms } : {}),
      };
    }
    if (kind === "symptom") {
      const rawTemp = data("temperatureC");
      const parsedTemp = rawTemp ? Number(rawTemp) : undefined;
      if (parsedTemp === undefined && selectedSymptoms.length === 0) {
        setSymptomValidationError(t("symptomRequiredError"));
        return;
      }
      setSymptomValidationError("");
      details = {
        ...(parsedTemp !== undefined ? { temperatureC: parsedTemp } : {}),
        ...(data("measurementSite")
          ? { measurementSite: data("measurementSite") }
          : {}),
        symptoms: selectedSymptoms,
        ...(data("severity") ? { severity: data("severity") } : {}),
      };
    }
    if (kind === "medicine" && !editingEntry) {
      const medicineName = String(details.name ?? "")
        .trim()
        .toLocaleLowerCase();
      const duplicate = entries.some((entry) => {
        if (
          entry.type !== "medicine" ||
          !selectedChildren.includes(entry.childId ?? "") ||
          String(entry.details.name ?? "")
            .trim()
            .toLocaleLowerCase() !== medicineName
        ) {
          return false;
        }
        const ageMs = Date.now() - new Date(entry.startedAt).valueOf();
        return ageMs >= 0 && ageMs < 2 * 60 * 60 * 1000;
      });
      if (duplicate && !window.confirm(t("recentMedicineConfirm"))) return;
    }
    if (editingEntry && kind === "mpasi") {
      details = {
        ...details,
        foodIds: selectedFoodIds.length
          ? selectedFoodIds
          : editingEntry.details.foodIds,
        newFoodIds: editingEntry.details.newFoodIds ?? [],
        ...(details.reaction && typeof details.reaction === "object"
          ? {
              reaction: {
                ...(details.reaction as Record<string, unknown>),
                foodIds:
                  (
                    editingEntry.details.reaction as
                      { foodIds?: string[] } | undefined
                  )?.foodIds ?? editingEntry.details.foodIds,
              },
            }
          : {}),
      };
    }
    if (
      editingEntry &&
      kind === "breastfeed" &&
      Array.isArray(editingEntry.details.segments)
    )
      details = editingEntry.details;
    if (editingEntry && kind === "sleep" && editingEntry.details.pauses)
      details = { ...details, pauses: editingEntry.details.pauses };
    if (editingEntry?.details.autoStopped === true)
      details = { ...details, autoStopped: true };
    if (editingEntry && kind === "pumping" && editingEntry.details.pauses)
      details = { ...details, pauses: editingEntry.details.pauses };

    setBusy(true);
    setFormMessage("");
    try {
      if (editingEntry) {
        await api(`/api/logs/${editingEntry.id}`, "PATCH", {
          version: editingEntry.version,
          startedAt,
          ...(endedAt ? { endedAt } : {}),
          note: data("note") || null,
          details,
          ...(amountMl !== undefined ? { amountMl } : {}),
        });
        await onSaved(t("recordSaved"));
        return;
      }
      const targets = kind === "pumping" ? [null] : selectedChildren;
      const baseId = uuidV7();
      const batchId = targets.length > 1 ? baseId : undefined;
      const foodNames =
        kind === "mpasi"
          ? data("foods")
              .split(",")
              .map((name) => name.trim())
              .filter(Boolean)
          : [];
      if (kind === "mpasi") {
        if (selectedFoodIds.length === 0 && foodNames.length === 0) {
          setFormMessage(t("mpasiFoodRequired", "Select or enter at least one food."));
          return;
        }
        if (
          foodNames.length > 15 ||
          foodNames.some((name) => name.length > 60)
        ) {
          setFormMessage(
            t("mpasiFoodInvalid", "Use up to 15 food names (max 60 characters each)."),
          );
          return;
        }
      }
      const payload = {
        id: baseId,
        ...(kind === "pumping"
          ? {}
          : targets.length > 1
            ? { childId: targets[0], childIds: targets }
            : { childId: targets[0] }),
        type: kind,
        startedAt,
        ...(endedAt ? { endedAt } : {}),
        ...(amountMl !== undefined ? { amountMl } : {}),
        details:
          kind === "mpasi"
            ? { ...details, foodIds: selectedFoodIds, foodNames }
            : details,
        note: data("note") || null,
        ...(batchId ? { batchId } : {}),
      };
      try {
        const result = await api<{
          allergyWatch?: boolean;
          commonAllergenNames?: string[];
          diaperDoctorNote?: boolean;
        }>(`/api/families/${familyId}/logs`, "POST", payload);
        const warnings = [
          ...(result.allergyWatch ? [t("allergyWatch")] : []),
          ...(result.diaperDoctorNote ? [t("diaperDoctorNote")] : []),
          ...[...new Set(result.commonAllergenNames ?? [])].map(
            (name) => `${name} · ${t("commonAllergen")}`,
          ),
        ];
        await onSaved(
          warnings.length ? warnings.join(" · ") : t("recordSaved"),
        );
      } catch (postError) {
        if (isRetryableApiError(postError)) {
          const optimisticEntry: Entry = {
            id: baseId,
            type: kind,
            childId: kind === "pumping" ? null : (targets[0] ?? null),
            startedAt,
            endedAt: endedAt ?? null,
            status:
              kind === "sleep" && sleepMode === "running"
                ? "running"
                : "completed",
            amountMl: amountMl ?? null,
            details: payload.details,
            note: payload.note,
            createdBy: "local",
            updatedBy: "local",
            version: 1,
            durationSec: endedAt
              ? Math.max(
                  0,
                  Math.floor(
                    (Date.parse(endedAt) - Date.parse(startedAt)) / 1000,
                  ),
                )
              : null,
          };
          await enqueueMutation({
            id: baseId,
            familyId,
            url: `/api/families/${familyId}/logs`,
            method: "POST",
            body: payload,
            optimistic: {
              kind: "log",
              record: optimisticEntry as unknown as Record<string, unknown>,
            },
          });
          await onOfflineQueued();
          return;
        }
        throw postError;
      }
    } catch (error) {
      setFormMessage(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="portal-form journal-sheet"
      onSubmit={(event) => void save(event)}
    >
      <div className="journal-form-header">
        <h3 id="journal-form-title">{labels[kind]}</h3>
        <button
          aria-label={t("close")}
          className="journal-detail-close"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>
      {formMessage && (
        <p role="status" className="portal-message">
          {formMessage}
        </p>
      )}
      {kind === "breastfeed" && !editingEntry && (
        <fieldset className="journal-sleep-choice">
          <legend>{t("dbfStatusQuestion")}</legend>
          <div>
            {(["manual", "timer"] as const).map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="breastfeedMode"
                  checked={breastfeedMode === mode}
                  onChange={() => {
                    onRefreshClock();
                    setBreastfeedMode(mode);
                    setBreastfeedDurationError(false);
                  }}
                />
                <span>
                  {t(mode === "manual" ? "dbfFinished" : "dbfOngoing")}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {kind === "sleep" && !editingEntry && (
        <fieldset className="journal-sleep-choice">
          <legend>{t("sleepStatusQuestion")}</legend>
          <div>
            {(["running", "completed"] as const).map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="sleepMode"
                  checked={sleepMode === mode}
                  onChange={() => {
                    setSleepMode(mode);
                    setSleepEndError(false);
                  }}
                />
                <span>
                  {t(mode === "running" ? "sleepOngoing" : "sleepFinished")}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {kind === "pumping" && !editingEntry && (
        <div className="clean-segmented-field">
          <div
            className="clean-segmented-row"
            role="group"
            aria-label={t("pumping")}
          >
            {(["completed", "timer"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`clean-segmented-btn ${pumpingLogMode === mode ? "is-active" : ""}`}
                aria-pressed={pumpingLogMode === mode}
                onClick={() => {
                  onRefreshClock();
                  setPumpingLogMode(mode);
                }}
              >
                {t(mode === "completed" ? "pumpModeLog" : "pumpModeTimer")}
              </button>
            ))}
          </div>
        </div>
      )}
      {!editingEntry &&
      ((kind === "sleep" && sleepMode === "running") ||
        (kind === "breastfeed" && breastfeedMode === "timer") ||
        (kind === "pumping" && pumpingLogMode === "timer")) ? (
        <>
          <input name="time" type="hidden" value={timeValue} />
          <p className="journal-sleep-hint">
            {t(
              kind === "sleep"
                ? "sleepServerStartHint"
                : kind === "pumping"
                  ? "pumpTimerHint"
                  : "dbfServerStartHint",
            )}
          </p>
        </>
      ) : (
        <TimeFieldPicker
          name="time"
          label={t(
            kind === "sleep"
              ? "sleepStartTime"
              : kind === "breastfeed"
                ? "dbfStartTime"
                : "time",
          )}
          value={timeValue}
          onChange={(next) => {
            setTimeValue(next);
            setSleepEndError(false);
          }}
          defaultExpanded={
            Boolean(editingEntry) ||
            (kind === "sleep" && sleepMode === "completed")
          }
        />
      )}
      {editingEntry?.amountMl !== null &&
        editingEntry &&
        kind !== "bottle" &&
        kind !== "pumping" && (
          <label>
            {t("amountMl")}
            <input
              name="amountMl"
              type="number"
              min="0"
              max="2000"
              defaultValue={editingEntry.amountMl ?? 0}
            />
          </label>
        )}
      {kind === "bottle" && (
        <>
          <div className="clean-segmented-field">
            <span className="clean-field-label">{t("milkType")}</span>
            <input type="hidden" name="milkType" value={bottleMilkType} />
            <div
              className="clean-segmented-row"
              role="group"
              aria-label={t("milkType")}
            >
              {(
                [
                  { value: "asip", label: "ASI" },
                  { value: "formula", label: t("formula") },
                  { value: "mixed", label: t("mixedMilk") },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`clean-segmented-btn ${bottleMilkType === opt.value ? "is-active" : ""}`}
                  aria-pressed={bottleMilkType === opt.value}
                  onClick={() => setBottleMilkType(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label>
            {t("amountMl")}
            <OptionSelector
              name="amountMlSelect"
              title={t("amountMl")}
              value={bottleAmountChoice}
              onChange={(next) => {
                setBottleAmountChoice(next);
                if (next !== "custom") setBottleCustomMl(next);
              }}
            >
              {bottleOptions.map((ml) => (
                <option key={ml} value={String(ml)}>
                  {ml} ml
                </option>
              ))}
              <option value="custom">
                {t("customAmountOption", "Jumlah lain...")}
              </option>
            </OptionSelector>
          </label>
          {bottleAmountChoice === "custom" && (
            <label>
              {t("customAmountInputLabel", "Masukkan jumlah (ml)")}
              <input
                name="amountMl"
                type="number"
                min="1"
                max="400"
                step="1"
                required
                value={bottleCustomMl}
                onChange={(event) =>
                  setBottleCustomMl(event.currentTarget.value)
                }
              />
            </label>
          )}
          <label>
            {t("leftoverMl")}
            <OptionSelector
              name="leftoverMl"
              title={t("leftoverMl")}
              value={bottleLeftoverMl}
              onChange={(next) => setBottleLeftoverMl(next)}
            >
              {LEFTOVER_ML_STEPS.map((ml) => (
                <option key={ml} value={String(ml)}>
                  {ml === 0
                    ? t("noLeftoverOption", "Tidak ada sisa (0 ml)")
                    : `${ml} ml`}
                </option>
              ))}
            </OptionSelector>
          </label>
          {bottleMilkType !== "asip" && (
            <label>
              {t("brand")}
              <input
                name="brand"
                maxLength={60}
                defaultValue={String(editingEntry?.details.formulaBrand ?? "")}
              />
            </label>
          )}
        </>
      )}
      {kind === "breastfeed" && (
        <>
          {Array.isArray(editingEntry?.details.segments) ? (
            <>
              <p className="portal-muted">{t("recordedSides")}</p>
              <p className="journal-sleep-duration">
                {breastfeedSummary(editingEntry)}
              </p>
            </>
          ) : (
            <>
              {breastfeedMode === "manual" ? (
                <>
                  <div className="portal-form-row">
                    {(["left", "right"] as const).map((side) => {
                      const value =
                        side === "left" ? leftMinutes : rightMinutes;
                      const setValue =
                        side === "left" ? setLeftMinutes : setRightMinutes;
                      return (
                        <div key={side}>
                          <label>
                            {t(
                              side === "left" ? "leftMinutes" : "rightMinutes",
                            )}
                            <input
                              ref={
                                side === "left"
                                  ? breastfeedDurationRef
                                  : undefined
                              }
                              name={`${side}Minutes`}
                              type="number"
                              min="0"
                              max="120"
                              step="1"
                              value={value}
                              onChange={(event) => {
                                setValue(event.target.value);
                                setBreastfeedDurationError(false);
                              }}
                              aria-invalid={breastfeedDurationError}
                              aria-describedby={
                                breastfeedDurationError
                                  ? "dbf-duration-error"
                                  : undefined
                              }
                              required
                            />
                          </label>
                          <div className="journal-dbf-increments">
                            {[5, 10].map((minutes) => {
                              const next = incrementBreastfeedMinutes(
                                value,
                                minutes,
                              );
                              return (
                                <button
                                  key={minutes}
                                  type="button"
                                  className="journal-sleep-shortcut"
                                  disabled={next === null}
                                  aria-label={t("dbfAddMinutesForSide", {
                                    count: minutes,
                                    side: t(side),
                                  })}
                                  onClick={() => {
                                    if (next !== null) setValue(next);
                                    setBreastfeedDurationError(false);
                                  }}
                                >
                                  {t("dbfAddMinutes", { count: minutes })}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {breastfeedDurationError ? (
                    <p
                      id="dbf-duration-error"
                      className="journal-sleep-error"
                      role="alert"
                    >
                      {t("invalidDuration")}
                    </p>
                  ) : (
                    <p className="journal-sleep-duration">
                      {t("dbfTotalMinutes", {
                        count:
                          Number(leftMinutes || 0) + Number(rightMinutes || 0),
                      })}
                    </p>
                  )}
                  {breastfeedManualDuration(leftMinutes, rightMinutes) !==
                    null &&
                    new Date(timeValue).valueOf() +
                      (Number(leftMinutes) + Number(rightMinutes)) * 60000 >
                      clock && (
                      <p className="journal-sleep-hint" role="status">
                        {t("dbfFutureEndHint")}
                      </p>
                    )}
                  {Number(leftMinutes) > 0 && Number(rightMinutes) > 0 && (
                    <label>
                      {t("lastSideOptional")}
                      <OptionSelector
                        name="lastSide"
                        title={t("lastSideOptional")}
                        value={lastSide}
                        onChange={(next) => setLastSide(next)}
                      >
                        <option value="">{t("chooseLastSide")}</option>
                        <option value="left">{t("left")}</option>
                        <option value="right">{t("right")}</option>
                      </OptionSelector>
                    </label>
                  )}
                </>
              ) : (
                <fieldset
                  className="journal-sleep-choice"
                  key={selectedChildren.join(":")}
                >
                  <legend>{t("startSide")}</legend>
                  <div>
                    {(["left", "right"] as const).map((side) => (
                      <label key={side}>
                        <input
                          type="radio"
                          name="lastSide"
                          value={side}
                          defaultChecked={
                            selectedChildren.length === 1 && side === nextSide
                          }
                          required
                        />
                        <span>{t(side)}</span>
                      </label>
                    ))}
                  </div>
                  <p className="journal-sleep-hint">
                    {selectedChildren.length === 1
                      ? t("dbfSuggestedSide", { side: t(nextSide) })
                      : t("dbfSharedSideHint")}
                  </p>
                </fieldset>
              )}
            </>
          )}
        </>
      )}
      {kind === "diaper" && (
        <>
          <input type="hidden" name="diaperKind" value={diaperKind} />
          <div
            className="diaper-kind-grid"
            role="group"
            aria-label={t("diaperKind")}
          >
            {(["wet", "pup", "mixed", "dry"] as const).map((v) => {
              const active = diaperKind === v;
              const shortLabel =
                v === "mixed"
                  ? t("diaperTile_mixed", "Mixed")
                  : t(`diaperKind_${v}`);
              return (
                <button
                  key={v}
                  type="button"
                  className={`diaper-kind-tile is-${v} ${active ? "is-active" : ""}`}
                  aria-pressed={active}
                  title={t(`diaperKind_${v}`)}
                  onClick={() => setDiaperKind(v)}
                >
                  <span className="diaper-kind-icon" aria-hidden="true">
                    {v === "wet" && (
                      <svg
                        viewBox="0 0 20 20"
                        width="20"
                        height="20"
                        fill="none"
                      >
                        <path
                          d="M10 2.6C10 2.6 4.8 8.3 4.8 12.1A5.2 5.2 0 0 0 15.2 12.1C15.2 8.3 10 2.6 10 2.6Z"
                          fill="currentColor"
                          fillOpacity="0.18"
                          stroke="currentColor"
                          strokeWidth="1.65"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M8 13.4C7.4 12.7 7.3 11.7 7.7 10.7"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                        />
                      </svg>
                    )}
                    {v === "pup" && (
                      <svg
                        viewBox="0 0 20 20"
                        width="20"
                        height="20"
                        fill="none"
                      >
                        <path
                          d="M10.4 3.5C11.4 4.6 11.2 6.2 10 6.8C12 6.8 13.6 8.1 13.6 9.8C15.2 10.1 16.4 11.4 16.4 13C16.4 14.9 14.9 16.2 12.8 16.2H7.2C5.1 16.2 3.6 14.9 3.6 13C3.6 11.4 4.8 10.1 6.4 9.8C6.4 8.2 7.8 6.9 9.6 6.8C8.8 5.9 9.1 4.4 10.4 3.5Z"
                          fill="currentColor"
                          fillOpacity="0.18"
                          stroke="currentColor"
                          strokeWidth="1.55"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                    {v === "mixed" && (
                      <svg
                        viewBox="0 0 20 20"
                        width="20"
                        height="20"
                        fill="none"
                      >
                        <path
                          d="M6.8 3.2C6.8 3.2 3.4 7.1 3.4 9.7A3.4 3.4 0 0 0 10.2 9.7C10.2 7.1 6.8 3.2 6.8 3.2Z"
                          fill="currentColor"
                          fillOpacity="0.18"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M13.3 8.8C14.8 9.1 16.4 10.3 16.4 12.1C16.4 14 14.9 15.6 12.8 15.6H9.2C7.4 15.6 6.4 14.4 6.6 12.9"
                          fill="currentColor"
                          fillOpacity="0.16"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                    {v === "dry" && (
                      <svg
                        viewBox="0 0 20 20"
                        width="20"
                        height="20"
                        fill="none"
                      >
                        <path
                          d="M10 3L11.5 7.7L16.2 9.2L11.5 10.7L10 15.4L8.5 10.7L3.8 9.2L8.5 7.7L10 3Z"
                          fill="currentColor"
                          fillOpacity="0.18"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M15.3 3.8L15.8 5.2L17.2 5.7L15.8 6.2L15.3 7.6L14.8 6.2L13.4 5.7L14.8 5.2L15.3 3.8Z"
                          fill="currentColor"
                        />
                      </svg>
                    )}
                  </span>
                  <span className="diaper-kind-label">{shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="diaper-stool-card">
            <PoopSelectorFields
              color={diaperColor}
              onColorChange={(nextColor) => {
                setDiaperColor(nextColor);
                if (nextColor && diaperKind === "wet") {
                  setDiaperKind("mixed");
                } else if (nextColor && diaperKind === "dry") {
                  setDiaperKind("pup");
                }
              }}
              consistency={diaperConsistency}
              onConsistencyChange={setDiaperConsistency}
              showWarning={needsDiaperColorWarning}
              includeHiddenInputs
              showTexture={diaperKind === "pup" || diaperKind === "mixed"}
              headerHint={
                diaperKind === "wet" || diaperKind === "dry"
                  ? t("diaperTapColorAddsPoop")
                  : undefined
              }
            />
            {(diaperKind === "pup" || diaperKind === "mixed") && (
              <div className="poop-amount-section">
                <span className="poop-section-label">{t("pupAmount")}</span>
                <input type="hidden" name="pupAmount" value={diaperPupAmount} />
                <div
                  className="poop-amount-grid"
                  role="group"
                  aria-label={t("pupAmount")}
                >
                  {(["sedikit", "sedang", "banyak", "cepirit"] as const).map(
                    (v) => {
                      const active = diaperPupAmount === v;
                      return (
                        <button
                          key={v}
                          type="button"
                          className={`pump-preset-chip ${active ? "is-active" : ""}`}
                          aria-pressed={active}
                          onClick={() => setDiaperPupAmount(active ? "" : v)}
                        >
                          {t(`pupAmount_${v}`)}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            )}
          </div>

          <label
            className={`diaper-rash-toggle ${diaperRash ? "is-checked" : ""}`}
          >
            <span className="diaper-rash-copy">
              <span className="diaper-rash-title">{t("rash")}</span>
              <span className="diaper-rash-hint">{t("diaperRashHint")}</span>
            </span>
            <input
              type="checkbox"
              className="diaper-switch-input"
              name="rash"
              checked={diaperRash}
              onChange={(event) => setDiaperRash(event.target.checked)}
            />
            <span className="diaper-switch-track" aria-hidden="true">
              <span className="diaper-switch-thumb" />
            </span>
          </label>
        </>
      )}
      {kind === "sleep" && (
        <>
          <fieldset className="journal-sleep-choice">
            <legend>{t("sleepCategory")}</legend>
            <div>
              {(["nap", "night"] as const).map((category) => (
                <label key={category}>
                  <input
                    type="radio"
                    name="category"
                    value={category}
                    defaultChecked={
                      (editingEntry?.details.category ??
                        sleepCategoryDefault) === category
                    }
                  />
                  <span>{t(category)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {sleepMode === "completed" && (
            <>
              <TimeFieldPicker
                name="endTime"
                label={t("sleepEndTime")}
                value={sleepEndTime}
                onChange={(next) => {
                  setSleepEndTime(next);
                  setSleepEndError(false);
                }}
                defaultExpanded
              />
              {sleepEndError && (
                <p
                  id="sleep-end-error"
                  className="journal-sleep-error"
                  role="alert"
                >
                  {t("sleepEndAfterStart")}
                </p>
              )}
              {sleepDurationMs !== null && (
                <p className="journal-sleep-duration">
                  {t(
                    editingEntry?.details.pauses
                      ? "sleepDurationWithPauses"
                      : "duration",
                  )}
                  :{" "}
                  <strong>
                    {formatElapsed(Math.floor(sleepDurationMs / 1000))}
                  </strong>
                </p>
              )}
            </>
          )}
          <details
            className="journal-sleep-details"
            open={sleepDetailsOpen}
            onToggle={(event) => setSleepDetailsOpen(event.currentTarget.open)}
          >
            <summary>{t("sleepExtraDetails")}</summary>
            <div>
              <label>
                {t("location")}
                <OptionSelector
                  name="location"
                  title={t("location")}
                  defaultValue={String(editingEntry?.details.location ?? "")}
                >
                  <option value="">—</option>
                  {sleepLocations.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </OptionSelector>
              </label>
              <label>
                {t("fallAsleepMethod")}
                <OptionSelector
                  name="fallAsleepMethod"
                  title={t("fallAsleepMethod")}
                  defaultValue={String(
                    editingEntry?.details.fallAsleepMethod ?? "",
                  )}
                >
                  <option value="">—</option>
                  {sleepMethods.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </OptionSelector>
              </label>
              <label>
                {t("quality")}
                <OptionSelector
                  name="quality"
                  title={t("quality")}
                  defaultValue={String(editingEntry?.details.quality ?? "")}
                >
                  <option value="">—</option>
                  {sleepQualities.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </OptionSelector>
              </label>
              <label>
                {t("note")}
                <textarea
                  name="note"
                  maxLength={500}
                  defaultValue={editingEntry?.note ?? ""}
                />
              </label>
            </div>
          </details>
        </>
      )}
      {kind === "mpasi" && (
        <>
          {mpasiUnderSixMonths && (
            <p className="portal-message">{t("mpasiUnderSixMonths")}</p>
          )}
          <fieldset className="journal-food-catalog">
            <legend>{t("foods")}</legend>
            {foodCatalog.length === 0 && <p>{t("noFoods")}</p>}
            {foodCatalog.map((food) => (
              <div
                key={food.id}
                className={`journal-food-row${
                  food.reactionStatus === "confirmed_avoid"
                    ? " journal-food-avoid"
                    : ""
                }`}
              >
                <label>
                  <input
                    type="checkbox"
                    checked={selectedFoodIds.includes(food.id)}
                    onChange={(event) =>
                      setSelectedFoodIds((current) =>
                        event.target.checked
                          ? [...new Set([...current, food.id])]
                          : current.filter((id) => id !== food.id),
                      )
                    }
                  />
                  <span>{food.name}</span>
                  {food.isCommonAllergen && (
                    <span className="journal-chip">{t("commonAllergen")}</span>
                  )}
                  {food.reactionStatus === "confirmed_avoid" && (
                    <span className="journal-chip">{t("confirmedAvoid")}</span>
                  )}
                </label>
                <OptionSelector
                  aria-label={`${food.name} — ${t("reactionStatus")}`}
                  title={`${food.name} — ${t("reactionStatus")}`}
                  value={food.reactionStatus}
                  onChange={(next) => void updateFoodReaction(food.id, next)}
                >
                  <option value="none">{t("reactionNone")}</option>
                  <option value="suspected">{t("reactionSuspected")}</option>
                  <option value="confirmed_avoid">
                    {t("reactionConfirmedAvoid")}
                  </option>
                </OptionSelector>
              </div>
            ))}
          </fieldset>
          {!editingEntry && (
            <label>
              {t("newFoods")}
              <input name="foods" placeholder={t("foodsPlaceholder")} />
            </label>
          )}
          {foodCatalog.some(
            (food) =>
              selectedFoodIds.includes(food.id) &&
              food.reactionStatus === "confirmed_avoid",
          ) && <p className="portal-message">{t("avoidWarning")}</p>}
          <label>
            {t("mealType")}
            <OptionSelector
              name="mealType"
              title={t("mealType")}
              defaultValue={String(editingEntry?.details.mealType ?? "sarapan")}
            >
              {["sarapan", "makan_siang", "makan_malam", "selingan"].map(
                (v) => (
                  <option key={v} value={v}>
                    {t(`mealType_${v}`)}
                  </option>
                ),
              )}
            </OptionSelector>
          </label>
          <label>
            {t("texture")}
            <OptionSelector
              name="texture"
              title={t("texture")}
              defaultValue={String(
                editingEntry?.details.texture ?? "puree_halus",
              )}
            >
              {[
                "puree_halus",
                "saring_lumat",
                "cincang_halus",
                "cincang_kasar",
                "finger_food",
                "makanan_keluarga",
              ].map((v) => (
                <option key={v} value={v}>
                  {t(`texture_${v}`)}
                </option>
              ))}
            </OptionSelector>
          </label>
          <div className="portal-form-row">
            <label>
              {t("portionEaten")}
              <OptionSelector
                name="portionEaten"
                title={t("portionEaten")}
                defaultValue={String(editingEntry?.details.portionEaten ?? "")}
              >
                <option value="">—</option>
                {[
                  "habis",
                  "sebagian_besar",
                  "setengah",
                  "sedikit",
                  "menolak",
                ].map((v) => (
                  <option key={v} value={v}>
                    {t(`portion_${v}`)}
                  </option>
                ))}
              </OptionSelector>
            </label>
            <label>
              {t("spoons")}
              <input
                name="spoons"
                type="number"
                min="0.1"
                step="0.1"
                defaultValue={
                  editingEntry?.details.spoons != null
                    ? String(editingEntry.details.spoons)
                    : ""
                }
              />
            </label>
          </div>
          <label>
            {t("reaction")}
            <OptionSelector
              name="reaction"
              title={t("reaction")}
              defaultValue={String(
                (
                  editingEntry?.details.reaction as
                    { kind?: string } | undefined
                )?.kind ?? "none",
              )}
            >
              <option value="none">{t("reactionKind_none")}</option>
              {["ruam", "muntah", "diare", "bengkak", "gatal", "lainnya"].map(
                (v) => (
                  <option key={v} value={v}>
                    {t(`reactionKind_${v}`)}
                  </option>
                ),
              )}
            </OptionSelector>
          </label>
        </>
      )}
      {kind === "pumping" && (
        <>
          <div className="clean-segmented-field">
            <span className="clean-field-label">{t("sideMode")}</span>
            <input type="hidden" name="sideMode" value={pumpingMode} />
            <div
              className="clean-segmented-row"
              role="group"
              aria-label={t("sideMode")}
            >
              {(["combined", "separate"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`clean-segmented-btn ${pumpingMode === mode ? "is-active" : ""}`}
                  aria-pressed={pumpingMode === mode}
                  onClick={() => setPumpingMode(mode)}
                >
                  {t(mode)}
                </button>
              ))}
            </div>
          </div>
          {(editingEntry || pumpingLogMode === "completed") && (
            <>
              {pumpingMode === "combined" ? (
                <PumpingAmount
                  name="amountMl"
                  label={t("amountMl")}
                  maximum={2000}
                  initialValue={defaultPumpCombinedMl}
                />
              ) : (
                <div className="pump-separate-wrap">
                  <div className="pump-separate-grid">
                    <PumpingAmount
                      name="leftMl"
                      label={t("leftMl")}
                      maximum={1000}
                      initialValue={defaultPumpLeftMl}
                      compact
                      onValueChange={setPumpLeftLive}
                    />
                    <PumpingAmount
                      name="rightMl"
                      label={t("rightMl")}
                      maximum={1000}
                      initialValue={defaultPumpRightMl}
                      compact
                      onValueChange={setPumpRightLive}
                    />
                  </div>
                  <div className="pump-total-pill">
                    <span>{t("total")}</span>
                    <strong>{pumpLeftLive + pumpRightLive} ml</strong>
                  </div>
                </div>
              )}
              {!editingEntry && (
                <div className="clean-segmented-field">
                  <span className="clean-field-label">
                    {t("pumpDurationOptional")}
                  </span>
                  <div
                    className="pump-duration-chips"
                    role="group"
                    aria-label={t("pumpDurationOptional")}
                  >
                    {[0, 10, 15, 20, 30].map((mins) => {
                      const active = pumpingDurationMin === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          className={`pump-preset-chip ${active ? "is-active" : ""}`}
                          aria-pressed={active}
                          onClick={() => setPumpingDurationMin(mins)}
                        >
                          {mins === 0 ? "—" : `${mins}m`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
      {kind === "medicine" && (
        <>
          <label>
            {t("medicineName")}
            <input
              name="medicine"
              maxLength={60}
              placeholder={t("medPlanNamePlaceholder")}
              required
              defaultValue={String(seedDetails?.name ?? "")}
            />
          </label>
          <div className="portal-form-row">
            <label>
              {t("dose")}
              <input
                name="dose"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="any"
                placeholder="2.5"
                required
                defaultValue={
                  seedDetails?.dose != null ? String(seedDetails.dose) : ""
                }
              />
            </label>
            <label>
              {t("unit")}
              <OptionSelector
                name="unit"
                title={t("unit")}
                defaultValue={String(seedDetails?.unit ?? "ml")}
              >
                {[
                  "ml",
                  "mg",
                  "tetes",
                  "tablet",
                  "sachet",
                  "puff",
                  "oles",
                  "lainnya",
                ].map((v) => (
                  <option key={v} value={v}>
                    {t(`medUnit_${v}`)}
                  </option>
                ))}
              </OptionSelector>
            </label>
          </div>
          <label>
            {t("route")}
            <OptionSelector
              name="route"
              title={t("route")}
              defaultValue={String(seedDetails?.route ?? "")}
            >
              <option value="">—</option>
              {[
                "oral",
                "tetes_hidung",
                "tetes_mata",
                "tetes_telinga",
                "oles",
                "supositoria",
                "inhalasi",
                "lainnya",
              ].map((v) => (
                <option key={v} value={v}>
                  {t(`medRoute_${v}`)}
                </option>
              ))}
            </OptionSelector>
          </label>
          <div className="portal-form-row">
            <label>
              {t("temperatureC")}
              <input
                name="temperatureC"
                type="number"
                min="34"
                max="43"
                step="0.1"
                placeholder={t("temperaturePlaceholder")}
                defaultValue={
                  seedDetails?.temperatureC != null
                    ? String(seedDetails.temperatureC)
                    : ""
                }
              />
            </label>
            <label>
              {t("reason")}
              <input
                name="reason"
                maxLength={100}
                placeholder={t("medReasonPlaceholder")}
                defaultValue={String(seedDetails?.reason ?? "")}
              />
            </label>
          </div>
          <div className="medicine-symptoms-field">
            <span className="today-section-label">{t("symptomsLabel")}</span>
            <div className="journal-time-chips">
              {[
                "fever",
                "cough",
                "runny_nose",
                "congestion",
                "vomiting",
                "diarrhea",
                "rash",
                "fussy",
                "ear_pain",
                "poor_appetite",
              ].map((symptom) => {
                const active = selectedSymptoms.includes(symptom);
                return (
                  <button
                    key={symptom}
                    type="button"
                    aria-pressed={active}
                    className={`portal-inline-button symptom-chip${active ? " is-active" : ""}`}
                    onClick={() =>
                      setSelectedSymptoms((current) =>
                        current.includes(symptom)
                          ? current.filter((item) => item !== symptom)
                          : [...current, symptom],
                      )
                    }
                  >
                    {t(`symptom_${symptom}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <label>
            {t("nextDoseHours")}
            <input
              name="nextDoseInHours"
              type="number"
              min="1"
              max="48"
              placeholder={t("medNextDosePlaceholder")}
              defaultValue={
                seedDetails?.nextDoseInHours != null
                  ? String(seedDetails.nextDoseInHours)
                  : ""
              }
            />
          </label>
        </>
      )}
      {kind === "symptom" && (
        <>
          <div className="portal-form-row">
            <label>
              {t("temperatureC")}
              <input
                name="temperatureC"
                type="number"
                min="34"
                max="43"
                step="0.1"
                placeholder={t("temperaturePlaceholder")}
                value={symptomTempDraft}
                onChange={(event) => {
                  setSymptomTempDraft(event.target.value);
                  if (symptomValidationError) setSymptomValidationError("");
                }}
              />
            </label>
            <label>
              {t("tempSiteLabel")}
              <OptionSelector
                name="measurementSite"
                title={t("tempSiteLabel")}
                defaultValue={String(seedDetails?.measurementSite ?? "")}
              >
                <option value="">{t("optional")}</option>
                {["forehead", "ear", "armpit", "rectal", "oral"].map((site) => (
                  <option key={site} value={site}>
                    {t(`tempSite_${site}`)}
                  </option>
                ))}
              </OptionSelector>
            </label>
          </div>
          {symptomTempDraft !== "" &&
            Number.isFinite(Number(symptomTempDraft)) && (
              <div
                className={`symptom-temp-badge ${
                  Number(symptomTempDraft) >= 38
                    ? "is-fever"
                    : Number(symptomTempDraft) >= 37.5
                      ? "is-elevated"
                      : "is-normal"
                }`}
              >
                {Number(symptomTempDraft) >= 38
                  ? t("tempStatusFever")
                  : Number(symptomTempDraft) >= 37.5
                    ? t("tempStatusElevated")
                    : t("tempStatusNormal")}
              </div>
            )}
          <label>
            {t("symptomSeverityLabel")}
            <OptionSelector
              name="severity"
              title={t("symptomSeverityLabel")}
              defaultValue={String(seedDetails?.severity ?? "")}
            >
              <option value="">{t("optional")}</option>
              {["mild", "moderate", "severe"].map((level) => (
                <option key={level} value={level}>
                  {t(`symptomSeverity_${level}`)}
                </option>
              ))}
            </OptionSelector>
          </label>
          <div className="medicine-symptoms-field">
            <span className="today-section-label">{t("symptomsLabel")}</span>
            <div className="journal-time-chips">
              {[
                "fever",
                "cough",
                "runny_nose",
                "congestion",
                "vomiting",
                "diarrhea",
                "rash",
                "fussy",
                "ear_pain",
                "poor_appetite",
              ].map((symptom) => {
                const active = selectedSymptoms.includes(symptom);
                return (
                  <button
                    key={symptom}
                    type="button"
                    aria-pressed={active}
                    className={`portal-inline-button symptom-chip${active ? " is-active" : ""}`}
                    onClick={() => {
                      if (symptomValidationError) setSymptomValidationError("");
                      setSelectedSymptoms((current) =>
                        current.includes(symptom)
                          ? current.filter((item) => item !== symptom)
                          : [...current, symptom],
                      );
                    }}
                  >
                    {t(`symptom_${symptom}`)}
                  </button>
                );
              })}
            </div>
          </div>
          {symptomValidationError && (
            <p className="portal-error" role="alert">
              {symptomValidationError}
            </p>
          )}
        </>
      )}
      {kind !== "sleep" &&
        (noteOpen ? (
          <label>
            {t("note")}
            <textarea
              className={
                kind === "breastfeed" || kind === "pumping"
                  ? "journal-dbf-note-input"
                  : undefined
              }
              name="note"
              maxLength={500}
              defaultValue={editingEntry?.note ?? ""}
            />
          </label>
        ) : (
          <button
            className={
              kind === "breastfeed" ||
              kind === "pumping" ||
              kind === "diaper" ||
              kind === "medicine" ||
              kind === "symptom"
                ? "portal-secondary journal-dbf-note"
                : "portal-inline-button"
            }
            type="button"
            onClick={() => setNoteOpen(true)}
          >
            + {t("note")}
          </button>
        ))}
      <div className="portal-actions">
        <button className="portal-primary" disabled={busy} type="submit">
          {t(
            kind === "sleep" && !editingEntry && sleepMode === "running"
              ? "sleepStartTimer"
              : kind === "breastfeed" &&
                  !editingEntry &&
                  breastfeedMode === "timer"
                ? "dbfStartTimer"
                : kind === "pumping" &&
                    !editingEntry &&
                    pumpingLogMode === "timer"
                  ? "pumpStartCta"
                  : "save",
          )}
        </button>
        <button className="portal-secondary" type="button" onClick={onClose}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
