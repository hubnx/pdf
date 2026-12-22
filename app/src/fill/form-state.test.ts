import { describe, expect, test } from "vitest";
import type { FormFieldDefinition, RadioFormFieldDefinition } from "./form-fields.ts";
import {
  createFormFillState,
  DuplicateAnnotationIdError,
  FormFieldNotFoundError,
  FormFieldValidationError,
} from "./form-state.ts";

function buildSampleFormFields(): readonly FormFieldDefinition[] {
  return [
    {
      id: "date-signed",
      annotationId: "60R",
      name: "Date signed",
      pageNumber: 2,
      tabOrder: 1,
      rect: [50, 700, 180, 720],
      readOnly: false,
      required: true,
      kind: "date",
      initialValue: "",
      format: "YYYY-MM-DD",
    },
    {
      id: "full-name",
      annotationId: "10R",
      name: "Full name",
      pageNumber: 1,
      tabOrder: 1,
      rect: [50, 720, 250, 740],
      readOnly: false,
      required: true,
      kind: "text",
      initialValue: "Ada",
      maxLength: 40,
      multiline: false,
      comb: false,
    },
    {
      id: "accept-terms",
      annotationId: "20R",
      name: "Accept terms",
      pageNumber: 1,
      tabOrder: 2,
      rect: [50, 680, 70, 700],
      readOnly: false,
      required: true,
      kind: "checkbox",
      initialValue: false,
      exportValue: "Yes",
    },
    {
      id: "plan-free",
      annotationId: "30R",
      name: "Free plan",
      pageNumber: 1,
      tabOrder: 3,
      rect: [50, 640, 70, 660],
      readOnly: false,
      required: true,
      kind: "radio",
      groupName: "plan",
      optionValue: "free",
      initialSelected: true,
    },
    {
      id: "plan-team",
      annotationId: "31R",
      name: "Team plan",
      pageNumber: 1,
      tabOrder: 4,
      rect: [140, 640, 160, 660],
      readOnly: false,
      required: true,
      kind: "radio",
      groupName: "plan",
      optionValue: "team",
      initialSelected: false,
    },
    {
      id: "plan-enterprise",
      annotationId: "32R",
      name: "Enterprise plan",
      pageNumber: 1,
      tabOrder: 5,
      rect: [230, 640, 250, 660],
      readOnly: false,
      required: true,
      kind: "radio",
      groupName: "plan",
      optionValue: "enterprise",
      initialSelected: false,
    },
    {
      id: "billing-monthly",
      annotationId: "35R",
      name: "Monthly billing",
      pageNumber: 1,
      tabOrder: 6,
      rect: [50, 600, 70, 620],
      readOnly: false,
      required: false,
      kind: "radio",
      groupName: "billing",
      optionValue: "monthly",
      initialSelected: true,
    },
    {
      id: "country",
      annotationId: "40R",
      name: "Country",
      pageNumber: 1,
      tabOrder: 7,
      rect: [50, 560, 200, 580],
      readOnly: false,
      required: false,
      kind: "dropdown",
      options: [
        { value: "gb", label: "United Kingdom" },
        { value: "us", label: "United States" },
      ],
      initialValue: "gb",
      editable: false,
    },
    {
      id: "topics",
      annotationId: "50R",
      name: "Topics",
      pageNumber: 1,
      tabOrder: 8,
      rect: [50, 480, 200, 540],
      readOnly: false,
      required: false,
      kind: "list",
      options: [
        { value: "signing", label: "Signing" },
        { value: "forms", label: "Forms" },
        { value: "verification", label: "Verification" },
      ],
      initialValues: ["signing"],
      multiSelect: true,
    },
    {
      id: "case-number",
      annotationId: "70R",
      name: "Case number",
      pageNumber: 2,
      tabOrder: 2,
      rect: [50, 660, 180, 680],
      readOnly: true,
      required: false,
      kind: "text",
      initialValue: "CASE-001",
      multiline: false,
      comb: false,
    },
  ];
}

