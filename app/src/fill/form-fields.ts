export interface FormFieldOption {
  readonly value: string;
  readonly label: string;
}

export type DateFieldFormat = "YYYY-MM-DD" | "MM/DD/YYYY" | "DD/MM/YYYY";

export type FormFieldValue = string | boolean | readonly string[];

export type FormFieldValidationResult =
  | { valid: true }
  | { valid: false; reason: string };

interface FormFieldBase {
  id: string;
  annotationId: string;
  name: string;
  pageNumber: number;
  tabOrder: number | null;
  rect: readonly [number, number, number, number];
  readOnly: boolean;
  required: boolean;
}

export interface TextFormFieldDefinition extends FormFieldBase {
  kind: "text";
  initialValue: string;
  maxLength?: number;
  multiline: boolean;
  comb: boolean;
}

export interface CheckboxFormFieldDefinition extends FormFieldBase {
  kind: "checkbox";
  initialValue: boolean;
  exportValue: string;
}

export interface RadioFormFieldDefinition extends FormFieldBase {
  kind: "radio";
  groupName: string;
  optionValue: string;
  initialSelected: boolean;
}

export interface DropdownFormFieldDefinition extends FormFieldBase {
  kind: "dropdown";
  options: readonly FormFieldOption[];
  initialValue: string;
  editable: boolean;
}

export interface ListFormFieldDefinition extends FormFieldBase {
  kind: "list";
  options: readonly FormFieldOption[];
  initialValues: readonly string[];
  multiSelect: boolean;
}

export interface DateFormFieldDefinition extends FormFieldBase {
  kind: "date";
  initialValue: string;
  format: DateFieldFormat;
}

export type FormFieldDefinition =
  | TextFormFieldDefinition
  | CheckboxFormFieldDefinition
  | RadioFormFieldDefinition
  | DropdownFormFieldDefinition
  | ListFormFieldDefinition
  | DateFormFieldDefinition;

function hasExplicitTabOrder(field: FormFieldDefinition): field is FormFieldDefinition & { tabOrder: number } {
  return field.tabOrder !== null && Number.isFinite(field.tabOrder);
}

function compareByGeometry(first: FormFieldDefinition, second: FormFieldDefinition): number {
  // PDF coordinates put the origin at the bottom-left, so a larger top edge (rect[3]) is higher on the page.
  const topDifference = second.rect[3] - first.rect[3];
  if (topDifference !== 0) {
    return topDifference;
  }

  return first.rect[0] - second.rect[0];
}

export function sortFieldsInTabOrder(
  fields: readonly FormFieldDefinition[],
): readonly FormFieldDefinition[] {
  return [...fields].sort((first, second) => {
    const pageDifference = first.pageNumber - second.pageNumber;
    if (pageDifference !== 0) {
      return pageDifference;
    }

    const firstHasTabOrder = hasExplicitTabOrder(first);
    const secondHasTabOrder = hasExplicitTabOrder(second);

    if (firstHasTabOrder && secondHasTabOrder) {
      const tabOrderDifference = first.tabOrder - second.tabOrder;
      if (tabOrderDifference !== 0) {
        return tabOrderDifference;
      }
      return compareByGeometry(first, second);
    }

    // Explicit form tab order always takes priority over geometric fallback within the same page.
    if (firstHasTabOrder !== secondHasTabOrder) {
      return firstHasTabOrder ? -1 : 1;
    }

    return compareByGeometry(first, second);
  });
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(options: { year: number; month: number }): number {
  const { year, month } = options;
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function parseDateParts(options: {
  value: string;
  format: DateFieldFormat;
}): { year: number; month: number; day: number } | null {
  const { value, format } = options;

  if (format === "YYYY-MM-DD") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
      return null;
    }
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    };
  }

  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) {
    return null;
  }

  if (format === "MM/DD/YYYY") {
    return {
      month: Number(match[1]),
      day: Number(match[2]),
      year: Number(match[3]),
    };
  }

  return {
    day: Number(match[1]),
    month: Number(match[2]),
    year: Number(match[3]),
  };
}

function validateDateValue(options: {
  field: DateFormFieldDefinition;
  value: FormFieldValue;
}): FormFieldValidationResult {
  const { field, value } = options;
  if (typeof value !== "string") {
    return { valid: false, reason: `Date field "${field.name}" requires a string value.` };
  }

  // An empty string clears an unfilled date field without requiring a placeholder date.
  if (value === "") {
    return { valid: true };
  }

  const parts = parseDateParts({ value, format: field.format });
  if (parts === null) {
    return {
      valid: false,
      reason: `Date "${value}" for field "${field.name}" must match format ${field.format}.`,
    };
  }

  const { year, month, day } = parts;
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth({ year, month })) {
    return {
      valid: false,
      reason: `Date "${value}" for field "${field.name}" is not a valid calendar date.`,
    };
  }

  return { valid: true };
}

export function validateFieldValue(options: {
  field: FormFieldDefinition;
  value: FormFieldValue;
}): FormFieldValidationResult {
  const { field, value } = options;

  if (field.readOnly) {
    return {
      valid: false,
      reason: `Field "${field.name}" is read-only and cannot be edited.`,
    };
  }

  switch (field.kind) {
    case "text": {
      if (typeof value !== "string") {
        return { valid: false, reason: `Text field "${field.name}" requires a string value.` };
      }
      if (field.maxLength !== undefined && value.length > field.maxLength) {
        return {
          valid: false,
          reason: `Text for field "${field.name}" exceeds maximum length of ${field.maxLength}.`,
        };
      }
      return { valid: true };
    }

    case "checkbox": {
      if (typeof value !== "boolean") {
        return { valid: false, reason: `Checkbox field "${field.name}" requires a boolean value.` };
      }
      return { valid: true };
    }

    case "radio": {
      if (typeof value !== "boolean") {
        return { valid: false, reason: `Radio field "${field.name}" requires a boolean value.` };
      }
      return { valid: true };
    }

    case "dropdown": {
      if (typeof value !== "string") {
        return { valid: false, reason: `Dropdown field "${field.name}" requires a string value.` };
      }
      // Rule: non-editable dropdowns allow an empty value only when "" is listed in options
      // (editable combo boxes accept free text, including "").
      if (!field.editable) {
        const isKnownOption = field.options.some((option) => option.value === value);
        if (!isKnownOption) {
          return {
            valid: false,
            reason: `Value "${value}" is not an allowed option for dropdown field "${field.name}".`,
          };
        }
      }
      return { valid: true };
    }

    case "list": {
      if (!Array.isArray(value) || !value.every((entry): entry is string => typeof entry === "string")) {
        return {
          valid: false,
          reason: `List field "${field.name}" requires an array of string values.`,
        };
      }
      if (!field.multiSelect && value.length > 1) {
        return {
          valid: false,
          reason: `List field "${field.name}" allows at most one selected option.`,
        };
      }
      const allowedValues = new Set(field.options.map((option) => option.value));
      const seenValues = new Set<string>();
      for (const entry of value) {
        if (!allowedValues.has(entry)) {
          return {
            valid: false,
            reason: `Value "${entry}" is not an allowed option for list field "${field.name}".`,
          };
        }
        if (seenValues.has(entry)) {
          return {
            valid: false,
            reason: `List field "${field.name}" contains duplicate option "${entry}".`,
          };
        }
        seenValues.add(entry);
      }
      return { valid: true };
    }

    case "date": {
      return validateDateValue({ field, value });
    }
  }
}
