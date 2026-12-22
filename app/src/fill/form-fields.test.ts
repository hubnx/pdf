import { describe, expect, test } from "vitest";
import {
  sortFieldsInTabOrder,
  validateFieldValue,
  type CheckboxFormFieldDefinition,
  type DateFormFieldDefinition,
  type DropdownFormFieldDefinition,
  type FormFieldDefinition,
  type ListFormFieldDefinition,
  type RadioFormFieldDefinition,
  type TextFormFieldDefinition,
} from "./form-fields.ts";

function makeTextField(overrides: Partial<TextFormFieldDefinition> = {}): TextFormFieldDefinition {
  return {
    id: "text-1",
    annotationId: "ann-text-1",
    name: "Full name",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 700, 250, 720],
    readOnly: false,
    required: false,
    kind: "text",
    initialValue: "",
    multiline: false,
    comb: false,
    ...overrides,
  };
}

function makeCheckboxField(
  overrides: Partial<CheckboxFormFieldDefinition> = {},
): CheckboxFormFieldDefinition {
  return {
    id: "checkbox-1",
    annotationId: "ann-checkbox-1",
    name: "Agree to terms",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 650, 70, 670],
    readOnly: false,
    required: false,
    kind: "checkbox",
    initialValue: false,
    exportValue: "Yes",
    ...overrides,
  };
}

function makeRadioField(overrides: Partial<RadioFormFieldDefinition> = {}): RadioFormFieldDefinition {
  return {
    id: "radio-a",
    annotationId: "ann-radio-a",
    name: "Delivery standard",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 600, 70, 620],
    readOnly: false,
    required: false,
    kind: "radio",
    groupName: "delivery",
    optionValue: "standard",
    initialSelected: false,
    ...overrides,
  };
}

function makeDropdownField(
  overrides: Partial<DropdownFormFieldDefinition> = {},
): DropdownFormFieldDefinition {
  return {
    id: "dropdown-1",
    annotationId: "ann-dropdown-1",
    name: "Country",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 550, 200, 570],
    readOnly: false,
    required: false,
    kind: "dropdown",
    options: [
      { value: "gb", label: "United Kingdom" },
      { value: "us", label: "United States" },
    ],
    initialValue: "",
    editable: false,
    ...overrides,
  };
}

function makeListField(overrides: Partial<ListFormFieldDefinition> = {}): ListFormFieldDefinition {
  return {
    id: "list-1",
    annotationId: "ann-list-1",
    name: "Languages",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 450, 200, 520],
    readOnly: false,
    required: false,
    kind: "list",
    options: [
      { value: "en", label: "English" },
      { value: "fr", label: "French" },
      { value: "de", label: "German" },
    ],
    initialValues: [],
    multiSelect: false,
    ...overrides,
  };
}

function makeDateField(overrides: Partial<DateFormFieldDefinition> = {}): DateFormFieldDefinition {
  return {
    id: "date-1",
    annotationId: "ann-date-1",
    name: "Date signed",
    pageNumber: 1,
    tabOrder: null,
    rect: [50, 400, 180, 420],
    readOnly: false,
    required: false,
    kind: "date",
    initialValue: "",
    format: "YYYY-MM-DD",
    ...overrides,
  };
}

describe("sortFieldsInTabOrder", () => {
  test("Rule: form's own tab order takes priority over geometry", () => {
    const page2Tab0 = makeTextField({
      id: "p2-tab0",
      pageNumber: 2,
      tabOrder: 0,
      rect: [10, 100, 100, 120],
    });
    const page1NoTabTop = makeTextField({
      id: "p1-notab-top",
      pageNumber: 1,
      tabOrder: null,
      rect: [10, 750, 100, 780],
    });
    const page1Tab2 = makeTextField({
      id: "p1-tab2",
      pageNumber: 1,
      tabOrder: 2,
      rect: [200, 200, 300, 220],
    });
    const page1Tab0 = makeTextField({
      id: "p1-tab0",
      pageNumber: 1,
      tabOrder: 0,
      rect: [200, 100, 300, 120],
    });
    const page1Tab1 = makeTextField({
      id: "p1-tab1",
      pageNumber: 1,
      tabOrder: 1,
      rect: [10, 300, 100, 320],
    });
    const page2NoTab = makeTextField({
      id: "p2-notab",
      pageNumber: 2,
      tabOrder: null,
      rect: [10, 700, 100, 720],
    });

    const input: readonly FormFieldDefinition[] = [
      page2NoTab,
      page1NoTabTop,
      page1Tab2,
      page2Tab0,
      page1Tab0,
      page1Tab1,
    ];
    const originalOrder = input.map((field) => field.id);

    const sorted = sortFieldsInTabOrder(input);

    expect(sorted.map((field) => field.id)).toEqual([
      "p1-tab0",
      "p1-tab1",
      "p1-tab2",
      "p1-notab-top",
      "p2-tab0",
      "p2-notab",
    ]);
    // Input array must never be mutated.
    expect(input.map((field) => field.id)).toEqual(originalOrder);
  });

  test("Rule: geometric fallback sorts top-to-bottom then left-to-right", () => {
    const bottomLeft = makeTextField({
      id: "bottom-left",
      rect: [40, 100, 140, 120],
    });
    const topRight = makeTextField({
      id: "top-right",
      rect: [240, 700, 340, 720],
    });
    const topLeft = makeTextField({
      id: "top-left",
      rect: [40, 700, 140, 720],
    });
    const middleLeft = makeTextField({
      id: "middle-left",
      rect: [40, 400, 140, 420],
    });
    const middleRight = makeTextField({
      id: "middle-right",
      rect: [240, 400, 340, 420],
    });

    const sorted = sortFieldsInTabOrder([
      bottomLeft,
      topRight,
      middleRight,
      topLeft,
      middleLeft,
    ]);

    expect(sorted.map((field) => field.id)).toEqual([
      "top-left",
      "top-right",
      "middle-left",
      "middle-right",
      "bottom-left",
    ]);
  });

  test("Rule: equal explicit tabOrder values break ties geometrically", () => {
    const lowerRight = makeTextField({
      id: "lower-right",
      tabOrder: 1,
      rect: [200, 300, 300, 320],
    });
    const upperLeft = makeTextField({
      id: "upper-left",
      tabOrder: 1,
      rect: [50, 500, 150, 520],
    });

    const sorted = sortFieldsInTabOrder([lowerRight, upperLeft]);
    expect(sorted.map((field) => field.id)).toEqual(["upper-left", "lower-right"]);
  });
});

