import {
  sortFieldsInTabOrder,
  validateFieldValue,
  type FormFieldDefinition,
  type FormFieldOption,
  type FormFieldValue,
  type ListFormFieldDefinition,
  type RadioFormFieldDefinition,
} from "./form-fields.ts";

export class FormFieldValidationError extends Error {
  readonly code = "FORM_FIELD_INVALID" as const;
  readonly fieldId: string;
  readonly reason: string;

  constructor(options: { fieldId: string; reason: string }) {
    super(`Invalid value for form field "${options.fieldId}": ${options.reason}`);
    this.name = "FormFieldValidationError";
    this.fieldId = options.fieldId;
    this.reason = options.reason;
  }
}

export class FormFieldNotFoundError extends Error {
  readonly code = "FORM_FIELD_NOT_FOUND" as const;
  readonly fieldId: string;

  constructor(fieldId: string) {
    super(`Form field "${fieldId}" was not found.`);
    this.name = "FormFieldNotFoundError";
    this.fieldId = fieldId;
  }
}

export class DuplicateAnnotationIdError extends Error {
  readonly code = "DUPLICATE_ANNOTATION_ID" as const;
  readonly annotationId: string;
  readonly fieldIds: readonly [string, string];

  constructor(options: {
    annotationId: string;
    existingFieldId: string;
    duplicateFieldId: string;
  }) {
    super(
      `Duplicate annotation id "${options.annotationId}" shared by form fields "${options.existingFieldId}" and "${options.duplicateFieldId}".`,
    );
    this.name = "DuplicateAnnotationIdError";
    this.annotationId = options.annotationId;
    this.fieldIds = Object.freeze([options.existingFieldId, options.duplicateFieldId] as const);
  }
}

const RADIO_UNSELECTED = false;

export interface PdfAnnotationStoragePayload {
  [annotationId: string]: { value: string | boolean | readonly string[] };
}

export interface FormFillState {
  getOrderedFields(): readonly FormFieldDefinition[];
  getValue(fieldId: string): FormFieldValue;
  setValue(options: { fieldId: string; value: FormFieldValue }): void;
  isDirty(): boolean;
  getDirtyFieldIds(): readonly string[];
  resetField(fieldId: string): void;
  resetAll(): void;
  toAnnotationStoragePayload(): PdfAnnotationStoragePayload;
}

function cloneFieldValue(value: FormFieldValue): FormFieldValue {
  if (Array.isArray(value)) {
    return [...value];
  }
  return value;
}

function orderListValues(options: {
  field: ListFormFieldDefinition;
  values: readonly string[];
}): string[] {
  const selected = new Set(options.values);
  const ordered: string[] = [];
  // pdf.js writes /I by scanning options once against stored values in order, so out-of-order values drop choices on save.
  for (const option of options.field.options) {
    if (selected.delete(option.value)) {
      ordered.push(option.value);
    }
  }
  for (const remaining of selected) {
    ordered.push(remaining);
  }
  return ordered;
}

function normalizeStoredValue(options: {
  field: FormFieldDefinition;
  value: FormFieldValue;
}): FormFieldValue {
  const { field, value } = options;
  if (field.kind === "list" && Array.isArray(value)) {
    return orderListValues({ field, values: value });
  }
  return cloneFieldValue(value);
}

function getInitialValue(field: FormFieldDefinition): FormFieldValue {
  switch (field.kind) {
    case "text":
      return field.initialValue;
    case "checkbox":
      return field.initialValue;
    case "radio":
      return field.initialSelected;
    case "dropdown":
      return field.initialValue;
    case "list":
      return [...field.initialValues];
    case "date":
      return field.initialValue;
  }
}

function areFieldValuesEqual(first: FormFieldValue, second: FormFieldValue): boolean {
  if (Array.isArray(first) && Array.isArray(second)) {
    if (first.length !== second.length) {
      return false;
    }
    return first.every((entry, index) => entry === second[index]);
  }
  return first === second;
}

function freezeOptions(options: readonly FormFieldOption[]): readonly FormFieldOption[] {
  return Object.freeze(options.map((option) => Object.freeze({ ...option })));
}

function freezeFieldDefinition(field: FormFieldDefinition): FormFieldDefinition {
  const rect = Object.freeze([
    field.rect[0],
    field.rect[1],
    field.rect[2],
    field.rect[3],
  ] as const);
  switch (field.kind) {
    case "text":
      return Object.freeze({ ...field, rect });
    case "checkbox":
      return Object.freeze({ ...field, rect });
    case "radio":
      return Object.freeze({ ...field, rect });
    case "dropdown":
      return Object.freeze({
        ...field,
        rect,
        options: freezeOptions(field.options),
      });
    case "list":
      return Object.freeze({
        ...field,
        rect,
        options: freezeOptions(field.options),
        initialValues: Object.freeze([...field.initialValues]),
      });
    case "date":
      return Object.freeze({ ...field, rect });
  }
}