describe("createFormFillState", () => {
  test("Rule: radio group selection is mutually exclusive", () => {
    const state = createFormFillState(buildSampleFormFields());

    expect(state.getValue("plan-free")).toBe(true);
    expect(state.getValue("plan-team")).toBe(false);
    expect(state.getValue("billing-monthly")).toBe(true);

    state.setValue({ fieldId: "plan-team", value: true });

    expect(state.getValue("plan-free")).toBe(false);
    expect(state.getValue("plan-team")).toBe(true);
    expect(state.getValue("plan-enterprise")).toBe(false);
    // Unrelated radio groups must remain untouched.
    expect(state.getValue("billing-monthly")).toBe(true);

    expect(state.toAnnotationStoragePayload()).toEqual({
      "30R": { value: false },
      "31R": { value: true },
    });

    // Selecting the original option again clears the second option and returns the group to clean.
    state.setValue({ fieldId: "plan-free", value: true });
    expect(state.isDirty()).toBe(false);
    expect(state.toAnnotationStoragePayload()).toEqual({});
  });

  test("Rule: resetting an initially selected radio option preserves mutual exclusion", () => {
    const state = createFormFillState(buildSampleFormFields());

    state.setValue({ fieldId: "plan-team", value: true });
    state.resetField("plan-free");

    expect(state.getValue("plan-free")).toBe(true);
    expect(state.getValue("plan-team")).toBe(false);
    expect(state.isDirty()).toBe(false);
  });

  test("Rule: dirty tracking and reset return fields to exact initial values", () => {
    const state = createFormFillState(buildSampleFormFields());

    expect(state.isDirty()).toBe(false);
    expect(state.getDirtyFieldIds()).toEqual([]);

    const editedTopics = ["signing", "forms"];
    state.setValue({ fieldId: "full-name", value: "Ada Lovelace" });
    state.setValue({ fieldId: "topics", value: editedTopics });
    // Mutating the caller's array must not affect stored form state.
    editedTopics.push("verification");

    expect(state.isDirty()).toBe(true);
    expect(state.getDirtyFieldIds()).toEqual(["full-name", "topics"]);
    expect(state.getValue("topics")).toEqual(["signing", "forms"]);

    state.resetField("full-name");
    expect(state.getValue("full-name")).toBe("Ada");
    expect(state.isDirty()).toBe(true);
    expect(state.getDirtyFieldIds()).toEqual(["topics"]);

    state.resetAll();
    expect(state.isDirty()).toBe(false);
    expect(state.getDirtyFieldIds()).toEqual([]);
    expect(state.getValue("topics")).toEqual(["signing"]);
    expect(state.toAnnotationStoragePayload()).toEqual({});
  });

  test("Rule: annotationStorage payload includes only changed fields keyed by annotationId", () => {
    const state = createFormFillState(buildSampleFormFields());

    expect(state.getOrderedFields().map((field) => field.id)).toEqual([
      "full-name",
      "accept-terms",
      "plan-free",
      "plan-team",
      "plan-enterprise",
      "billing-monthly",
      "country",
      "topics",
      "date-signed",
      "case-number",
    ]);

    state.setValue({ fieldId: "full-name", value: "Grace Hopper" });
    state.setValue({ fieldId: "accept-terms", value: true });
    state.setValue({ fieldId: "plan-enterprise", value: true });
    state.setValue({ fieldId: "country", value: "us" });
    state.setValue({ fieldId: "topics", value: ["forms", "verification"] });
    state.setValue({ fieldId: "date-signed", value: "2026-12-20" });

    const payload = state.toAnnotationStoragePayload();
    expect(payload).toEqual({
      "10R": { value: "Grace Hopper" },
      "20R": { value: true },
      "30R": { value: false },
      "32R": { value: true },
      "40R": { value: "us" },
      "50R": { value: ["forms", "verification"] },
      "60R": { value: "2026-12-20" },
    });
    // Unmodified fields (31R, 35R, 70R) must not be emitted.
    expect(payload["31R"]).toBeUndefined();
    expect(payload["35R"]).toBeUndefined();
    expect(payload["70R"]).toBeUndefined();
  });

  test("Rule: unknown field IDs and read-only edits throw loud typed errors", () => {
    const state = createFormFillState(buildSampleFormFields());

    try {
      state.getValue("missing-field");
      expect.unreachable("expected FormFieldNotFoundError");
    } catch (error) {
      expect(error).toBeInstanceOf(FormFieldNotFoundError);
      expect((error as FormFieldNotFoundError).code).toBe("FORM_FIELD_NOT_FOUND");
    }

    expect(() => state.setValue({ fieldId: "missing-field", value: "x" })).toThrowError(
      FormFieldNotFoundError,
    );
    expect(() => state.resetField("missing-field")).toThrowError(FormFieldNotFoundError);

    try {
      state.setValue({ fieldId: "case-number", value: "CASE-999" });
      expect.unreachable("expected FormFieldValidationError");
    } catch (error) {
      expect(error).toBeInstanceOf(FormFieldValidationError);
      expect((error as FormFieldValidationError).code).toBe("FORM_FIELD_INVALID");
    }

    expect(() => state.setValue({ fieldId: "date-signed", value: "2026-02-30" })).toThrowError(
      FormFieldValidationError,
    );
    expect(() => state.setValue({ fieldId: "country", value: "unknown" })).toThrowError(
      FormFieldValidationError,
    );
    expect(() =>
      state.setValue({ fieldId: "full-name", value: "x".repeat(41) }),
    ).toThrowError(FormFieldValidationError);

    // Failed edits must not dirty state.
    expect(state.isDirty()).toBe(false);
  });

  test("Rule: duplicate field IDs fail loudly on state creation", () => {
    const fields = buildSampleFormFields();
    const firstField = fields[0];
    expect(firstField).toBeDefined();
    if (!firstField) {
      return;
    }

    expect(() => createFormFillState([firstField, firstField])).toThrowError(
      FormFieldValidationError,
    );
  });

  test("Rule: duplicate annotation IDs fail loudly so save payloads never overwrite each other", () => {
    const fields = buildSampleFormFields();
    const fullName = fields.find((field) => field.id === "full-name");
    const caseNumber = fields.find((field) => field.id === "case-number");
    expect(fullName).toBeDefined();
    expect(caseNumber).toBeDefined();
    if (!fullName || !caseNumber) {
      return;
    }

    const collidingField: FormFieldDefinition = {
      ...caseNumber,
      id: "other-name",
      annotationId: fullName.annotationId,
      readOnly: false,
    };

    try {
      createFormFillState([fullName, collidingField]);
      expect.unreachable("expected DuplicateAnnotationIdError");
    } catch (error) {
      expect(error).toBeInstanceOf(DuplicateAnnotationIdError);
      const duplicateError = error as DuplicateAnnotationIdError;
      expect(duplicateError.code).toBe("DUPLICATE_ANNOTATION_ID");
      expect(duplicateError.annotationId).toBe(fullName.annotationId);
      expect(duplicateError.fieldIds).toEqual([fullName.id, collidingField.id]);
    }
  });

  test("Rule: mutating definitions returned by getOrderedFields or input fields has no effect", () => {
    const fields = [...buildSampleFormFields()];
    const state = createFormFillState(fields);

    const ordered = state.getOrderedFields();
    const caseNumber = ordered.find((field) => field.id === "case-number");
    const country = ordered.find((field) => field.id === "country");
    const topics = ordered.find((field) => field.id === "topics");
    expect(caseNumber).toBeDefined();
    expect(country?.kind).toBe("dropdown");
    expect(topics?.kind).toBe("list");
    if (!caseNumber || country?.kind !== "dropdown" || topics?.kind !== "list") {
      return;
    }

    expect(() => {
      (caseNumber as { readOnly: boolean }).readOnly = false;
    }).toThrow(TypeError);
    expect(() => {
      (caseNumber.rect as unknown as number[])[0] = 999;
    }).toThrow(TypeError);
    expect(() => {
      (country.options as { value: string; label: string }[]).push({ value: "xx", label: "Fake" });
    }).toThrow(TypeError);
    expect(() => {
      (country.options[0] as { value: string }).value = "xx";
    }).toThrow(TypeError);
    expect(() => {
      (topics.initialValues as string[]).push("verification");
    }).toThrow(TypeError);

    // Mutating the original input object after state creation must not affect state either.
    const originalCaseNumber = fields.find((field) => field.id === "case-number");
    expect(originalCaseNumber).toBeDefined();
    if (originalCaseNumber) {
      (originalCaseNumber as { readOnly: boolean }).readOnly = false;
    }

    expect(() => state.setValue({ fieldId: "case-number", value: "CASE-999" })).toThrowError(
      FormFieldValidationError,
    );
    expect(() => state.setValue({ fieldId: "country", value: "xx" })).toThrowError(
      FormFieldValidationError,
    );
    expect(caseNumber.readOnly).toBe(true);
    expect(caseNumber.rect[0]).toBe(50);
  });

  function makePlanRadio(
    overrides: Partial<RadioFormFieldDefinition> &
      Pick<RadioFormFieldDefinition, "id" | "annotationId" | "name" | "optionValue">,
  ): RadioFormFieldDefinition {
    return {
      pageNumber: 1,
      tabOrder: 1,
      rect: [50, 640, 70, 660],
      readOnly: false,
      required: true,
      kind: "radio",
      groupName: "plan",
      initialSelected: false,
      ...overrides,
    };
  }

  test("Rule: choosing a radio option never clears a selected read-only sibling", () => {
    const state = createFormFillState([
      makePlanRadio({
        id: "plan-locked",
        annotationId: "30R",
        name: "Locked plan",
        optionValue: "locked",
        readOnly: true,
        initialSelected: true,
      }),
      makePlanRadio({
        id: "plan-team",
        annotationId: "31R",
        name: "Team plan",
        optionValue: "team",
        tabOrder: 2,
      }),
    ]);

    expect(() => state.setValue({ fieldId: "plan-team", value: true })).toThrowError(
      FormFieldValidationError,
    );
    expect(state.getValue("plan-locked")).toBe(true);
    expect(state.getValue("plan-team")).toBe(false);
    expect(state.isDirty()).toBe(false);
    expect(state.toAnnotationStoragePayload()).toEqual({});
  });

  test("Rule: resetting a radio option never clears a selected read-only sibling", () => {
    const state = createFormFillState([
      makePlanRadio({
        id: "plan-locked",
        annotationId: "30R",
        name: "Locked plan",
        optionValue: "locked",
        readOnly: true,
        initialSelected: true,
      }),
      makePlanRadio({
        id: "plan-free",
        annotationId: "31R",
        name: "Free plan",
        optionValue: "free",
        tabOrder: 2,
        initialSelected: true,
      }),
    ]);
    state.setValue({ fieldId: "plan-free", value: false });

    expect(() => state.resetField("plan-free")).toThrowError(FormFieldValidationError);
    expect(state.getValue("plan-locked")).toBe(true);
    expect(state.getValue("plan-free")).toBe(false);
  });

  test("Rule: multi-select list values are stored and exported in the field's option order", () => {
    const state = createFormFillState(buildSampleFormFields());

    state.setValue({ fieldId: "topics", value: ["verification", "signing"] });

    expect(state.getValue("topics")).toEqual(["signing", "verification"]);
    expect(state.toAnnotationStoragePayload()).toEqual({
      "50R": { value: ["signing", "verification"] },
    });

    state.setValue({ fieldId: "topics", value: ["verification", "forms", "signing"] });
    expect(state.getValue("topics")).toEqual(["signing", "forms", "verification"]);
    expect(state.toAnnotationStoragePayload()).toEqual({
      "50R": { value: ["signing", "forms", "verification"] },
    });

    const fieldsWithTwoInitial = buildSampleFormFields().map((field) =>
      field.id === "topics" && field.kind === "list"
        ? { ...field, initialValues: ["signing", "forms"] }
        : field,
    );
    const cleanState = createFormFillState(fieldsWithTwoInitial);
    cleanState.setValue({ fieldId: "topics", value: ["forms", "signing"] });
    expect(cleanState.getValue("topics")).toEqual(["signing", "forms"]);
    expect(cleanState.isDirty()).toBe(false);
    expect(cleanState.toAnnotationStoragePayload()).toEqual({});
  });
});
