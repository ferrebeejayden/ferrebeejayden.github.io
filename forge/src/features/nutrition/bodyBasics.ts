/**
 * Body basics for nutrition targets (sex, age, height, weight): whether they are saved and usable,
 * and saving them from Nutrition › Targets when setup skipped them (audit HH-6).
 */
import { ageFromBirthDate, birthDateFromAge } from '@/core/dates';
import type { Sex } from '@/core/types';
import { batch } from '@/db/bus';
import { db } from '@/db/driver';
import { latestBodyFat, latestWeightKg, logMeasurement } from '@/db/repos/body';
import { updateProfile } from '@/db/repos/settings';

/** What the body basics need to be usable (the same limits as setup's Body step). */
export function bodyBasicsValid(b: { sex: Sex | null; age: number | null; heightCm: number | null; weightKg: number | null; bodyFat: number | null }): boolean {
  return (
    !!b.sex &&
    b.age != null &&
    b.age >= 13 &&
    b.age <= 100 &&
    b.heightCm != null &&
    b.heightCm > 100 &&
    b.heightCm < 250 &&
    b.weightKg != null &&
    b.weightKg > 30 &&
    b.weightKg < 350 &&
    (b.bodyFat == null || (b.bodyFat >= 3 && b.bodyFat <= 60))
  );
}

/** True when targets can be worked out: sex, a birth date, a height and a weigh-in are saved. */
export const hasBodyBasics = (p: { sex: Sex | null; birth_date: string | null; height_cm: number | null }, weightKg: number | null): boolean =>
  !!p.sex && !!p.birth_date && !!p.height_cm && !!weightKg;

/**
 * Saves body basics in one transaction: sex, age (an exact birth date is kept when the age is the
 * same) and height on the profile, and a weigh-in / body fat only when new or changed.
 */
export function saveBodyBasics(b: { sex: Sex; age: number; heightCm: number; weightKg: number; bodyFat: number | null }, existingBirthDate: string | null): void {
  const latestKg = latestWeightKg();
  const latestBf = latestBodyFat();
  batch(() =>
    db().tx(() => {
      updateProfile({
        sex: b.sex,
        birth_date: existingBirthDate && ageFromBirthDate(existingBirthDate) === b.age ? existingBirthDate : birthDateFromAge(b.age),
        height_cm: b.heightCm,
      });
      if (latestKg == null || Math.abs(b.weightKg - latestKg) >= 0.05) logMeasurement({ kind: 'weight', value: b.weightKg });
      if (b.bodyFat != null && (latestBf == null || Math.abs(b.bodyFat - latestBf) >= 0.05)) logMeasurement({ kind: 'body_fat', value: b.bodyFat });
    }),
  );
}