export function createFormFillState(fields: readonly FormFieldDefinition[]): FormFillState {
  const orderedFields = Object.freeze(
    sortFieldsInTabOrder(fields).map((field) => freezeFieldDefinition(field)),
  );
  const fieldById = new Map<string, FormFieldDefinition>();
  const fieldIdByAnnotationId = new Map<string, string>();
  const initialValues = new Map<string, FormFieldValue>();
  const currentValues = new Map<string, FormFieldValue>();
  const radioGroups = new Map<string, RadioFormFieldDefinition[]>();

  for (const field of orderedFields) {
    if (fieldById.has(field.id)) {
      throw new FormFieldValidationError({
        fieldId: field.id,
        reason: `Duplicate form field id "${field.id}".`,
      });
    }
    // pdf.js annotationStorage keys changed values by annotationId, so sharing one would overwrite edits.
    const existingFieldId = fieldIdByAnnotationId.get(field.annotationId);
    if (existingFieldId !== undefined) {
      throw new DuplicateAnnotationIdError({
        annotationId: field.annotationId,
        existingFieldId,
        duplicateFieldId: field.id,
      });
    }

    fieldById.set(field.id, field);
    fieldIdByAnnotationId.set(field.annotationId, field.id);
    const initialValue = normalizeStoredValue({ field, value: getInitialValue(field) });
    initialValues.set(field.id, cloneFieldValue(initialValue));
    currentValues.set(field.id, cloneFieldValue(initialValue));

    if (field.kind === "radio") {
      const group = radioGroups.get(field.groupName);
      if (group) {
        group.push(field);
      } else {
        radioGroups.set(field.groupName, [field]);
      }
    }
  }

  function requireField(fieldId: string): FormFieldDefinition {
    const field = fieldById.get(fieldId);
    if (!field) {
      throw new FormFieldNotFoundError(fieldId);
    }
    return field;
  }

  function isFieldDirty(fieldId: string): boolean {
    const current = currentValues.get(fieldId);
    const initial = initialValues.get(fieldId);
    if (current === undefined || initial === undefined) {
      throw new FormFieldNotFoundError(fieldId);
    }
    return !areFieldValuesEqual(current, initial);
  }

  function clearRadioSiblings(options: { selectedField: RadioFormFieldDefinition }): void {
    const { selectedField } = options;
    const siblings = radioGroups.get(selectedField.groupName) ?? [];
    for (const sibling of siblings) {
      if (
        sibling.id !== selectedField.id &&
        sibling.readOnly &&
        currentValues.get(sibling.id) === true
      ) {
        throw new FormFieldValidationError({
          fieldId: selectedField.id,
          reason: `Cannot select "${selectedField.name}" because selected sibling "${sibling.name}" is read-only.`,
        });
      }
    }
    // Radio options in the same group are mutually exclusive; selecting one clears its siblings.
    for (const sibling of siblings) {
      if (sibling.id !== selectedField.id && currentValues.get(sibling.id) === true) {
        currentValues.set(sibling.id, RADIO_UNSELECTED);
      }
    }
  }

  return {
    getOrderedFields(): readonly FormFieldDefinition[] {
      return orderedFields;
    },

    getValue(fieldId: string): FormFieldValue {
      requireField(fieldId);
      const value = currentValues.get(fieldId);
      if (value === undefined) {
        throw new FormFieldNotFoundError(fieldId);
      }
      return cloneFieldValue(value);
    },

    setValue(options: { fieldId: string; value: FormFieldValue }): void {
      const { fieldId, value } = options;
      const field = requireField(fieldId);
      const validation = validateFieldValue({ field, value });
      if (!validation.valid) {
        throw new FormFieldValidationError({
          fieldId,
          reason: validation.reason,
        });
      }

      if (field.kind === "radio" && value === true) {
        clearRadioSiblings({ selectedField: field });
      }

      currentValues.set(fieldId, normalizeStoredValue({ field, value }));
    },

    isDirty(): boolean {
      for (const field of orderedFields) {
        if (isFieldDirty(field.id)) {
          return true;
        }
      }
      return false;
    },

    getDirtyFieldIds(): readonly string[] {
      const dirtyFieldIds: string[] = [];
      for (const field of orderedFields) {
        if (isFieldDirty(field.id)) {
          dirtyFieldIds.push(field.id);
        }
      }
      return dirtyFieldIds;
    },

    resetField(fieldId: string): void {
      const field = requireField(fieldId);
      const initial = initialValues.get(fieldId);
      if (initial === undefined) {
        throw new FormFieldNotFoundError(fieldId);
      }

      if (field.kind === "radio" && initial === true) {
        clearRadioSiblings({ selectedField: field });
      }

      currentValues.set(fieldId, cloneFieldValue(initial));
    },

    resetAll(): void {
      for (const field of orderedFields) {
        const initial = initialValues.get(field.id);
        if (initial !== undefined) {
          currentValues.set(field.id, cloneFieldValue(initial));
        }
      }
    },

    toAnnotationStoragePayload(): PdfAnnotationStoragePayload {
      const payload: PdfAnnotationStoragePayload = {};
      for (const field of orderedFields) {
        if (!isFieldDirty(field.id)) {
          continue;
        }
        const current = currentValues.get(field.id);
        if (current !== undefined) {
          payload[field.annotationId] = {
            value: cloneFieldValue(current),
          };
        }
      }
      return payload;
    },
  };
}
