// Pulungan et al., Indonesian National Synthetic Growth Charts (2018), Tables 3 and 4.
// https://actascientific.com/ASPE/ASPE-01-0006.php — Creative Commons Attribution.
// Selected published p3, p50 and p97 values; no interpolation.

import {
  bfaReferenceFemale,
  bfaReferenceMale,
  hcfaReferenceFemale,
  hcfaReferenceMale,
  lhfaReferenceFemale,
  lhfaReferenceMale,
  wfaReferenceFemale,
  wfaReferenceMale,
  wflhReferenceFemale,
  wflhReferenceMale,
  type BfaReferenceRow,
  type HcfaReferenceRow,
  type LhfaReferenceRow,
  type WfaReferenceRow,
  type WflhReferenceRow,
} from "@familycradle/shared";

export function indonesianReference(
  sex: "male" | "female",
  birthDate: string,
  metric: "weight" | "height" | "head" | "bmi",
) {
  const birthTime = Date.parse(`${birthDate}T00:00:00Z`);
  if (metric === "weight") {
    const rows = sex === "male" ? wfaReferenceMale : wfaReferenceFemale;
    const uniqueRows: WfaReferenceRow[] = [];
    for (const row of [...rows].sort(
      (left, right) => left.ageDays - right.ageDays,
    )) {
      const previous = uniqueRows.at(-1);
      if (previous && Math.abs(previous.ageDays - row.ageDays) < 1) {
        continue;
      }
      uniqueRows.push(row);
    }
    return uniqueRows.map((row) => ({
      ageYears: row.ageDays / 365.25,
      time: birthTime + row.ageDays * 86_400_000,
      values: [row.zMinus2, row.p50, row.zPlus2] as const,
      lms: { l: row.l, m: row.m, s: row.s },
      sd: null,
    }));
  }
  if (metric === "head") {
    const rows = sex === "male" ? hcfaReferenceMale : hcfaReferenceFemale;
    const selected: HcfaReferenceRow[] = [];
    for (const row of [...rows].sort(
      (left, right) => left.ageDays - right.ageDays,
    )) {
      if (row.ageDays <= 91 && row.ageUnit !== "weeks") continue;
      if (row.ageDays > 91 && row.ageUnit !== "months") continue;
      const previous = selected.at(-1);
      if (previous && Math.abs(previous.ageDays - row.ageDays) < 1) continue;
      selected.push(row);
    }
    return selected.map((row) => ({
      ageYears: row.ageDays / 365.25,
      time: birthTime + row.ageDays * 86_400_000,
      values: [row.minus2, row.median, row.plus2] as const,
      lms: { l: row.l, m: row.m, s: row.s },
      sd: row.sd,
    }));
  }
  if (metric === "bmi") {
    const rows = sex === "male" ? bfaReferenceMale : bfaReferenceFemale;
    const selected: BfaReferenceRow[] = [];
    for (const row of [...rows].sort(
      (left, right) => left.ageDays - right.ageDays,
    )) {
      if (row.ageDays <= 91 && row.ageUnit !== "weeks") continue;
      if (row.ageDays > 91 && row.ageUnit !== "months") continue;
      const previous = selected.at(-1);
      if (previous && Math.abs(previous.ageDays - row.ageDays) < 1) continue;
      selected.push(row);
    }
    return selected.map((row) => ({
      ageYears: row.ageDays / 365.25,
      time: birthTime + row.ageDays * 86_400_000,
      values: [row.minus2, row.median, row.plus2] as const,
      lms: { l: row.l, m: row.m, s: row.s },
      sd: null,
    }));
  }
  const rows = sex === "male" ? lhfaReferenceMale : lhfaReferenceFemale;
  const selected: LhfaReferenceRow[] = [];
  for (const row of [...rows].sort(
    (left, right) => left.ageDays - right.ageDays,
  )) {
    if (row.ageDays <= 91 && row.ageUnit !== "weeks") continue;
    if (
      row.ageDays > 91 &&
      row.ageDays < 730.5 &&
      (row.measurementType !== "recumbent_length" || row.ageUnit !== "months")
    )
      continue;
    if (row.ageDays >= 730.5 && row.measurementType !== "standing_height")
      continue;
    const previous = selected.at(-1);
    if (previous && Math.abs(previous.ageDays - row.ageDays) < 1) continue;
    selected.push(row);
  }
  return selected.map((row) => ({
    ageYears: row.ageDays / 365.25,
    time: birthTime + row.ageDays * 86_400_000,
    values: [row.minus2, row.median, row.plus2] as const,
    lms: { l: row.l, m: row.m, s: row.s },
    sd: null,
  }));
}

export function weightForLengthReference(
  sex: "male" | "female",
  mode: "recumbent_length" | "standing_height",
) {
  const rows: readonly WflhReferenceRow[] =
    sex === "male" ? wflhReferenceMale : wflhReferenceFemale;
  return rows
    .filter((row) => row.measurementType === mode)
    .sort((left, right) => left.lengthCm - right.lengthCm)
    .map((row) => ({
      lengthCm: row.lengthCm,
      values: [row.minus2, row.median, row.plus2] as const,
      lms: { l: row.l, m: row.m, s: row.s },
    }));
}
