(() => {
  function registration() {
    const words = `BT /Helv 30 Tf 60 715 Td (Workshop registration) Tj
      /Helv 20 Tf 0 -65 Td (Full name) Tj 42 -95 Td (I will attend in person) Tj
      -42 -75 Td (Signature) Tj ET
      60 595 492 42 re 60 548 28 28 re 60 405 m 552 405 l S`;
    const box = ink => `<< /Type /XObject /Subtype /Form /BBox [0 0 28 28] /Length ${ink.length} >>\nstream\n${ink}\nendstream`;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R 6 0 R] /DR << /Font << /Helv 4 0 R >> >> >> >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Helv 4 0 R >> >> /Annots [5 0 R 6 0 R] /Contents 9 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Annot /Subtype /Widget /FT /Tx /T (Name) /Rect [60 595 552 637] /DA (/Helv 24 Tf 0 g) /F 4 >>",
      "<< /Type /Annot /Subtype /Widget /FT /Btn /T (Attend) /Rect [60 548 88 576] /AS /Off /AP << /N << /Off 7 0 R /Yes 8 0 R >> >> /F 4 >>",
      box(""), box("3 w 4 14 m 11 7 l 24 22 l S"),
      `<< /Length ${words.length} >>\nstream\n${words}\nendstream`,
    ];
    let pdf = "%PDF-1.7\n";
    const rows = objects.map((object, index) => {
      const offset = String(pdf.length).padStart(10, "0");
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
      return `${offset} 00000 n \n`;
    });
    const count = rows.length + 1;
    const end = `xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
    return new File([pdf, end], "Workshop.pdf", { type: "application/pdf" });
  }

  const find = selector => document.querySelector(selector);
  const name = () => find('.annotationLayer.is-ready input[name="Name"]');
  const box = () => find('.annotationLayer.is-ready input[name="Attend"]');
  const canvas = () => find(".page .canvasWrapper canvas");
  const type = field => {
    field.value = "Alex Rivera";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };

  async function until(signal, ready) {
    while (!ready()) {
      signal.throwIfAborted();
      await new Promise(done => setTimeout(done, 50));
    }
  }

  async function open(signal) {
    const files = new DataTransfer();
    files.items.add(registration());
    const input = find('.drop-zone input[type="file"]');
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await until(signal, () => canvas()?.clientWidth && name()?.clientWidth && box()?.clientWidth);
  }

  async function fill(signal) {
    type(name());
    box().click();
    await until(signal, () => name().value === "Alex Rivera" && box().checked);
  }

  async function sign(signal) {
    const toggle = find(".tools-toggle");
    if (toggle.clientWidth) toggle.click();
    find(".make-buttons button").click();
    find('dialog input[value="type"]').click();
    type(find('dialog input[type="text"]'));
    find(".dialog-check input").click();
    await until(signal, () => Array.from(document.fonts).some(face => face.family === "Caveat" && face.status === "loaded"));
    find('dialog button[type="submit"]').click();
    await until(signal, () => find('.signature-choice[aria-pressed="true"]'));
    if (toggle.clientWidth) toggle.click();
    await until(signal, () => find(".annotationEditorLayer")?.clientWidth);
    const layer = find(".annotationEditorLayer");
    const page = layer.getBoundingClientRect();
    layer.dispatchEvent(new MouseEvent("click", {
      bubbles: true, clientX: page.left + page.width * 0.35, clientY: page.top + page.height * 0.46,
    }));
    await until(signal, () => find(".page .signatureEditor")?.clientWidth);
  }

  async function zoomed(signal) {
    const before = canvas().clientWidth;
    find('button[aria-label="Zoom in"]').click();
    await until(signal, () => {
      const page = canvas();
      return page?.clientWidth > before && page.width >= page.clientWidth * devicePixelRatio
        && page.height >= page.clientHeight * devicePixelRatio;
    });
  }

  // A navigation would end the picture sequence. Show each bundled page with its own stylesheet here.
  let back;
  async function visit(signal, path, title, selector = "h1") {
    back?.();
    const link = find(`footer a[href="${path}"]`);
    const response = await fetch(link.href, { signal });
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    const app = document.body;
    const styles = find('link[rel="stylesheet"][href^="/assets/"]');
    const sheet = page.querySelector('link[rel="stylesheet"][href^="/assets/"]');
    document.head.append(sheet);
    await until(signal, () => sheet.sheet);
    styles.disabled = true;
    app.replaceWith(page.body);
    scrollTo(0, 0);
    back = () => {
      document.body.replaceWith(app);
      styles.disabled = false;
      sheet.remove();
    };
    const edge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--edge-top"));
    await until(signal, () => {
      const element = find(selector);
      const top = element.getBoundingClientRect().top;
      return element.textContent === title && top >= edge && top < innerHeight;
    });
  }

  const steps = {
    open, fill, sign, zoomed,
    async about(signal) {
      find(".shell-header button").click();
      await until(signal, () => find("dialog[open] .dialog-actions"));
      find("dialog .dialog-actions button:nth-child(2)").click();
      await until(signal, () => !find("footer").hidden);
      const before = history.length;
      find(".skip-link").click();
      await until(signal, () => location.hash === "#main-content");
      if (history.length !== before) throw new Error("Skip to content added a history entry");
      await visit(signal, "/about/", "About hubnx PDF");
    },
    privacy: signal => visit(signal, "/privacy/", "Privacy"),
    licenses: signal => visit(signal, "/licenses/", "Back to hubnx PDF", "main > a"),
    alone() {
      back();
      for (const { name } of performance.getEntriesByType("resource")) {
        const { protocol, host } = new URL(name);
        if (protocol === "blob:" || protocol === "data:") continue;
        if (protocol !== location.protocol || host !== location.host) throw new Error("Request outside the app");
      }
    },
    async share(signal) {
      await open(signal);
      await fill(signal);
      find(".reader-download.button-secondary").click();
    },
  };
  window.phoneSteps = Object.fromEntries(Object.entries(steps).map(([name, step]) =>
    [name, () => step(AbortSignal.timeout(45_000))]));
})();
