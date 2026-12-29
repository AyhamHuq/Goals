import type { CategoryUnit, FrequencyType, GoalType } from '../../types';

/** A type as the goal form sees it: an approved one from the list, or the one being proposed. */
export interface SelectedType {
  /** null while the type is only proposed (not created yet) */
  id: string | null;
  name: string;
  icon: string | null;
  goal_type: GoalType;
  units: CategoryUnit[];
  isNew: boolean;
}

export interface DetailsState {
  title: string;
  frequency: FrequencyType;
  target: string;
  start: string;
  /** The chosen unit's name; '' means the type's main unit */
  unit: string;
  addingUnit: boolean;
  newUnitName: string;
  newUnitRate: string;
  /** The existing unit the new one is compared with; '' means the main unit */
  newUnitRef: string;
}

export const emptyDetails: DetailsState = {
  title: '',
  frequency: 'total',
  target: '',
  start: '',
  unit: '',
  addingUnit: false,
  newUnitName: '',
  newUnitRate: '',
  newUnitRef: '',
};

export interface DetailsErrors {
  target?: string;
  start?: string;
  unit?: string;
  dates?: string;
}

export const mainUnitOf = (units: readonly CategoryUnit[]): CategoryUnit | undefined =>
  units.find((u) => u.is_main) ?? units[0];

/** The unit the goal will use: the chosen one, or the type's main unit. */
export function effectiveUnit(type: SelectedType, form: DetailsState): string {
  return form.addingUnit
    ? form.newUnitName.trim()
    : form.unit || mainUnitOf(type.units)?.name || '';
}

/** The existing unit a new unit is compared with: its choice, or the main unit. */
export function referenceUnit(type: SelectedType, form: DetailsState): CategoryUnit | undefined {
  return (
    type.units.find((u) => u.name === form.newUnitRef && u.to_base !== null) ??
    mainUnitOf(type.units)
  );
}

/** Units listed on a type card: "pages · juz", with "Latest reading · " in front for measurements. */
export function unitList(type: { goal_type: GoalType; units: readonly CategoryUnit[] }): string {
  const names = type.units.map((u) => u.name).join(' · ');
  return type.goal_type === 'measurement' ? `Latest reading · ${names}` : names;
}