describe("validateFieldValue", () => {
  test("Rule: read-only, max-length, option-membership, and calendar-date rules reject bad input", () => {
    // Read-only refusal
    const readOnlyText = makeTextField({ readOnly: true, initialValue: "Locked" });
    const readOnlyResult = validateFieldValue({ field: readOnlyText, value: "Changed" });
    expect(readOnlyResult.valid).toBe(false);

    const readOnlyCheckbox = makeCheckboxField({ readOnly: true });
    expect(validateFieldValue({ field: readOnlyCheckbox, value: true }).valid).toBe(false);

    // Text maxLength enforcement
    const limitedText = makeTextField({ maxLength: 5 });
    expect(validateFieldValue({ field: limitedText, value: "12345" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: limitedText, value: "123456" }).valid).toBe(false);
    expect(validateFieldValue({ field: limitedText, value: true }).valid).toBe(false);

    // Checkbox and radio type checks
    const checkbox = makeCheckboxField();
    expect(validateFieldValue({ field: checkbox, value: true })).toEqual({ valid: true });
    expect(validateFieldValue({ field: checkbox, value: "Yes" }).valid).toBe(false);

    const radio = makeRadioField();
    expect(validateFieldValue({ field: radio, value: true })).toEqual({ valid: true });
    expect(validateFieldValue({ field: radio, value: "standard" }).valid).toBe(false);

    // Dropdown option membership (non-editable vs editable)
    const fixedDropdown = makeDropdownField({ editable: false });
    expect(validateFieldValue({ field: fixedDropdown, value: "gb" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: fixedDropdown, value: "" }).valid).toBe(false);
    expect(validateFieldValue({ field: fixedDropdown, value: "mars" }).valid).toBe(false);
    expect(validateFieldValue({ field: fixedDropdown, value: ["gb"] }).valid).toBe(false);

    const dropdownWithBlankOption = makeDropdownField({
      editable: false,
      options: [
        { value: "", label: "None" },
        { value: "gb", label: "United Kingdom" },
        { value: "us", label: "United States" },
      ],
    });
    expect(validateFieldValue({ field: dropdownWithBlankOption, value: "" })).toEqual({
      valid: true,
    });

    const editableDropdown = makeDropdownField({ editable: true });
    expect(validateFieldValue({ field: editableDropdown, value: "" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: editableDropdown, value: "Custom Country" })).toEqual({
      valid: true,
    });

    // List option membership, duplicates, and single-select enforcement
    const singleList = makeListField({ multiSelect: false });
    expect(validateFieldValue({ field: singleList, value: [] })).toEqual({ valid: true });
    expect(validateFieldValue({ field: singleList, value: ["en"] })).toEqual({ valid: true });
    expect(validateFieldValue({ field: singleList, value: ["en", "fr"] }).valid).toBe(false);
    expect(validateFieldValue({ field: singleList, value: ["es"] }).valid).toBe(false);
    expect(validateFieldValue({ field: singleList, value: "en" }).valid).toBe(false);

    const multiList = makeListField({ multiSelect: true });
    expect(validateFieldValue({ field: multiList, value: ["en", "de"] })).toEqual({ valid: true });
    expect(validateFieldValue({ field: multiList, value: ["en", "en"] }).valid).toBe(false);
    expect(validateFieldValue({ field: multiList, value: ["en", "unknown"] }).valid).toBe(false);

    // Calendar date validation across all three formats
    const isoDate = makeDateField({ format: "YYYY-MM-DD" });
    expect(validateFieldValue({ field: isoDate, value: "" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: isoDate, value: "2026-02-28" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: isoDate, value: "2024-02-29" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: isoDate, value: "2000-02-29" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: isoDate, value: "2026-02-30" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "2026-02-29" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "1900-02-29" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "2026-04-31" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "2026-13-01" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "0000-01-01" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: "2026-2-5" }).valid).toBe(false);
    expect(validateFieldValue({ field: isoDate, value: true }).valid).toBe(false);

    const usDate = makeDateField({ format: "MM/DD/YYYY" });
    expect(validateFieldValue({ field: usDate, value: "12/20/2026" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: usDate, value: "02/30/2026" }).valid).toBe(false);
    expect(validateFieldValue({ field: usDate, value: "20/12/2026" }).valid).toBe(false);

    const ukDate = makeDateField({ format: "DD/MM/YYYY" });
    expect(validateFieldValue({ field: ukDate, value: "20/12/2026" })).toEqual({ valid: true });
    expect(validateFieldValue({ field: ukDate, value: "30/02/2026" }).valid).toBe(false);
    expect(validateFieldValue({ field: ukDate, value: "12/20/2026" }).valid).toBe(false);
  });
});
