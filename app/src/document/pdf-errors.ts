abstract class PdfError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = new.target.name;
  }
}

export class InvalidPdfError extends PdfError {
  readonly code = "PDF_INVALID_FORMAT";
  constructor() { super("This file is empty or isn't a PDF."); }
}

export class PdfTooLargeError extends PdfError {
  readonly code = "PDF_TOO_LARGE";
  constructor() { super("This PDF is too large to open."); }
}

export class PdfPasswordRequiredError extends PdfError {
  readonly code = "PDF_PASSWORD_REQUIRED";
  constructor() { super("Enter the password to open this PDF."); }
}

export class PdfIncorrectPasswordError extends PdfError {
  readonly code = "PDF_INCORRECT_PASSWORD";
  constructor() { super("That password didn't work. Try again."); }
}

export class PdfLoadFailedError extends PdfError {
  readonly code = "PDF_LOAD_FAILED";
  constructor() { super("This PDF couldn't be opened."); }
}
